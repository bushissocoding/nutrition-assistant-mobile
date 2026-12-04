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
  { key: routes.home, icon: 'house', title: 'Trang chủ' },
  { key: routes.chat, icon: 'message-circle', title: 'Trò chuyện' },
  { key: routes.profile, icon: 'user', title: 'Hồ sơ' },
  { key: routes.dashboard, icon: 'chart-no-axes-column', title: 'Báo cáo' },
]);
