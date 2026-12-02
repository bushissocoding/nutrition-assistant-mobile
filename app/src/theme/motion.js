import { useEffect, useState } from 'react';
import { AccessibilityInfo, Easing } from 'react-native';

export const motionCurves = Object.freeze({
  easeOut: Easing.bezier(0.23, 1, 0.32, 1),
  easeInOut: Easing.bezier(0.77, 0, 0.175, 1),
  sheet: Easing.bezier(0.32, 0.72, 0, 1),
});

export const motionDurations = Object.freeze({
  pressIn: 90,
  pressOut: 140,
  micro: 160,
  transition: 220,
  transitionBack: 190,
  modal: 220,
  chart: 260,
  reducedFade: 110,
});

export const motionOffsets = Object.freeze({
  pushX: 18,
  backX: -14,
  modalY: 10,
  sheetY: 28,
  pressScaleButton: 0.97,
  pressScaleCard: 0.985,
  pressScaleRow: 1,
});

let cachedReducedMotion = false;

export function useReducedMotion() {
  const [reduced, setReduced] = useState(cachedReducedMotion);

  useEffect(() => {
    let active = true;
    if (typeof AccessibilityInfo?.isReduceMotionEnabled === 'function') {
      AccessibilityInfo.isReduceMotionEnabled()
        .then(enabled => {
          const next = Boolean(enabled);
          if (next === cachedReducedMotion) return;
          cachedReducedMotion = next;
          if (active) setReduced(next);
        })
        .catch(() => undefined);
    }

    const subscription = typeof AccessibilityInfo?.addEventListener === 'function'
      ? AccessibilityInfo.addEventListener('reduceMotionChanged', enabled => {
        cachedReducedMotion = Boolean(enabled);
        if (active) setReduced(cachedReducedMotion);
      })
      : null;

    return () => {
      active = false;
      subscription?.remove?.();
    };
  }, []);

  return reduced;
}
