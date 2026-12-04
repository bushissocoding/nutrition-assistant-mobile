export const routes = Object.freeze({
  home: 'home',
  planner: 'planner',
  database: 'database',
  grocery: 'grocery',
  diary: 'diary',
  dashboard: 'dashboard',
  profile: 'profile',
  profilePaymentMethods: 'profile-payment-methods',
  appointments: 'appointments',
  appointmentList: 'appointments-list',
  chat: 'chat',
  assistantChat: 'assistant-chat',
  doctorChat: 'doctor-chat',
  notifications: 'notifications',
  settings: 'settings',
  medicalRecord: 'medical-record',
  personalization: 'personalization',
});

export const bottomTabs = Object.freeze([
  { key: routes.home, icon: '⌂', title: 'Trang chủ' },
  { key: routes.chat, icon: '◌', title: 'Trò chuyện' },
  { key: routes.profile, icon: '♙', title: 'Hồ sơ' },
  { key: routes.dashboard, icon: '▥', title: 'Báo cáo' },
]);
