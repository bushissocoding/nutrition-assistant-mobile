test('notifications.native stays safe at startup and rejects push registration when expo-notifications native module is missing', async () => {
  jest.resetModules();
  jest.doMock('expo-notifications', () => {
    throw new Error("Cannot find native module 'ExpoPushTokenManager'");
  });

  const notifications = require('./notifications.native');
  expect(() => notifications.setNotificationHandler({ handleNotification: async () => ({}) })).not.toThrow();

  const responseSub = notifications.addNotificationResponseReceivedListener(() => {});
  expect(typeof responseSub.remove).toBe('function');
  expect(() => responseSub.remove()).not.toThrow();

  const receivedSub = notifications.addNotificationReceivedListener(() => {});
  expect(typeof receivedSub.remove).toBe('function');
  expect(() => receivedSub.remove()).not.toThrow();

  await expect(notifications.getLastNotificationResponseAsync()).resolves.toBeNull();
  await expect(notifications.getPermissionsAsync()).rejects.toMatchObject({ code: 'PUSH_MODULE_UNAVAILABLE' });
  await expect(notifications.getExpoPushTokenAsync({ projectId: 'test' })).rejects.toMatchObject({ code: 'PUSH_MODULE_UNAVAILABLE' });
});
