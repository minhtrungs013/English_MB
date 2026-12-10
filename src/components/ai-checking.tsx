import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';
import { Icon, T } from './ui';
import { useTheme } from '../state/store';

/** "AI is checking…": a sparkle hopping inside its tile and running dots (still when Reduce Motion is on). */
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
  // Only the sparkle hops (the tile stays put): squashed at the bottom, a little stretched and tilted at the top.
  const y = hop.interpolate({ inputRange: [0, 1], outputRange: [5, -6] });
  const sx = hop.interpolate({ inputRange: [0, 0.15, 1], outputRange: [1.15, 1, 0.92] });
  const sy = hop.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0.85, 1, 1.08] });
  const tilt = hop.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-10deg'] });
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={title} accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: t.bar, backgroundColor: t.primarySoft }}>
      <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <Animated.View style={{ transform: still ? [] : [{ translateY: y }, { scaleX: sx }, { scaleY: sy }, { rotate: tilt }] }}>
          <Icon name="sparkle" size={22} color="#fff" />
        </Animated.View>
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <T size={15} weight="extrabold" style={{ color: t.primaryInk }}>{title}{still ? '…' : '.'.repeat(dots)}</T>
        <T size={12.5} tone="muted">{sub}</T>
      </View>
    </View>
  );
}
