import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';
import { Icon, T } from './ui';
import { useTheme } from '../state/store';

/** "AI is checking…": a bouncing sparkle with its shadow and running dots (still when Reduce Motion is on). */
export function AiChecking({ title, sub = 'Meaning, grammar and how natural it sounds' }: { title: string; sub?: string }) {
  const t = useTheme();
  /** One bounce: 0 on the ground → 1 at the top → 0 again. */
  const hop = useRef(new Animated.Value(0)).current;
  const [dots, setDots] = useState(1);
  const [still, setStill] = useState(false);
  useEffect(() => {
    let on = true;
    let loop: Animated.CompositeAnimation | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!on) return;
      if (reduce) { setStill(true); return; }
      loop = Animated.loop(Animated.sequence([
        Animated.timing(hop, { toValue: 1, duration: 380, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(hop, { toValue: 0, duration: 380, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.delay(140)
      ]));
      loop.start();
      timer = setInterval(() => setDots((d) => (d % 3) + 1), 400);
    }).catch(() => setStill(true));
    return () => { on = false; loop?.stop(); if (timer) clearInterval(timer); };
  }, [hop]);
  const y = hop.interpolate({ inputRange: [0, 1], outputRange: [0, -14] });
  // Squashed on the ground, a little stretched in the air.
  const sx = hop.interpolate({ inputRange: [0, 0.15, 1], outputRange: [1.08, 1, 0.96] });
  const sy = hop.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0.9, 1, 1.04] });
  const tilt = hop.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['0deg', '-12deg', '12deg'] });
  const shadow = hop.interpolate({ inputRange: [0, 1], outputRange: [1, 0.55] });
  const shadowOp = hop.interpolate({ inputRange: [0, 1], outputRange: [0.28, 0.1] });
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={title} accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: t.bar, backgroundColor: t.primarySoft }}>
      <View style={{ width: 44, height: 62, alignItems: 'center', justifyContent: 'flex-end' }}>
        <Animated.View style={{
          width: 44, height: 44, borderRadius: 14, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center', marginBottom: 6,
          transform: still ? [] : [{ translateY: y }, { scaleX: sx }, { scaleY: sy }]
        }}>
          <Animated.View style={{ transform: [{ rotate: still ? '0deg' : tilt }] }}><Icon name="sparkle" size={22} color="#fff" /></Animated.View>
        </Animated.View>
        <Animated.View style={{ position: 'absolute', bottom: 0, width: 30, height: 6, borderRadius: 3, backgroundColor: t.primary, opacity: still ? 0.2 : shadowOp, transform: [{ scaleX: still ? 1 : shadow }] }} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <T size={15} weight="extrabold" style={{ color: t.primaryInk }}>{title}{still ? '…' : '.'.repeat(dots)}</T>
        <T size={12.5} tone="muted">{sub}</T>
      </View>
    </View>
  );
}
