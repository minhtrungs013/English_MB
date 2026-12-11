import { Children, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';

/** One part of a result: fades up after `delay` ms (the first one pops in). */
function FadeUp({ children, delay, pop }: { children: ReactNode; delay: number; pop: boolean }) {
  const v = useRef(new Animated.Value(0)).current;
  const [still, setStill] = useState(false);
  useEffect(() => {
    let on = true;
    let anim: Animated.CompositeAnimation | undefined;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!on) return;
      if (reduce) { setStill(true); return; }
      anim = Animated.timing(v, { toValue: 1, duration: pop ? 420 : 380, delay, easing: pop ? Easing.out(Easing.back(1.6)) : Easing.out(Easing.cubic), useNativeDriver: true });
      anim.start();
    }).catch(() => setStill(true));
    return () => { on = false; anim?.stop(); };
  }, [v, delay, pop]);
  if (still) return <>{children}</>;
  const transform = pop
    ? [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }]
    : [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }];
  return <Animated.View style={{ opacity: v, transform, alignSelf: pop ? 'flex-start' : 'stretch' }}>{children}</Animated.View>;
}

/**
 * A result that comes in piece by piece, so the screen doesn't jump: the first part (the score) pops, then each
 * part fades up a moment after the one before (pop=false: the first one fades up too). Still when Reduce Motion is on.
 */
export function Reveal({ children, gap = 12, step = 70, pop = true }: { children: ReactNode; gap?: number; step?: number; pop?: boolean }) {
  const parts = Children.toArray(children);
  return (
    <View style={{ gap }}>
      {parts.map((c, i) => <FadeUp key={i} delay={i * step} pop={pop && i === 0}>{c}</FadeUp>)}
    </View>
  );
}
