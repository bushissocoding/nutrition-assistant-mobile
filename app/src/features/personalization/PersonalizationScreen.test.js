import React, { useState } from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import PersonalizationScreen from './PersonalizationScreen';
import { api } from '../../services/api';
import * as ImagePicker from 'expo-image-picker';
import { recognizeLabImage } from '../../services/health-record-ocr';

jest.mock('../../services/api', () => ({
  api: {
    getMyPersonalization: jest.fn(),
    saveMyPersonalization: jest.fn(),
    extractMyHealthRecordImage: jest.fn(),
    analyzeMyHealthRecordNutrition: jest.fn(),
    saveMyHealthRecord: jest.fn(),
    uploadMyHealthRecordSource: jest.fn(),
  },
}));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}));
jest.mock('../../services/health-record-ocr', () => ({ recognizeLabImage: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
  api.getMyPersonalization.mockResolvedValue({
    preferences: {
      dietaryVariety: 'balanced',
      foodPreferences: ['Vietnamese'],
      allergyReminder: true,
      trackConfirmedTargets: false,
      monthlyBudgetVnd: null,
      includeSnack: false,
      specialDiets: [],
      avoidedIngredients: [],
      updatedAt: '2026-11-24T00:00:00.000Z',
    },
  });
  api.saveMyPersonalization.mockImplementation(async preferences => ({
    preferences: { ...preferences, updatedAt: '2026-11-25T00:00:00.000Z' },
  }));
  ImagePicker.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///lab.jpg', fileName: 'panel.jpg', fileSize: 1024, mimeType: 'image/jpeg' }] });
  ImagePicker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true });
  ImagePicker.launchCameraAsync.mockResolvedValue({ canceled: true, assets: [] });
  recognizeLabImage.mockResolvedValue({ candidates: [{ id: 'ocr-1', name: 'Glucose', value: '5.4', unit: 'mmol/L', referenceRange: '3.9–5.5', confirmed: false }] });
  api.saveMyHealthRecord.mockResolvedValue({ record: { id: 'record-1' } });
  api.uploadMyHealthRecordSource.mockResolvedValue({ record: { id: 'record-1', source: { available: true } } });
  global.fetch = jest.fn().mockResolvedValue({ async blob() { return new Blob(['jpeg'], { type: 'image/jpeg' }); } });
});

test('shows personalization sections and the optional snack control', async () => {
  const screen = render(<PersonalizationScreen onBack={jest.fn()} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Dairy Free' })).toBeTruthy());

  expect(screen.getByText('Chế độ ăn đặc biệt')).toBeTruthy();
  expect(screen.getByText('Nguyên liệu cần tránh')).toBeTruthy();
  expect(screen.getAllByText('Bữa phụ')).toHaveLength(2);
  expect(screen.getByRole('switch', { name: 'Có bữa phụ' }).props.accessibilityState.checked).toBe(false);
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
    includeSnack: false,
    specialDiets: ['vegan'],
    avoidedIngredients: ['beef', 'mushroom'],
  }));
  expect(screen.getByText('Lựa chọn cá nhân hóa đã được lưu vào tài khoản.')).toBeTruthy();
  expect(api.getMyPersonalization).toHaveBeenCalledTimes(1);
});

test('saves the optional snack setting and exposes the selected state', async () => {
  const screen = render(<PersonalizationScreen />);
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Có bữa phụ' })).toBeTruthy());

  fireEvent.press(screen.getByRole('switch', { name: 'Có bữa phụ' }));
  expect(screen.getByRole('switch', { name: 'Có bữa phụ' }).props.accessibilityState.checked).toBe(true);
  fireEvent.press(screen.getByRole('button', { name: 'Lưu lựa chọn' }));

  await waitFor(() => expect(api.saveMyPersonalization).toHaveBeenCalledWith(expect.objectContaining({ includeSnack: true })));
  expect(screen.getByText('Có')).toBeTruthy();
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

function ScanConsentWrapper({ onBack = jest.fn(), profile = null, onSaveProfile = jest.fn() }) {
  const [enabled, setEnabled] = useState(false);
  return (
    <PersonalizationScreen
      initialScreen="scan"
      profile={profile}
      onSaveProfile={onSaveProfile}
      onBack={onBack}
      healthRecordConsent={enabled}
      onEnableHealthRecordStorage={async () => setEnabled(true)}
      onOpenMedicalRecord={jest.fn()}
    />
  );
}

test('opens blood test scan flow with simplified UI, bottom agree-all control, and saves without auto AI analysis', async () => {
  const unavailableError = new Error('Bản cài đặt chưa bật OCR ngoại tuyến.');
  unavailableError.code = 'OCR_UNAVAILABLE';
  recognizeLabImage.mockRejectedValueOnce(unavailableError);
  api.extractMyHealthRecordImage.mockResolvedValueOnce({
    suggestedTitle: 'PHIẾU KẾT QUẢ XÉT NGHIỆM MÁU',
    suggestedDate: '2023-10-20',
    candidates: [
      { id: 'ocr-1', name: 'WBC', value: '6.8', unit: 'K/µL', referenceRange: '4.0–10.0', confirmed: false },
      { id: 'ocr-2', name: 'Glucose', value: '145', unit: 'mg/dL', referenceRange: '70–110', confirmed: false },
    ],
  });

  const screen = render(<ScanConsentWrapper />);
  fireEvent.press(screen.getByText('Đồng ý lưu hồ sơ xét nghiệm'));
  await waitFor(() => expect(screen.getByLabelText('Chọn ảnh kết quả xét nghiệm')).toBeTruthy());

  fireEvent.press(screen.getByLabelText('Chọn ảnh kết quả xét nghiệm'));
  await waitFor(() => expect(screen.getByLabelText('Tên chỉ số 1').props.value).toBe('WBC'));
  expect(api.extractMyHealthRecordImage).toHaveBeenCalledWith(expect.any(Blob), 'image/jpeg');
  expect(api.saveMyHealthRecord).not.toHaveBeenCalled();

  // Verify removed sections and labels
  expect(screen.queryByText('Rà soát nội dung trước khi lưu')).toBeNull();
  expect(screen.queryByText('Tách tự động từ văn bản phiếu xét nghiệm')).toBeNull();
  expect(screen.queryByText('Thêm nhanh chỉ số xét nghiệm máu thường gặp')).toBeNull();
  expect(screen.queryByText(/Giá trị đã nhận diện/)).toBeNull();
  expect(screen.getByText('Ngày xét nghiệm (YYYY-MM-DD)')).toBeTruthy();
  expect(screen.getByText('Đã đồng ý 0/2')).toBeTruthy();

  // Agree all via bottom button and save
  fireEvent.press(screen.getByTestId('agree-all-scanned-results-button'));
  expect(screen.getByText('Đã đồng ý 2/2')).toBeTruthy();
  fireEvent.press(screen.getByText('Xác nhận và lưu hồ sơ'));
  await waitFor(() => expect(api.uploadMyHealthRecordSource).toHaveBeenCalledWith('record-1', expect.any(Blob), 'image/jpeg'));
  expect(api.saveMyHealthRecord).toHaveBeenCalledWith(expect.objectContaining({
    title: 'PHIẾU KẾT QUẢ XÉT NGHIỆM MÁU',
    sourceDate: '2023-10-20',
  }), null, expect.any(String));

  // No redundant saved notice and no automatic AI analysis after scan save
  expect(screen.queryByText('Hồ sơ xét nghiệm máu gần nhất đã được lưu')).toBeNull();
  expect(api.analyzeMyHealthRecordNutrition).not.toHaveBeenCalled();
  expect(screen.getByText('Mở hồ sơ đã lưu')).toBeTruthy();
});
