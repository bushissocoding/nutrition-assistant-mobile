import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert, StyleSheet } from 'react-native';
import { api } from '../../services/api';
import { registerPushDevice } from '../../services/push-notifications';
import { clearDeliveredMealKey, loadMealReminderSettings, saveMealReminderSettings } from '../../services/meal-reminder-storage';
import { DEFAULT_MEAL_REMINDER_SETTINGS } from '../notifications/meal-reminder-model.cjs';
import SettingsScreen from './SettingsScreen';

jest.mock('../../services/api', () => ({ api: { getMyNotificationPreferences: jest.fn(), saveMyNotificationPreferences: jest.fn() } }));
jest.mock('../../services/push-notifications', () => ({ registerPushDevice: jest.fn() }));
jest.mock('../../services/meal-reminder-storage', () => ({
  loadMealReminderSettings: jest.fn(),
  saveMealReminderSettings: jest.fn(),
  clearDeliveredMealKey: jest.fn(),
}));

const notificationPreferences = { inAppNotifications: true, pushEnabled: false };

beforeEach(() => {
  jest.clearAllMocks();
  api.getMyNotificationPreferences.mockResolvedValue({ preferences: { ...notificationPreferences, updatedAt: '2026-11-23T00:00:00Z' } });
  api.saveMyNotificationPreferences.mockImplementation(async value => ({ preferences: { ...value, updatedAt: '2026-11-24T00:00:00Z' } }));
  loadMealReminderSettings.mockResolvedValue(JSON.parse(JSON.stringify(DEFAULT_MEAL_REMINDER_SETTINGS)));
  saveMealReminderSettings.mockImplementation(async (_accountId, value) => value);
  clearDeliveredMealKey.mockResolvedValue({ items: [], deliveredKeys: [] });
});

test('notification preferences load from the account and save changes to the API', async () => {
  const screen = render(<SettingsScreen screen="settings-notifications" account={{ id: 'account-1' }} />);
  const inAppToggle = await screen.findByRole('switch', { name: 'Thông báo trong ứng dụng' });
  await waitFor(() => expect(inAppToggle.props.accessibilityState.disabled).toBe(false));
  expect(inAppToggle.props.accessibilityState.checked).toBe(true);
  fireEvent.press(inAppToggle);
  await waitFor(() => expect(api.saveMyNotificationPreferences).toHaveBeenCalledWith({ ...notificationPreferences, inAppNotifications: false }));
  expect(screen.getByRole('switch', { name: 'Thông báo trong ứng dụng' }).props.accessibilityState.checked).toBe(false);
});

test('enables push only after OS device registration succeeds and records the account choice', async () => {
  registerPushDevice.mockResolvedValue({ expoPushToken: 'ExponentPushToken[device-token]', platform: 'ios' });
  const screen = render(<SettingsScreen screen="settings-notifications" account={{ id: 'account-1' }} />);
  const push = await screen.findByRole('switch', { name: 'Gửi tới thiết bị này' });
  await waitFor(() => expect(push.props.accessibilityState.disabled).toBe(false));
  fireEvent.press(push);
  await waitFor(() => expect(registerPushDevice).toHaveBeenCalledWith({ api, userId: 'account-1' }));
  await waitFor(() => expect(api.saveMyNotificationPreferences).toHaveBeenCalledWith({ ...notificationPreferences, pushEnabled: true }));
  expect(screen.getByRole('switch', { name: 'Gửi tới thiết bị này' }).props.accessibilityState.checked).toBe(true);
});

test('rolls push opt-in back if the device cannot be registered', async () => {
  registerPushDevice.mockRejectedValue(new Error('EAS Project ID is missing'));
  const screen = render(<SettingsScreen screen="settings-notifications" account={{ id: 'account-1' }} />);
  fireEvent.press(await screen.findByRole('switch', { name: 'Gửi tới thiết bị này' }));
  await waitFor(() => expect(api.saveMyNotificationPreferences).toHaveBeenCalledTimes(2));
  expect(api.saveMyNotificationPreferences.mock.calls[1][0]).toMatchObject({ pushEnabled: false });
  expect(await screen.findByText('EAS Project ID is missing')).toBeTruthy();
  expect(screen.getByRole('switch', { name: 'Gửi tới thiết bị này' }).props.accessibilityState.checked).toBe(false);
});

test('settings main screen groups account controls and opens notification settings', () => {
  const onNavigate = jest.fn();
  const screen = render(<SettingsScreen onNavigate={onNavigate} />);
  fireEvent.press(screen.getByRole('button', { name: /Cài đặt thông báo/ }));
  expect(onNavigate).toHaveBeenCalledWith('settings-notifications');
  expect(screen.getByText('Quản lý mật khẩu')).toBeTruthy();
  expect(screen.getByText('Điều chỉnh giao diện')).toBeTruthy();
  expect(screen.getByText('Xóa tài khoản')).toBeTruthy();
  expect(screen.queryByText('Chính sách và quyền riêng tư')).toBeNull();
  expect(screen.queryByText('TÀI KHOẢN ĐANG DÙNG')).toBeNull();
  expect(screen.queryByText(/Hồ sơ cá nhân được tải từ API/)).toBeNull();
});

test('account settings exposes Personalization and navigates to it', () => {
  const onNavigate = jest.fn();
  const screen = render(<SettingsScreen screen="settings" onNavigate={onNavigate} />);
  const personalizationRow = screen.getByRole('button', { name: /Cá nhân hóa/ });
  expect(screen.getByText('Tùy chỉnh khẩu vị, ngân sách và mục tiêu bữa ăn')).toBeTruthy();
  fireEvent.press(personalizationRow);
  expect(onNavigate).toHaveBeenCalledWith('personalization');
});

test('display settings expose an accessible elderly mode switch that updates app typography', () => {
  const onToggleElderlyMode = jest.fn();
  const screen = render(<SettingsScreen screen="settings-display" elderlyMode={false} onToggleElderlyMode={onToggleElderlyMode} />);

  expect(screen.getByText('Điều chỉnh giao diện')).toBeTruthy();
  const elderlyMode = screen.getByRole('switch', { name: 'Chế độ người cao tuổi' });
  expect(elderlyMode.props.accessibilityState.checked).toBe(false);
  expect(screen.getByText(/tăng cỡ chữ trong toàn bộ ứng dụng/i)).toBeTruthy();
  fireEvent.press(elderlyMode);
  expect(onToggleElderlyMode).toHaveBeenCalledWith(true);
});

test('forgot password opens recovery from account settings', () => {
  const onForgotPassword = jest.fn();
  const screen = render(<SettingsScreen screen="settings-password" onForgotPassword={onForgotPassword} />);
  fireEvent.press(screen.getByRole('button', { name: 'Quên mật khẩu?' }));
  expect(onForgotPassword).toHaveBeenCalledTimes(1);
});

test('password changes use the authenticated account service', async () => {
  const onUpdatePassword = jest.fn().mockResolvedValue({ status: 'updated' });
  const screen = render(<SettingsScreen screen="settings-password" onUpdatePassword={onUpdatePassword} />);
  fireEvent.changeText(screen.getByLabelText('Mật khẩu hiện tại'), 'current-pass');
  fireEvent.changeText(screen.getByLabelText('Mật khẩu mới'), 'secure-pass');
  fireEvent.changeText(screen.getByLabelText('Xác nhận mật khẩu mới'), 'secure-pass');
  fireEvent.press(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
  await waitFor(() => expect(onUpdatePassword).toHaveBeenCalledWith({ currentPassword: 'current-pass', password: 'secure-pass', confirmPassword: 'secure-pass' }));
  expect(await screen.findByText('Đã cập nhật mật khẩu.')).toBeTruthy();
});

test('requires the current password before submitting a password change', () => {
  const onUpdatePassword = jest.fn();
  const screen = render(<SettingsScreen screen="settings-password" onUpdatePassword={onUpdatePassword} />);
  fireEvent.changeText(screen.getByLabelText('Mật khẩu mới'), 'secure-pass');
  fireEvent.changeText(screen.getByLabelText('Xác nhận mật khẩu mới'), 'secure-pass');
  fireEvent.press(screen.getByRole('button', { name: 'Đổi mật khẩu' }));

  expect(onUpdatePassword).not.toHaveBeenCalled();
  expect(screen.getByText('Vui lòng nhập mật khẩu hiện tại.')).toBeTruthy();
});

test('places the forgot-password link below confirmation and aligns it to the left', () => {
  const screen = render(<SettingsScreen screen="settings-password" onForgotPassword={jest.fn()} />);
  const forgotButton = screen.getByRole('button', { name: 'Quên mật khẩu?' });

  expect(screen.getByLabelText('Mật khẩu hiện tại')).toBeTruthy();
  expect(StyleSheet.flatten(forgotButton.props.style).alignSelf).toBe('flex-start');
  expect(screen.getByLabelText('Xác nhận mật khẩu mới')).toBeTruthy();
});

test('recovery phone is shown only after the OTP verification action succeeds', async () => {
  const onRequestPhoneLink = jest.fn().mockResolvedValue({ status: 'verification-required' });
  const onVerifyPhoneLink = jest.fn().mockResolvedValue({ status: 'verified' });
  const screen = render(<SettingsScreen screen="settings-phone" onRequestPhoneLink={onRequestPhoneLink} onVerifyPhoneLink={onVerifyPhoneLink} />);
  fireEvent.changeText(screen.getByLabelText('Số điện thoại (E.164)'), '+84900123456');
  fireEvent.press(screen.getByRole('button', { name: 'Liên kết số điện thoại' }));
  await waitFor(() => expect(onRequestPhoneLink).toHaveBeenCalledWith('+84900123456'));
  fireEvent.changeText(screen.getByLabelText('Mã xác nhận SMS'), '123456');
  fireEvent.press(screen.getByRole('button', { name: 'Xác minh số điện thoại' }));
  await waitFor(() => expect(onVerifyPhoneLink).toHaveBeenCalledWith({ phone: '+84900123456', token: '123456' }));
  expect(await screen.findByText('Số điện thoại đã được xác minh.')).toBeTruthy();
});

test('account data can be exported and account deletion requires the destructive confirmation action', async () => {
  const onExportAccount = jest.fn();
  const onDeleteAccount = jest.fn().mockResolvedValue(undefined);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const screen = render(<SettingsScreen screen="settings-delete" onExportAccount={onExportAccount} onDeleteAccount={onDeleteAccount} />);
  const exportButton = screen.getByRole('button', { name: 'Xuất dữ liệu của tôi' });
  const exportStyle = StyleSheet.flatten(exportButton.props.style);
  fireEvent.press(exportButton);
  expect(onExportAccount).toHaveBeenCalledTimes(1);
  const deleteButton = screen.getByRole('button', { name: 'Xóa tài khoản vĩnh viễn' });
  const deleteStyle = StyleSheet.flatten(deleteButton.props.style);
  const dimensions = style => ({ width: style.width, height: style.height, paddingHorizontal: style.paddingHorizontal, alignSelf: style.alignSelf });
  expect(dimensions(deleteStyle)).toEqual(dimensions(exportStyle));
  expect(dimensions(exportStyle)).toEqual({ width: '80%', height: 60, paddingHorizontal: 12, alignSelf: 'center' });
  fireEvent.press(deleteButton);
  const destructiveAction = alert.mock.calls[0][2].find(action => action.style === 'destructive');
  await destructiveAction.onPress();
  await waitFor(() => expect(onDeleteAccount).toHaveBeenCalledTimes(1));
  alert.mockRestore();
});

test('help questions expand to show the prototype service boundary', () => {
  const screen = render(<SettingsScreen screen="settings-help" />);
  fireEvent.press(screen.getByText('Ứng dụng có tư vấn y tế không?'));
  expect(screen.getByText(/không chẩn đoán hoặc điều trị/i)).toBeTruthy();
});

test('shows help center tabs and FAQ categories without a search field', () => {
  const screen = render(<SettingsScreen screen="settings-help" />);

  expect(screen.getByText('Trung Tâm Hỗ Trợ')).toBeTruthy();
  expect(StyleSheet.flatten(screen.getByTestId('settings-scroll').props.contentContainerStyle).paddingHorizontal).toBe(20);
  expect(screen.queryByLabelText('Tìm kiếm trợ giúp')).toBeNull();
  expect(screen.getByRole('tab', { name: 'Hỏi đáp' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByRole('button', { name: 'Phổ biến' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Dịch vụ' }));
  expect(screen.getByText('Tôi có thể chụp ảnh kết quả xét nghiệm không?')).toBeTruthy();
  expect(screen.queryByText('Tôi có thể đặt lịch với nhà cung cấp không?')).toBeNull();
  expect(screen.queryByText('Ứng dụng có tư vấn y tế không?')).toBeNull();
});

test('shows expandable website and Facebook rows with their current setup status', () => {
  const screen = render(<SettingsScreen screen="settings-help" />);
  fireEvent.press(screen.getByRole('tab', { name: 'Liên hệ' }));

  const website = screen.getByRole('button', { name: 'Website' });
  expect(website.props.accessibilityState.expanded).toBe(false);
  fireEvent.press(website);
  expect(screen.getByText('Website hỗ trợ chưa được cấu hình.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Facebook' })).toBeTruthy();
});

test('keeps the consent receipt and its actions inside Privacy', () => {
  const onReviewConsent = jest.fn();
  const onWithdrawConsent = jest.fn();
  const screen = render(<SettingsScreen
    screen="settings-privacy"
    consentRecord={{ version: '2026-11-24-v1', acceptedAt: '2026-11-24T00:00:00.000Z' }}
    onReviewConsent={onReviewConsent}
    onWithdrawConsent={onWithdrawConsent}
  />);

  expect(screen.getByText('Biên nhận đồng ý')).toBeTruthy();
  expect(screen.getByText(/2026-11-24-v1/)).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Xem lại nội dung và lựa chọn' }));
  fireEvent.press(screen.getByRole('button', { name: 'Thu hồi quyền xử lý dữ liệu' }));
  expect(onReviewConsent).toHaveBeenCalledTimes(1);
  expect(onWithdrawConsent).toHaveBeenCalledTimes(1);
});

test('manages master meal reminder switch, 4 meal toggles, and custom time picker', async () => {
  const onMealRemindersChange = jest.fn();
  const screen = render(<SettingsScreen screen="settings-notifications" account={{ id: 'account-1' }} onMealRemindersChange={onMealRemindersChange} />);

  const master = await screen.findByRole('switch', { name: 'Thông báo đến giờ ăn' });
  await waitFor(() => expect(master.props.accessibilityState.disabled).toBe(false));
  expect(master.props.accessibilityState.checked).toBe(true);

  for (const label of ['Bữa sáng', 'Bữa trưa', 'Bữa phụ', 'Bữa tối']) {
    expect(screen.getByRole('switch', { name: `Nhắc ${label}` }).props.accessibilityState.checked).toBe(true);
  }

  fireEvent.press(screen.getByRole('button', { name: 'Chọn giờ Bữa sáng' }));
  fireEvent.changeText(screen.getByLabelText('Giờ'), '07');
  fireEvent.changeText(screen.getByLabelText('Phút'), '45');
  fireEvent.press(screen.getByRole('button', { name: 'Lưu giờ' }));

  await waitFor(() => expect(saveMealReminderSettings).toHaveBeenCalledWith('account-1', expect.objectContaining({
    enabled: true,
    meals: expect.objectContaining({ BREAKFAST: { enabled: true, time: '07:45' } }),
  })));
  expect(clearDeliveredMealKey).toHaveBeenCalledTimes(1);
  expect(onMealRemindersChange).toHaveBeenCalled();

  fireEvent.press(screen.getByRole('switch', { name: 'Thông báo đến giờ ăn' }));
  await waitFor(() => expect(saveMealReminderSettings).toHaveBeenLastCalledWith('account-1', expect.objectContaining({ enabled: false })));
});
