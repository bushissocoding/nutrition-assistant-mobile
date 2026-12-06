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

test('loads and saves special diets, avoided ingredients, and monthly budget while preserving server fields', async () => {
  const screen = render(<PersonalizationScreen onBack={jest.fn()} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Dairy Free' })).toBeTruthy());

  fireEvent.press(screen.getByRole('button', { name: 'Dairy Free' }));
  fireEvent.press(screen.getByRole('button', { name: 'Vegan' }));
  fireEvent.press(screen.getByRole('button', { name: 'Thịt bò' }));
  fireEvent.press(screen.getByRole('button', { name: 'Nấm' }));
  fireEvent.changeText(screen.getByLabelText('Ngân sách tháng (đồng)'), '5200000');
  fireEvent.press(screen.getByRole('button', { name: 'Lưu lựa chọn' }));

  await waitFor(() => expect(api.saveMyPersonalization).toHaveBeenCalledWith({
    dietaryVariety: 'balanced',
    foodPreferences: ['Vietnamese'],
    allergyReminder: true,
    trackConfirmedTargets: false,
    monthlyBudgetVnd: 5200000,
    specialDiets: ['dairy_free', 'vegan'],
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
