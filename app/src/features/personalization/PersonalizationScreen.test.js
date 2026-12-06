import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import PersonalizationScreen from './PersonalizationScreen';
import { api } from '../../services/api';

jest.mock('../../services/api', () => ({
  api: {
    getMyPersonalization: jest.fn(),
    saveMyPersonalization: jest.fn(),
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  api.getMyPersonalization.mockResolvedValue({
    preferences: {
      dietaryVariety: 'balanced',
      foodPreferences: ['Vietnamese'],
      allergyReminder: true,
      trackConfirmedTargets: false,
      monthlyBudgetVnd: null,
      specialDiets: [],
      avoidedIngredients: [],
      updatedAt: '2026-11-24T00:00:00.000Z',
    },
  });
  api.saveMyPersonalization.mockImplementation(async preferences => ({
    preferences: { ...preferences, updatedAt: '2026-11-25T00:00:00.000Z' },
  }));
});

test('shows only the three personalization sections and save button without legacy controls', async () => {
  const screen = render(<PersonalizationScreen onBack={jest.fn()} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Dairy Free' })).toBeTruthy());

  expect(screen.getByText('Chế độ ăn đặc biệt')).toBeTruthy();
  expect(screen.getByText('Nguyên liệu cần tránh')).toBeTruthy();
  expect(screen.getByText('Ngân sách chi tiêu mong muốn')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Lưu lựa chọn' })).toBeTruthy();

  expect(screen.queryByText('Mức độ phong phú thực đơn')).toBeNull();
  expect(screen.queryByText('Ưu tiên món ăn')).toBeNull();
  expect(screen.queryByText('Theo dõi mục tiêu đã xác nhận')).toBeNull();
  expect(screen.queryByText('Nhắc kiểm tra thành phần gây dị ứng')).toBeNull();
  expect(screen.queryByText('Chỉnh sửa hồ sơ sức khỏe')).toBeNull();
  expect(screen.queryByText('Thêm kết quả xét nghiệm')).toBeNull();
});

test('loads and saves single special diet, avoided ingredients, and uncapped monthly budget', async () => {
  const screen = render(<PersonalizationScreen onBack={jest.fn()} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Dairy Free' })).toBeTruthy());

  // Selecting Vegan replaces Dairy Free (single-select) and shows the exact diet name in summary
  fireEvent.press(screen.getByRole('button', { name: 'Dairy Free' }));
  expect(screen.getByRole('button', { name: 'Dairy Free' }).props.accessibilityState.selected).toBe(true);
  fireEvent.press(screen.getByRole('button', { name: 'Vegan' }));
  expect(screen.getByRole('button', { name: 'Dairy Free' }).props.accessibilityState.selected).toBe(false);
  expect(screen.getByRole('button', { name: 'Vegan' }).props.accessibilityState.selected).toBe(true);

  fireEvent.press(screen.getByRole('button', { name: 'Thịt bò' }));
  fireEvent.press(screen.getByRole('button', { name: 'Nấm' }));
  expect(screen.getByText('2 nguyên liệu')).toBeTruthy();

  // Custom monthly budget has no upper cap (e.g. 500,000,000 VND is valid)
  fireEvent.changeText(screen.getByLabelText('Ngân sách tháng (đồng)'), '500000000');
  expect(screen.getByRole('button', { name: 'Lưu lựa chọn' }).props.accessibilityState.disabled).toBe(false);
  fireEvent.press(screen.getByRole('button', { name: 'Lưu lựa chọn' }));

  await waitFor(() => expect(api.saveMyPersonalization).toHaveBeenCalledWith({
    dietaryVariety: 'balanced',
    foodPreferences: ['Vietnamese'],
    allergyReminder: true,
    trackConfirmedTargets: false,
    monthlyBudgetVnd: 500000000,
    specialDiets: ['vegan'],
    avoidedIngredients: ['beef', 'mushroom'],
  }));
  expect(screen.getByText('Lựa chọn cá nhân hóa đã được lưu vào tài khoản.')).toBeTruthy();
  expect(api.getMyPersonalization).toHaveBeenCalledTimes(1);
});

test('renders all four special diets, avoided ingredients with clear action, and budget presets', async () => {
  const screen = render(<PersonalizationScreen />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Dairy Free' })).toBeTruthy());

  expect(screen.getByText('Ăn theo chế độ không dùng sữa')).toBeTruthy();
  expect(screen.getByText('Ăn theo chế độ không dùng gluten')).toBeTruthy();
  expect(screen.getByText('Ăn thuần chay (không trứng, không sữa)')).toBeTruthy();
  expect(screen.getByText('Ăn chay thường')).toBeTruthy();

  fireEvent.press(screen.getByRole('button', { name: 'Rượu' }));
  fireEvent.press(screen.getByRole('button', { name: 'Tôm' }));
  expect(screen.getByText('Xóa tất cả (2)')).toBeTruthy();
  fireEvent.press(screen.getByText('Xóa tất cả (2)'));
  expect(screen.queryByText(/Xóa tất cả/)).toBeNull();

  fireEvent.press(screen.getByRole('button', { name: '5 triệu' }));
  expect(screen.getByLabelText('Ngân sách tháng (đồng)').props.value).toBe('5000000');
  expect(screen.getByText('Ước tính mỗi ngày')).toBeTruthy();
});

test('requires a valid monthly budget amount before saving a typed value', async () => {
  const screen = render(<PersonalizationScreen />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Dairy Free' })).toBeTruthy());

  fireEvent.changeText(screen.getByLabelText('Ngân sách tháng (đồng)'), '99999');
  expect(screen.getByRole('button', { name: 'Lưu lựa chọn' }).props.accessibilityState.disabled).toBe(true);
  expect(api.saveMyPersonalization).not.toHaveBeenCalled();
});

test('keeps edits visible and offers a retry after an account preference save failure', async () => {
  api.saveMyPersonalization.mockRejectedValueOnce(new Error('API tạm thời không sẵn sàng.'));
  const screen = render(<PersonalizationScreen />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Gluten Free' })).toBeTruthy());

  fireEvent.press(screen.getByRole('button', { name: 'Gluten Free' }));
  fireEvent.press(screen.getByRole('button', { name: 'Lưu lựa chọn' }));

  expect(await screen.findByText('API tạm thời không sẵn sàng.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Gluten Free' }).props.accessibilityState.selected).toBe(true);

  fireEvent.press(screen.getByRole('button', { name: 'Lưu lựa chọn' }));
  await waitFor(() => expect(api.saveMyPersonalization).toHaveBeenCalledTimes(2));
  expect(screen.getByText('Lựa chọn cá nhân hóa đã được lưu vào tài khoản.')).toBeTruthy();
});

test('navigates back immediately when there are no unsaved changes', async () => {
  const onBack = jest.fn();
  const screen = render(<PersonalizationScreen onBack={onBack} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Dairy Free' })).toBeTruthy());

  fireEvent.press(screen.getByRole('button', { name: 'Quay lại' }));
  expect(onBack).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('unsaved-personalization-modal')).toBeNull();
});

test('prompts before leaving when there are unsaved changes and supports discard or save-and-leave', async () => {
  const onBack = jest.fn();
  const screen = render(<PersonalizationScreen onBack={onBack} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Dairy Free' })).toBeTruthy());

  fireEvent.press(screen.getByRole('button', { name: 'Vegan' }));
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại' }));

  expect(onBack).not.toHaveBeenCalled();
  expect(screen.getByTestId('unsaved-personalization-modal')).toBeTruthy();
  expect(screen.getByText('Chưa lưu thay đổi')).toBeTruthy();

  // Stay on screen
  fireEvent.press(screen.getByRole('button', { name: 'Ở lại' }));
  expect(onBack).not.toHaveBeenCalled();

  // Press back again and save-and-leave
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại' }));
  fireEvent.press(screen.getByRole('button', { name: 'Lưu và thoát' }));

  await waitFor(() => expect(api.saveMyPersonalization).toHaveBeenCalledWith(expect.objectContaining({ specialDiets: ['vegan'] })));
  await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
});

test('allows discarding unsaved changes from the leave confirmation modal', async () => {
  const onBack = jest.fn();
  const screen = render(<PersonalizationScreen onBack={onBack} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Dairy Free' })).toBeTruthy());

  fireEvent.press(screen.getByRole('button', { name: 'Thịt bò' }));
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại' }));
  fireEvent.press(screen.getByRole('button', { name: 'Bỏ thay đổi' }));

  expect(api.saveMyPersonalization).not.toHaveBeenCalled();
  expect(onBack).toHaveBeenCalledTimes(1);
});
