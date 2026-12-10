import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';
import { Icon, T } from './ui';
import { useTheme } from '../state/store';

/** "AI is checking…": a spinning, pulsing sparkle, running dots and a moving bar (still when Reduce Motion is on). */
export function AiChecking({ title, sub = 'Meaning, grammar and how natural it sounds' }: { title: string; sub?: string }) {
  const t = useTheme();
  const spin = useRef(new Animated.Value(0)).current;
  const bar = useRef(new Animated.Value(0)).current;
  const [dots, setDots] = useState(1);
  const [still, setStill] = useState(false);
  useEffect(() => {
    let on = true;
    const loops: Animated.CompositeAnimation[] = [];
    let timer: ReturnType<typeof setInterval> | undefined;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!on) return;
      if (reduce) { setStill(true); return; }
      loops.push(Animated.loop(Animated.timing(spin, { toValue: 1, duration: 2400, easing: Easing.linear, useNativeDriver: true })));
      loops.push(Animated.loop(Animated.timing(bar, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.ease), useNativeDriver: true })));
      loops.forEach((l) => l.start());
      timer = setInterval(() => setDots((d) => (d % 3) + 1), 400);
    }).catch(() => setStill(true));
    return () => { on = false; loops.forEach((l) => l.stop()); if (timer) clearInterval(timer); };
  }, [spin, bar]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const scale = spin.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [1, 1.12, 1, 1.12, 1] });
  const [w, setW] = useState(0);
  const x = bar.interpolate({ inputRange: [0, 1], outputRange: [-0.4 * w, w] });
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={title} accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: t.bar, backgroundColor: t.primarySoft }}>
      <Animated.View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center', transform: [{ scale: still ? 1 : scale }] }}>
        <Animated.View style={{ transform: [{ rotate: still ? '0deg' : rotate }] }}><Icon name="sparkle" size={22} color="#fff" /></Animated.View>
      </Animated.View>
      <View style={{ flex: 1, gap: 3 }}>
        <T size={15} weight="extrabold" style={{ color: t.primaryInk }}>{title}{still ? '…' : '.'.repeat(dots)}</T>
        <T size={12.5} tone="muted">{sub}</T>
        <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height: 4, marginTop: 6, borderRadius: 99, backgroundColor: t.bar, overflow: 'hidden' }}>
          <Animated.View style={{ width: '40%', height: 4, borderRadius: 99, backgroundColor: t.primary, opacity: still ? 0.5 : 1, transform: [{ translateX: still ? 0 : x }] }} />
        </View>
      </View>
    </View>
  );
}
