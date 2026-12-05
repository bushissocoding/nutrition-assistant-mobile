import { Platform, Vibration } from 'react-native';

const ANDROID_PULSES = Object.freeze({
  selection: 10,
  light: 14,
  medium: 20,
});

export function triggerHaptic(type = 'selection') {
  if (type === 'none') return false;
  // React Native's built-in Vibration supports exact millisecond pulses on Android
  // (using the existing android.permission.VIBRATE). On iOS, Vibration.vibrate()
  // triggers a fixed ~400ms buzz, so we skip it to keep interactions crisp without
  // adding a new native module.
  if (Platform.OS !== 'android') return false;
  if (typeof Vibration?.vibrate !== 'function') return false;

  const duration = ANDROID_PULSES[type] || ANDROID_PULSES.selection;
  try {
    Vibration.vibrate(duration);
    return true;
  } catch {
    return false;
  }
}

export function triggerSelectionHaptic() {
  return triggerHaptic('selection');
}

export function triggerLightHaptic() {
  return triggerHaptic('light');
}
