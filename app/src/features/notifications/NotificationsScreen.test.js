import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { api } from '../../services/api';
import { loadMealReminderState, markAllMealRemindersRead, markMealReminderRead } from '../../services/meal-reminder-storage';
import NotificationsScreen, { notificationGroup } from './NotificationsScreen';

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
}));
jest.mock('../../services/api', () => ({ api: {
  getMyNotifications: jest.fn(), markMyNotificationRead: jest.fn(), markAllMyNotificationsRead: jest.fn(),
} }));
jest.mock('../../services/meal-reminder-storage', () => ({
  loadMealReminderState: jest.fn(),
  markMealReminderRead: jest.fn(),
  markAllMealRemindersRead: jest.fn(),
}));

const items = [
  { id: 'notice-1', kind: 'assistant', title: 'Trợ lý ảo ViCi có cập nhật', body: 'Mở ứng dụng để xem thông tin mới nhất.', readAt: null, createdAt: new Date().toISOString() },
  { id: 'notice-2', kind: 'nutrition', title: 'Cập nhật dinh dưỡng', body: 'Mở ứng dụng để xem thông tin mới nhất.', readAt: '2026-11-23T01:00:00Z', createdAt: '2026-11-23T01:00:00Z' },
];

beforeEach(() => {
  jest.clearAllMocks();
  api.getMyNotifications.mockResolvedValue({ items, pagination: { hasMore: false } });
  api.markMyNotificationRead.mockResolvedValue({ updated: true });
  api.markAllMyNotificationsRead.mockResolvedValue({ updated: true });
  loadMealReminderState.mockResolvedValue({ items: [], deliveredKeys: [] });
  markMealReminderRead.mockResolvedValue({ items: [], deliveredKeys: [] });
  markAllMealRemindersRead.mockResolvedValue({ items: [], deliveredKeys: [] });
});

test('loads persisted account notifications, filters unread state, marks one read, then navigates', async () => {
  const onNavigate = jest.fn();
  const screen = render(<NotificationsScreen accountId="account-1" onNavigate={onNavigate} />);
  expect(await screen.findByText('Trợ lý ảo ViCi có cập nhật')).toBeTruthy();
  expect(api.getMyNotifications).toHaveBeenCalledWith({ limit: 50, offset: 0, unread: false });
  fireEvent.press(screen.getByRole('tab', { name: 'Chưa đọc' }));
  expect(screen.getByText('Trợ lý ảo ViCi có cập nhật')).toBeTruthy();
  expect(screen.queryByText('Cập nhật dinh dưỡng')).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: /Trợ lý ảo ViCi có cập nhật/ }));
  await waitFor(() => expect(api.markMyNotificationRead).toHaveBeenCalledWith('notice-1'));
  await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('chat'));
  expect(screen.getByText('Không còn thông báo chưa đọc')).toBeTruthy();
  expect(Notifications.addNotificationReceivedListener).toHaveBeenCalledTimes(1);
});

test('renders centered header, Tất cả / Chưa đọc tabs, and optional back action', async () => {
  const onBack = jest.fn();
  const screen = render(<NotificationsScreen accountId="account-1" onBack={onBack} />);

  expect(await screen.findByRole('header', { name: 'Thông báo' })).toBeTruthy();
  expect(screen.getByTestId('screen-header-absolute-center')).toBeTruthy();
  expect(screen.getByRole('tab', { name: 'Tất cả' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByRole('tab', { name: 'Chưa đọc' }).props.accessibilityState.selected).toBe(false);
  expect(screen.getByRole('button', { name: 'Đọc tất cả' })).toBeTruthy();
  expect(screen.queryByText(/Thông báo đẩy, nếu/)).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại' }));
  expect(onBack).toHaveBeenCalledTimes(1);
});

test('marks every notice read through the account API', async () => {
  const screen = render(<NotificationsScreen accountId="account-1" />);
  expect(await screen.findByText('Trợ lý ảo ViCi có cập nhật')).toBeTruthy();
  fireEvent.press(screen.getByRole('tab', { name: 'Chưa đọc' }));
  fireEvent.press(screen.getByRole('button', { name: 'Đọc tất cả' }));
  await waitFor(() => expect(api.markAllMyNotificationsRead).toHaveBeenCalledTimes(1));
  expect(screen.getByText('Không còn thông báo chưa đọc')).toBeTruthy();
});

test('shows a retry state when notification loading fails', async () => {
  api.getMyNotifications.mockRejectedValueOnce(new Error('API is unavailable'));
  const screen = render(<NotificationsScreen accountId="account-1" />);
  expect(await screen.findByText('API is unavailable')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Thử tải lại' }));
  await waitFor(() => expect(api.getMyNotifications).toHaveBeenCalledTimes(2));
});

test('groups account notices by local calendar date', () => {
  const now = new Date('2026-11-24T12:00:00');
  expect(notificationGroup('2026-11-24T00:01:00', now)).toBe('today');
  expect(notificationGroup('2026-11-23T12:00:00', now)).toBe('yesterday');
  expect(notificationGroup('2026-11-19T12:00:00', now)).toBe('week');
  expect(notificationGroup('2026-11-10T12:00:00', now)).toBe('older');
});

test('renders meal reminder notifications with a bottom button to open planner', async () => {
  loadMealReminderState.mockResolvedValue({
    items: [{
      id: 'meal-reminder-2026-12-09-LUNCH-1',
      kind: 'nutrition',
      mealType: 'LUNCH',
      actionRoute: 'planner',
      actionLabel: 'Xem thực đơn',
      title: 'Đến giờ Bữa trưa',
      body: 'Đã đến 12:00 – giờ bữa trưa. Hãy xem thực đơn gợi ý cho bữa ăn này.',
      readAt: null,
      createdAt: new Date().toISOString(),
      source: 'local-meal-reminder',
    }],
    deliveredKeys: ['2026-12-09:LUNCH'],
  });
  const onNavigate = jest.fn();
  const screen = render(<NotificationsScreen accountId="account-1" onNavigate={onNavigate} />);

  expect(await screen.findByText('Đến giờ Bữa trưa')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Xem thực đơn' }));
  await waitFor(() => expect(markMealReminderRead).toHaveBeenCalledWith('account-1', 'meal-reminder-2026-12-09-LUNCH-1'));
  await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('planner'));
});
