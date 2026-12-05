const NOOP_SUBSCRIPTION = { remove() {} };

function loadNativeNotifications() {
  try {
    return require('expo-notifications');
  } catch {
    return null;
  }
}

function requirePushNotificationsModule() {
  const mod = loadNativeNotifications();
  if (!mod) {
    const error = new Error('Thông báo đẩy cần bản cài đặt đầy đủ (development build), không hỗ trợ trên Expo Go.');
    error.code = 'PUSH_MODULE_UNAVAILABLE';
    throw error;
  }
  return mod;
}

export const AndroidImportance = { DEFAULT: 3 };

export function setNotificationHandler(handler) {
  try {
    loadNativeNotifications()?.setNotificationHandler?.(handler);
  } catch {
    // Ignore missing native notification handler module in Expo Go.
  }
}

export function addNotificationResponseReceivedListener(listener) {
  try {
    return loadNativeNotifications()?.addNotificationResponseReceivedListener?.(listener) || NOOP_SUBSCRIPTION;
  } catch {
    return NOOP_SUBSCRIPTION;
  }
}

export function addNotificationReceivedListener(listener) {
  try {
    return loadNativeNotifications()?.addNotificationReceivedListener?.(listener) || NOOP_SUBSCRIPTION;
  } catch {
    return NOOP_SUBSCRIPTION;
  }
}

export async function getLastNotificationResponseAsync() {
  try {
    return (await loadNativeNotifications()?.getLastNotificationResponseAsync?.()) ?? null;
  } catch {
    return null;
  }
}

export async function setNotificationChannelAsync(channelId, channel) {
  return requirePushNotificationsModule().setNotificationChannelAsync(channelId, channel);
}

export async function getPermissionsAsync() {
  return requirePushNotificationsModule().getPermissionsAsync();
}

export async function requestPermissionsAsync(request) {
  return requirePushNotificationsModule().requestPermissionsAsync(request);
}

export async function getExpoPushTokenAsync(options) {
  return requirePushNotificationsModule().getExpoPushTokenAsync(options);
}
