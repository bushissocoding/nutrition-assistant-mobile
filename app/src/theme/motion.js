import { useEffect, useState } from 'react';
import { AccessibilityInfo, Easing } from 'react-native';

export const motionCurves = Object.freeze({
  easeOut: Easing.bezier(0.23, 1, 0.32, 1),
  easeInOut: Easing.bezier(0.77, 0, 0.175, 1),
  sheet: Easing.bezier(0.32, 0.72, 0, 1),
});

export const motionDurations = Object.freeze({
  pressIn: 60,
  pressOut: 100,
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
const reducedMotionListeners = new Set();
let nativeSubscription = null;
let nativeInitialized = false;

function notifyReducedMotion(next) {
  const normalized = Boolean(next);
  if (normalized === cachedReducedMotion) return;
  cachedReducedMotion = normalized;
  reducedMotionListeners.forEach(listener => listener(normalized));
}

function ensureReducedMotionSubscription() {
  if (nativeInitialized) return;
  nativeInitialized = true;
  if (typeof AccessibilityInfo?.isReduceMotionEnabled === 'function') {
    AccessibilityInfo.isReduceMotionEnabled()
      .then(notifyReducedMotion)
      .catch(() => undefined);
  }
  if (typeof AccessibilityInfo?.addEventListener === 'function') {
    nativeSubscription = AccessibilityInfo.addEventListener('reduceMotionChanged', notifyReducedMotion);
  }
}

export function useReducedMotion() {
  const [reduced, setReduced] = useState(cachedReducedMotion);

  useEffect(() => {
    ensureReducedMotionSubscription();
    if (reduced !== cachedReducedMotion) setReduced(cachedReducedMotion);
    reducedMotionListeners.add(setReduced);

    return () => {
      reducedMotionListeners.delete(setReduced);
      if (reducedMotionListeners.size === 0) {
        nativeSubscription?.remove?.();
        nativeSubscription = null;
        nativeInitialized = false;
      }
    };
  }, []);

  return reduced;
}
