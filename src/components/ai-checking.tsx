import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Text, View } from 'react-native';
import { Icon, T } from './ui';
import { useTheme } from '../state/store';

/**
 * "AI is checking…": a breathing sparkle with two twinkling stars and a light sweeping across its tile, and running
 * dots (still when Reduce Motion is on).
 */
export function AiChecking({ title, sub = 'Meaning, grammar and how natural it sounds' }: { title: string; sub?: string }) {
  const t = useTheme();
  /** 0 → 1 over one 2.4 s cycle (sparkle and stars); the light has its own slower loop. */
  const p = useRef(new Animated.Value(0)).current;
  const light = useRef(new Animated.Value(0)).current;
  const [dots, setDots] = useState(1);
  const [still, setStill] = useState(false);
  useEffect(() => {
    let on = true;
    let loop: Animated.CompositeAnimation | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!on) return;
      if (reduce) { setStill(true); return; }
      loop = Animated.parallel([
        Animated.loop(Animated.timing(p, { toValue: 1, duration: 2400, easing: Easing.linear, useNativeDriver: true })),
        Animated.loop(Animated.sequence([
          Animated.timing(light, { toValue: 1, duration: 2500, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          Animated.delay(1100),
          Animated.timing(light, { toValue: 0, duration: 0, useNativeDriver: true })
        ]))
      ]);
      loop.start();
      timer = setInterval(() => setDots((d) => (d % 3) + 1), 400);
    }).catch(() => setStill(true));
    return () => { on = false; loop?.stop(); if (timer) clearInterval(timer); };
  }, [p, light]);
  // The sparkle breathes and tilts a little; the stars twinkle in turn; the light sweeps slowly across.
  const scale = p.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.9, 1.08, 0.9] });
  const tilt = p.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-6deg', '6deg', '-6deg'] });
  const twinkle = (from: number) => ({
    opacity: p.interpolate({ inputRange: [from, from + 0.15, from + 0.28, 1], outputRange: [0, 1, 0, 0], extrapolate: 'clamp' }),
    transform: [{ scale: p.interpolate({ inputRange: [from, from + 0.15, from + 0.28, 1], outputRange: [0.2, 1, 0.2, 0.2], extrapolate: 'clamp' }) }]
  });
  const sheen = light.interpolate({ inputRange: [0, 1], outputRange: [-50, 50] });
  const star = (size: number) => <Text style={{ color: '#fff', fontSize: size, lineHeight: size + 2 }}>✦</Text>;
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={title} accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: t.bar, backgroundColor: t.primarySoft }}>
      <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        {still ? null : (
          <Animated.View style={{ position: 'absolute', top: -20, bottom: -20, width: 14, backgroundColor: 'rgba(255,255,255,0.28)', transform: [{ translateX: sheen }, { rotate: '20deg' }] }} />
        )}
        <Animated.View style={{ transform: still ? [] : [{ scale }, { rotate: tilt }] }}>
          <Icon name="sparkle" size={22} color="#fff" />
        </Animated.View>
        <Animated.View style={[{ position: 'absolute', top: 3, right: 5 }, still ? { opacity: 0.8 } : twinkle(0.1)]}>{star(9)}</Animated.View>
        <Animated.View style={[{ position: 'absolute', bottom: 3, left: 6 }, still ? { opacity: 0.8 } : twinkle(0.6)]}>{star(7)}</Animated.View>
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <T size={15} weight="extrabold" style={{ color: t.primaryInk }}>{title}{still ? '…' : '.'.repeat(dots)}</T>
        <T size={12.5} tone="muted">{sub}</T>
      </View>
    </View>
  );
}
