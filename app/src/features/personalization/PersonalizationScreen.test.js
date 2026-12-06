import React, { useState } from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import PersonalizationScreen from './PersonalizationScreen';
import { api } from '../../services/api';
import * as ImagePicker from 'expo-image-picker';
import { recognizeLabImage } from '../../services/health-record-ocr';
import { clearHospitalDietCache } from '../profile/hospital-diet-display';

jest.mock('../../services/api', () => ({ api: { getMyPersonalization: jest.fn(), saveMyPersonalization: jest.fn(), extractMyHealthRecordImage: jest.fn(), saveMyHealthRecord: jest.fn(), uploadMyHealthRecordSource: jest.fn(), searchDatasetHospitalDiets: jest.fn() } }));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(), launchCameraAsync: jest.fn(), launchImageLibraryAsync: jest.fn(),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}));
jest.mock('../../services/health-record-ocr', () => ({ recognizeLabImage: jest.fn() }));

const profile = { username: 'patient', mode: 'patient', age: 30, heightCm: 170, weightKg: 70, gender: 'unspecified', activityLevel: 'moderate', conditionType: 'unspecified', hospitalDietCode: 'DD01-X', allergies: [], hardLimits: {} };

beforeEach(() => {
  jest.clearAllMocks();
  clearHospitalDietCache();
  api.getMyPersonalization.mockResolvedValue({ preferences: { dietaryVariety: 'balanced', foodPreferences: ['Vietnamese'], allergyReminder: true, trackConfirmedTargets: false, updatedAt: '2026-11-24T00:00:00.000Z' } });
  api.saveMyPersonalization.mockImplementation(async preferences => ({ preferences: { ...preferences, updatedAt: '2026-11-25T00:00:00.000Z' } }));
  ImagePicker.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///lab.jpg', fileName: 'panel.jpg', fileSize: 1024, mimeType: 'image/jpeg' }] });
  ImagePicker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true });
  ImagePicker.launchCameraAsync.mockResolvedValue({ canceled: true, assets: [] });
  recognizeLabImage.mockResolvedValue({ candidates: [{ id: 'ocr-1', name: 'Glucose', value: '5.4', unit: 'mmol/L', referenceRange: '3.9–5.5', confirmed: false }] });
  api.saveMyHealthRecord.mockResolvedValue({ record: { id: 'record-1' } });
  api.uploadMyHealthRecordSource.mockResolvedValue({ record: { id: 'record-1', source: { available: true } } });
  api.searchDatasetHospitalDiets.mockResolvedValue({ items: [] });
  global.fetch = jest.fn().mockResolvedValue({ async blob() { return new Blob(['jpeg'], { type: 'image/jpeg' }); } });
});

test('shows the selected disease name and localized condition fallback', async () => {
  const diseaseName = 'Viêm cầu thận cấp, thể urê máu cao';
  api.searchDatasetHospitalDiets.mockResolvedValueOnce({ items: [{ code: 'TN01-X', name: diseaseName, ageGroup: 'adult' }] });
  const screen = render(<PersonalizationScreen profile={{ ...profile, conditionType: 'other', hospitalDietCode: 'TN01-X' }} />);
  expect(await screen.findByText(diseaseName)).toBeTruthy();

  const fallbackScreen = render(<PersonalizationScreen profile={{ ...profile, conditionType: 'unspecified', hospitalDietCode: null }} />);
  expect(fallbackScreen.getByText('Chưa khai báo')).toBeTruthy();
});

test('loads and saves account personalization without sending server timestamps', async () => {
  const screen = render(<PersonalizationScreen profile={profile} onEditProfile={jest.fn()} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cân bằng' }).props.accessibilityState.selected).toBe(true));
  fireEvent.press(screen.getByRole('button', { name: 'Đa dạng' }));
  fireEvent.press(screen.getByRole('button', { name: 'Ăn chay' }));
  fireEvent.press(screen.getByRole('switch', { name: 'Nhắc kiểm tra thành phần gây dị ứng' }));
  fireEvent.changeText(screen.getByLabelText('Ngân sách tháng (đồng)'), '5200000');
  fireEvent.press(screen.getByRole('button', { name: 'Lưu lựa chọn' }));

  await waitFor(() => expect(api.saveMyPersonalization).toHaveBeenCalledWith({ dietaryVariety: 'varied', foodPreferences: ['Vietnamese', 'vegetarian'], allergyReminder: false, trackConfirmedTargets: false, monthlyBudgetVnd: 5200000 }));
  expect(screen.getByText('Lựa chọn cá nhân hóa đã được lưu vào tài khoản.')).toBeTruthy();
  expect(api.getMyPersonalization).toHaveBeenCalledTimes(1);
});

test('requires a valid monthly budget amount before saving a typed value', async () => {
  const screen = render(<PersonalizationScreen profile={profile} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cân bằng' }).props.accessibilityState.selected).toBe(true));
  fireEvent.changeText(screen.getByLabelText('Ngân sách tháng (đồng)'), '99999');
  expect(screen.getByRole('button', { name: 'Lưu lựa chọn' }).props.accessibilityState.disabled).toBe(true);
  expect(api.saveMyPersonalization).not.toHaveBeenCalled();
});

test('keeps edits visible and offers a retry after an account preference save failure', async () => {
  api.saveMyPersonalization.mockRejectedValueOnce(new Error('API tạm thời không sẵn sàng.'));
  const screen = render(<PersonalizationScreen profile={profile} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cân bằng' }).props.accessibilityState.selected).toBe(true));
  fireEvent.press(screen.getByRole('button', { name: 'Đơn giản' }));
  fireEvent.press(screen.getByRole('button', { name: 'Lưu lựa chọn' }));

  expect(await screen.findByText('API tạm thời không sẵn sàng.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Đơn giản' }).props.accessibilityState.selected).toBe(true);
  fireEvent.press(screen.getByRole('button', { name: 'Lưu lựa chọn' }));
  await waitFor(() => expect(api.saveMyPersonalization).toHaveBeenCalledTimes(2));
  expect(screen.getByText('Lựa chọn cá nhân hóa đã được lưu vào tài khoản.')).toBeTruthy();
});

function ConsentWrapper() {
  const [enabled, setEnabled] = useState(false);
  return <PersonalizationScreen profile={profile} healthRecordConsent={enabled} onEnableHealthRecordStorage={async () => setEnabled(true)} onOpenMedicalRecord={jest.fn()} onEditProfile={jest.fn()} />;
}

test('shows account health profile and opens the real scan consent flow', () => {
  const onEditProfile = jest.fn();
  const screen = render(<PersonalizationScreen profile={profile} onEditProfile={onEditProfile} />);
  expect(screen.getByText('170 cm')).toBeTruthy();
  expect(screen.getByText('70 kg')).toBeTruthy();
  expect(screen.getByText(/Mã chế độ ăn tham khảo do bạn chọn: DD01-X/)).toBeTruthy();
  fireEvent.press(screen.getByText('Chỉnh sửa hồ sơ sức khỏe'));
  expect(onEditProfile).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByText('Thêm kết quả xét nghiệm'));
  expect(screen.getByText(/Ảnh và hồ sơ sức khỏe là dữ liệu nhạy cảm/)).toBeTruthy();
  expect(screen.getByText('Đồng ý lưu hồ sơ xét nghiệm')).toBeTruthy();
  expect(screen.queryByLabelText('Chọn ảnh kết quả xét nghiệm')).toBeNull();
});

test('requires a user review and confirmation before saving device OCR values and image', async () => {
  const screen = render(<ConsentWrapper />);
  fireEvent.press(screen.getByText('Thêm kết quả xét nghiệm'));
  fireEvent.press(screen.getByText('Đồng ý lưu hồ sơ xét nghiệm'));
  await waitFor(() => expect(screen.getByLabelText('Chọn ảnh kết quả xét nghiệm')).toBeTruthy());
  fireEvent.press(screen.getByLabelText('Chọn ảnh kết quả xét nghiệm'));
  await waitFor(() => expect(screen.getByLabelText('Giá trị chỉ số 1')).toBeTruthy());
  expect(recognizeLabImage).toHaveBeenCalledWith('file:///lab.jpg');
  expect(api.saveMyHealthRecord).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Giá trị chỉ số 1').props.value).toBe('5.4');
  fireEvent.changeText(screen.getByLabelText('Giá trị chỉ số 1'), '5.6');
  fireEvent.press(screen.getByLabelText('Xác nhận chỉ số 1'));
  fireEvent.press(screen.getByText('Xác nhận và lưu hồ sơ'));
  await waitFor(() => expect(api.uploadMyHealthRecordSource).toHaveBeenCalledWith('record-1', expect.any(Blob), 'image/jpeg'));
  expect(api.saveMyHealthRecord).toHaveBeenCalledWith(expect.objectContaining({
    results: [{ name: 'Glucose', value: '5.6', unit: 'mmol/L', referenceRange: '3.9–5.5', confirmed: true }],
  }), null, expect.any(String));
  expect(screen.getByText('Hồ sơ đã được lưu vào tài khoản')).toBeTruthy();
});

test('keeps the selected image and allows OCR retry when on-device recognition is unavailable', async () => {
  recognizeLabImage.mockRejectedValueOnce(new Error('Thiết bị hiện không hỗ trợ OCR ngoại tuyến.'));
  const screen = render(<ConsentWrapper />);
  fireEvent.press(screen.getByText('Thêm kết quả xét nghiệm'));
  fireEvent.press(screen.getByText('Đồng ý lưu hồ sơ xét nghiệm'));
  await waitFor(() => expect(screen.getByLabelText('Chọn ảnh kết quả xét nghiệm')).toBeTruthy());
  fireEvent.press(screen.getByLabelText('Chọn ảnh kết quả xét nghiệm'));
  await waitFor(() => expect(screen.getByText('Thiết bị hiện không hỗ trợ OCR ngoại tuyến.')).toBeTruthy());
  expect(screen.getByLabelText('Ảnh xét nghiệm đang được rà soát trên thiết bị')).toBeTruthy();
  expect(screen.getByText('Thử nhận diện lại')).toBeTruthy();
  expect(api.saveMyHealthRecord).not.toHaveBeenCalled();
});

test('opens blood test scan directly from Hồ sơ sức khỏe and supports pasted lab text extraction plus blood test presets when OCR is unavailable', async () => {
  recognizeLabImage.mockRejectedValueOnce(new Error('Bản cài đặt chưa bật OCR ảnh.'));
  const screen = render(<ConsentWrapper />);
  fireEvent.press(screen.getByLabelText('Quét hồ sơ xét nghiệm máu'));
  fireEvent.press(screen.getByText('Đồng ý lưu hồ sơ xét nghiệm'));
  await waitFor(() => expect(screen.getByLabelText('Chọn ảnh kết quả xét nghiệm')).toBeTruthy());

  ImagePicker.launchImageLibraryAsync.mockResolvedValueOnce({
    canceled: false,
    assets: [{ uri: 'file:///IMG_20261206_010203.jpg', fileName: 'IMG_20261206_010203.jpg', fileSize: 2048, mimeType: 'image/jpg' }],
  });
  fireEvent.press(screen.getByLabelText('Chọn ảnh kết quả xét nghiệm'));
  await waitFor(() => expect(screen.getByLabelText('Nội dung văn bản phiếu xét nghiệm')).toBeTruthy());
  expect(screen.getByLabelText('Tên hồ sơ xét nghiệm').props.value).toBe('Hồ sơ xét nghiệm máu');

  fireEvent.changeText(
    screen.getByLabelText('Nội dung văn bản phiếu xét nghiệm'),
    'TỔNG PHÂN TÍCH TẾ BÀO MÁU\nNgày xét nghiệm: 05/12/2026\nWBC (Bạch cầu) 7.1 10^9/L 4.0 - 10.0',
  );
  fireEvent.press(screen.getByText('Tách chỉ số từ văn bản'));

  expect(screen.getByLabelText('Tên hồ sơ xét nghiệm').props.value).toBe('Tổng phân tích tế bào máu');
  expect(screen.getByLabelText('Ngày xét nghiệm').props.value).toBe('2026-12-05');
  expect(screen.getByLabelText('Tên chỉ số 1').props.value).toBe('WBC (Bạch cầu)');
  expect(screen.getByLabelText('Giá trị chỉ số 1').props.value).toBe('7.1');
  expect(screen.getByLabelText('Đơn vị chỉ số 1').props.value).toBe('10^9/L');

  fireEvent.press(screen.getByLabelText('Thêm chỉ số HbA1c'));
  expect(screen.getByLabelText('Tên chỉ số 2').props.value).toBe('HbA1c');
  fireEvent.changeText(screen.getByLabelText('Giá trị chỉ số 2'), '5.4');

  fireEvent.press(screen.getByLabelText('Xác nhận chỉ số 1'));
  fireEvent.press(screen.getByLabelText('Xác nhận chỉ số 2'));
  expect(screen.getByText('Đã đối chiếu 2/2')).toBeTruthy();

  fireEvent.press(screen.getByText('Xác nhận và lưu hồ sơ'));
  await waitFor(() => expect(api.uploadMyHealthRecordSource).toHaveBeenCalledWith('record-1', expect.any(Blob), 'image/jpeg'));
  expect(api.saveMyHealthRecord).toHaveBeenCalledWith(expect.objectContaining({
    title: 'Tổng phân tích tế bào máu',
    sourceDate: '2026-12-05',
    results: [
      { name: 'WBC (Bạch cầu)', value: '7.1', unit: '10^9/L', referenceRange: '4.0–10.0', confirmed: true },
      { name: 'HbA1c', value: '5.4', unit: '%', referenceRange: '4.0–5.6', confirmed: true },
    ],
  }), null, expect.any(String));
});

test('scans blood test sheet image via stateless server OCR when on-device OCR is unavailable or returns empty', async () => {
  const unavailableError = new Error('Bản cài đặt chưa bật OCR ngoại tuyến.');
  unavailableError.code = 'OCR_UNAVAILABLE';
  recognizeLabImage.mockRejectedValueOnce(unavailableError);
  api.extractMyHealthRecordImage.mockResolvedValueOnce({
    suggestedTitle: 'PHIẾU KẾT QUẢ XÉT NGHIỆM MÁU',
    suggestedDate: '2023-10-20',
    candidates: [
      { id: 'ocr-1', name: 'WBC', value: '6.8', unit: 'K/µL', referenceRange: '4.0–10.0', confirmed: false },
      { id: 'ocr-2', name: 'Glucose', value: '95', unit: 'mg/dL', referenceRange: '70–110', confirmed: false },
    ],
  });

  const screen = render(<ConsentWrapper />);
  fireEvent.press(screen.getByLabelText('Quét hồ sơ xét nghiệm máu'));
  fireEvent.press(screen.getByText('Đồng ý lưu hồ sơ xét nghiệm'));
  await waitFor(() => expect(screen.getByLabelText('Chọn ảnh kết quả xét nghiệm')).toBeTruthy());

  fireEvent.press(screen.getByLabelText('Chọn ảnh kết quả xét nghiệm'));
  await waitFor(() => expect(screen.getByLabelText('Tên chỉ số 1').props.value).toBe('WBC'));
  expect(api.extractMyHealthRecordImage).toHaveBeenCalledWith(expect.any(Blob), 'image/jpeg');
  expect(screen.getByLabelText('Tên hồ sơ xét nghiệm').props.value).toBe('PHIẾU KẾT QUẢ XÉT NGHIỆM MÁU');
  expect(screen.getByLabelText('Ngày xét nghiệm').props.value).toBe('2023-10-20');
  expect(screen.getByLabelText('Giá trị chỉ số 2').props.value).toBe('95');
  expect(screen.queryByLabelText('Nội dung văn bản phiếu xét nghiệm')).toBeNull();
  expect(api.saveMyHealthRecord).not.toHaveBeenCalled();

  fireEvent.press(screen.getByText('Đã đối chiếu tất cả dòng với ảnh gốc'));
  expect(screen.getByText('Đã đối chiếu 2/2')).toBeTruthy();

  fireEvent.press(screen.getByText('Xác nhận và lưu hồ sơ'));
  await waitFor(() => expect(api.uploadMyHealthRecordSource).toHaveBeenCalledWith('record-1', expect.any(Blob), 'image/jpeg'));
  expect(api.saveMyHealthRecord).toHaveBeenCalledWith(expect.objectContaining({
    title: 'PHIẾU KẾT QUẢ XÉT NGHIỆM MÁU',
    sourceDate: '2023-10-20',
    results: [
      { name: 'WBC', value: '6.8', unit: 'K/µL', referenceRange: '4.0–10.0', confirmed: true },
      { name: 'Glucose', value: '95', unit: 'mg/dL', referenceRange: '70–110', confirmed: true },
    ],
  }), null, expect.any(String));
});
