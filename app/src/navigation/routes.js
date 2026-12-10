export const routes = Object.freeze({
  home: 'home',
  planner: 'planner',
  bloodScan: 'blood-scan',
  grocery: 'grocery',
  diary: 'diary',
  dashboard: 'dashboard',
  profile: 'profile',
  chat: 'chat',
  notifications: 'notifications',
  settings: 'settings',
  medicalRecord: 'medical-record',
  personalization: 'personalization',
});

export const bottomTabs = Object.freeze([
  { key: routes.home, icon: 'house', title: 'Trang chủ' },
  { key: routes.notifications, icon: 'bell', title: 'Thông báo' },
  { key: routes.profile, icon: 'user', title: 'Hồ sơ' },
  { key: routes.dashboard, icon: 'chart-no-axes-column', title: 'Báo cáo' },
]);
