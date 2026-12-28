// CP-N4.1 — Subida das barras em grupos (saiu de DailyBarsWithBand no CP-N4.2
// para as cápsulas de água usarem a mesma). 1 = embaixo, 0 = no lugar. Com
// "Reduzir movimento" (ou sem resposta) vai direto ao lugar.
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';
import { dataviz } from '@blendi/shared';

const { motion } = dataviz;

export function useRise(count: number, enabled: boolean): Animated.Value[] {
  const [values] = useState(() => Array.from({ length: motion.groups }, () => new Animated.Value(enabled ? 1 : 0)));
  useEffect(() => {
    if (!enabled || count === 0) return undefined;
    let active = true;
    let running: Animated.CompositeAnimation | null = null;
    const settle = () => values.forEach(value => value.setValue(0));
    values.forEach(value => value.setValue(1));
    AccessibilityInfo.isReduceMotionEnabled()
      .then(reduced => {
        if (!active) return;
        if (reduced) {
          settle();
          return;
        }
        running = Animated.stagger(
          motion.staggerMs,
          values.map(value =>
            Animated.timing(value, { toValue: 0, duration: motion.riseMs, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          ),
        );
        running.start();
      })
      .catch(() => {
        if (active) settle();
      });
    return () => {
      active = false;
      running?.stop();
      settle();
    };
  }, [count, enabled, values]);
  return values;
}

/** Grupo de subida da coluna `index` de `count`. */
export function riseGroup(index: number, count: number): number {
  return Math.floor((index * motion.groups) / Math.max(1, count));
}
