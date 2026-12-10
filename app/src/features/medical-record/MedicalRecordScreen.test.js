import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import MedicalRecordScreen from './MedicalRecordScreen';
import { api } from '../../services/api';
import { Alert } from 'react-native';
import { clearHospitalDietCache } from '../profile/hospital-diet-display';

jest.mock('expo-print', () => ({ printToFileAsync: jest.fn() }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock('../../services/api', () => ({ api: { getMyHealthRecords: jest.fn(), getMyHealthRecordSource: jest.fn(), deleteMyHealthRecord: jest.fn(), searchDatasetHospitalDiets: jest.fn(), analyzeMyHealthRecordNutrition: jest.fn() } }));

beforeEach(() => {
  jest.clearAllMocks();
  clearHospitalDietCache();
  Print.printToFileAsync.mockResolvedValue({ uri: 'file:///cache/medical-record.pdf' });
  Sharing.isAvailableAsync.mockResolvedValue(true);
  Sharing.shareAsync.mockResolvedValue(undefined);
  api.getMyHealthRecords.mockResolvedValue({ items: [], total: 0 });
  api.getMyHealthRecordSource.mockResolvedValue({ source: { url: 'https://storage.example/signed', mimeType: 'image/jpeg' } });
  api.deleteMyHealthRecord.mockResolvedValue(null);
  api.searchDatasetHospitalDiets.mockResolvedValue({ items: [] });
});

test('keeps all accordion sections collapsed by default, toggles independently, and omits redundant notices', () => {
  const screen = render(
    <MedicalRecordScreen
      profile={{
        username: 'Nguyen An',
        age: 30,
        heightCm: 170,
        weightKg: 70,
        conditionType: 'diabetes',
        diagnosisNotes: 'Tiểu đường type 2 — Ổn định',
        allergies: ['Tôm'],
        hardLimits: {},
      }}
    />,
  );

  // Removed redundant notices & updated BMI title
  expect(screen.queryByText(/HỒ SƠ DO NGƯỜI DÙNG CUNG CẤP/)).toBeNull();
  expect(screen.queryByText('Thông tin sức khỏe bạn đã nhập')).toBeNull();
  expect(screen.queryByText('Chỉ số tham khảo, không phải kết luận sức khỏe.')).toBeNull();
  expect(screen.getByText('BMI')).toBeTruthy();

  // All 3 accordions start collapsed
  expect(screen.getByTestId('accordion-toggle-conditions').props.accessibilityState.expanded).toBe(false);
  expect(screen.getByTestId('accordion-toggle-allergies').props.accessibilityState.expanded).toBe(false);
  expect(screen.getByTestId('accordion-toggle-labs').props.accessibilityState.expanded).toBe(false);
  expect(screen.queryByText('Tiểu đường')).toBeNull();
  expect(screen.queryByText('Tôm')).toBeNull();
  expect(screen.queryByText('Quét / thêm kết quả xét nghiệm máu')).toBeNull();

  // Expanding conditions does not expand allergies or labs
  fireEvent.press(screen.getByTestId('accordion-toggle-conditions'));
  expect(screen.getByTestId('accordion-toggle-conditions').props.accessibilityState.expanded).toBe(true);
  expect(screen.getByTestId('accordion-toggle-allergies').props.accessibilityState.expanded).toBe(false);
  expect(screen.getByText('Tiểu đường')).toBeTruthy();
  expect(screen.queryByText('Thông tin do người dùng tự khai báo, không phải chẩn đoán.')).toBeNull();
  expect(screen.queryByText('Tôm')).toBeNull();

  // Expanding allergies independently
  fireEvent.press(screen.getByTestId('accordion-toggle-allergies'));
  expect(screen.getByText('Tôm')).toBeTruthy();

  // Collapsing and re-expanding preserves all data
  fireEvent.press(screen.getByTestId('accordion-toggle-conditions'));
  expect(screen.queryByText('Tiểu đường')).toBeNull();
  fireEvent.press(screen.getByTestId('accordion-toggle-conditions'));
  expect(screen.getByText('Tiểu đường')).toBeTruthy();
});

test('resolves the selected hospital diet disease for display and PDF, with a Vietnamese fallback', async () => {
  const diseaseName = 'Viêm cầu thận cấp, thể urê máu cao';
  api.searchDatasetHospitalDiets.mockResolvedValueOnce({ items: [{ code: 'TN1-X', name: 'A substring result', ageGroup: 'adult' }, { code: 'TN01-X', name: diseaseName, ageGroup: 'adult' }] });
  const screen = render(<MedicalRecordScreen profile={{ conditionType: 'other', hospitalDietCode: 'TN01-X', allergies: [], hardLimits: {} }} />);

  fireEvent.press(screen.getByTestId('accordion-toggle-conditions'));
  expect(await screen.findByText(diseaseName)).toBeTruthy();
  expect(screen.queryByText('Tình trạng khác')).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Xem trước nội dung PDF' }));
  expect(screen.getAllByText(diseaseName).length).toBeGreaterThanOrEqual(2);
  fireEvent.press(screen.getByRole('button', { name: 'Xuất PDF cục bộ' }));
  await waitFor(() => expect(Print.printToFileAsync).toHaveBeenCalledWith(expect.objectContaining({ html: expect.stringContaining(diseaseName) })));

  api.searchDatasetHospitalDiets.mockRejectedValueOnce(new Error('lookup failed'));
  const fallbackScreen = render(<MedicalRecordScreen profile={{ conditionType: 'other', hospitalDietCode: 'TN02-X', allergies: [], hardLimits: {} }} />);
  fireEvent.press(fallbackScreen.getByTestId('accordion-toggle-conditions'));
  expect(await fallbackScreen.findByText('Tình trạng khác')).toBeTruthy();
  await waitFor(() => expect(api.searchDatasetHospitalDiets).toHaveBeenCalledTimes(2));
});

test('exports the current demo record locally and opens the platform share sheet', async () => {
  const screen = render(<MedicalRecordScreen profile={{ mode: 'patient', age: 30, heightCm: 170, weightKg: 70, allergies: [], hardLimits: {}, hospitalDietCode: 'DD01-X' }} />);
  fireEvent.press(screen.getByTestId('accordion-toggle-conditions'));
  expect(screen.getByText(/Mã chế độ ăn: DD01-X/)).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Xuất PDF cục bộ' }));

  await waitFor(() => expect(screen.getByText('Đã tạo PDF cục bộ và mở bảng chia sẻ.')).toBeTruthy());
  expect(Print.printToFileAsync).toHaveBeenCalledWith(expect.objectContaining({ html: expect.stringContaining('DD01-X') }));
  expect(Print.printToFileAsync).toHaveBeenCalledWith(expect.objectContaining({ html: expect.stringContaining('70 kg') }));
  expect(Sharing.shareAsync).toHaveBeenCalledWith('file:///cache/medical-record.pdf', expect.objectContaining({ mimeType: 'application/pdf' }));
});

test('shows an actionable error when file sharing is unavailable and keeps retry available', async () => {
  Sharing.isAvailableAsync.mockResolvedValue(false);
  const screen = render(<MedicalRecordScreen profile={{ allergies: [], hardLimits: {} }} />);
  fireEvent.press(screen.getByRole('button', { name: 'Xuất PDF cục bộ' }));

  await waitFor(() => expect(screen.getByText('Chia sẻ tệp chưa khả dụng trên thiết bị này.')).toBeTruthy());
  expect(Print.printToFileAsync).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Xuất PDF cục bộ' })).toBeTruthy();
});

test('keeps record preview separate from creating or sharing a PDF', () => {
  const screen = render(<MedicalRecordScreen profile={{ age: 30, allergies: [], hardLimits: {} }} />);
  fireEvent.press(screen.getByRole('button', { name: 'Xem trước nội dung PDF' }));

  expect(screen.getByText('BẢN XEM TRƯỚC PDF')).toBeTruthy();
  expect(Print.printToFileAsync).not.toHaveBeenCalled();
  expect(Sharing.shareAsync).not.toHaveBeenCalled();
});

test('loads account-owned lab results without source preview button, supports AI nutrition analysis confirmation, and deletes the record', async () => {
  api.getMyHealthRecords.mockResolvedValue({ items: [{ id: 'record-1', title: 'Blood panel', sourceDate: '2026-11-24', source: { available: true }, results: [{ id: 'result-1', name: 'Glucose', value: '7.5', unit: 'mmol/L', referenceRange: '3.9–5.5' }] }] });
  api.analyzeMyHealthRecordNutrition
    .mockResolvedValueOnce({
      analysis: {
        summary: 'Glucose máu cao, gợi ý kiểm soát tinh bột.',
        changes: [{
          nutrient: 'carbohydrateG',
          label: 'Tinh bột (Glucid)',
          unit: 'g',
          before: { max: 120 },
          after: { max: 110 },
          reason: 'Glucose 7.5 mmol/L cao hơn khoảng tham chiếu.',
          relatedMarkers: ['Glucose'],
        }],
        currentHardLimits: { carbohydrateG: { max: 120 } },
        proposedHardLimits: { carbohydrateG: { max: 110 } },
        evidenceFingerprint: 'a'.repeat(64),
        hasNewEvidence: true,
        applied: false,
        disclaimer: 'Gợi ý tham khảo từ AI.',
      },
    })
    .mockResolvedValueOnce({
      analysis: {
        summary: 'Chưa có căn cứ mới nên giữ nguyên các ràng buộc dinh dưỡng hiện tại.',
        changes: [],
        currentHardLimits: { carbohydrateG: { max: 110 } },
        proposedHardLimits: { carbohydrateG: { max: 110 } },
        evidenceFingerprint: 'a'.repeat(64),
        hasNewEvidence: false,
        applied: false,
        disclaimer: 'Gợi ý tham khảo từ AI.',
      },
    });
  const onSaveProfile = jest.fn().mockImplementation(async next => next);
  const screen = render(<MedicalRecordScreen account={{ id: 'patient-1', email: 'patient@example.test' }} profile={{ age: 30, heightCm: 170, weightKg: 70, allergies: [], hardLimits: { carbohydrateG: { max: 120 } } }} onSaveProfile={onSaveProfile} />);
  fireEvent.press(screen.getByTestId('accordion-toggle-labs'));
  await waitFor(() => expect(screen.getByText('Blood panel')).toBeTruthy());
  expect(screen.getAllByText(/Glucose/).length).toBeGreaterThan(0);
  expect(screen.queryByText('Xem ảnh nguồn')).toBeNull();

  // Pass 1: AI proposes 120 -> 110 and user confirms
  fireEvent.press(screen.getByRole('button', { name: 'AI phân tích & điều chỉnh dinh dưỡng' }));
  await waitFor(() => expect(screen.getByText('Tinh bột (Glucid)')).toBeTruthy());
  expect(onSaveProfile).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole('button', { name: 'Xác nhận áp dụng thay đổi' }));
  await waitFor(() => expect(onSaveProfile).toHaveBeenCalledWith(expect.objectContaining({
    mode: 'patient',
    medicalLimitsConfirmed: true,
    hardLimits: { carbohydrateG: { max: 110 } },
  })));

  // Pass 2: Re-running AI passes lastConfirmedFingerprint and keeps 110g unchanged
  fireEvent.press(screen.getByRole('button', { name: 'AI phân tích & điều chỉnh dinh dưỡng' }));
  await waitFor(() => expect(api.analyzeMyHealthRecordNutrition).toHaveBeenLastCalledWith(expect.objectContaining({
    lastConfirmedFingerprint: 'a'.repeat(64),
  })));
  expect(screen.getByText(/giữ nguyên các ràng buộc dinh dưỡng hiện tại/)).toBeTruthy();

  let confirmationButtons;
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => { confirmationButtons = buttons; });
  fireEvent.press(screen.getByLabelText('Xóa hồ sơ Blood panel'));
  await act(async () => { await confirmationButtons.find(button => button.style === 'destructive').onPress(); });
  await waitFor(() => expect(api.deleteMyHealthRecord).toHaveBeenCalledWith('record-1'));
  expect(screen.queryByText('Blood panel')).toBeNull();
  alertSpy.mockRestore();
});

test('keeps the health record page usable when one legacy result contains malformed display fields', async () => {
  api.getMyHealthRecords.mockResolvedValue({ items: [{
    id: 'record-malformed', title: { legacy: true }, sourceDate: null, source: null,
    results: [{ id: 'result-malformed', name: { legacy: true }, value: { legacy: true }, unit: { legacy: true }, referenceRange: { legacy: true } }],
  }], total: 1 });
  const screen = render(<MedicalRecordScreen account={{ id: 'patient-1' }} profile={{ age: 30, allergies: [], hardLimits: {} }} />);

  fireEvent.press(screen.getByTestId('accordion-toggle-labs'));
  await waitFor(() => expect(screen.getByText('Chưa có dữ liệu')).toBeTruthy());
  expect(screen.getAllByText('Kết quả').length).toBeGreaterThan(0);
  expect(screen.queryByText('[object Object]')).toBeNull();
});

test('exports account result values into the local PDF preview with a non-clinical note', async () => {
  api.getMyHealthRecords.mockResolvedValue({ items: [{ id: 'record-2', title: 'Panel', sourceDate: '2026-11-24', results: [{ id: 'result-2', name: '<Glucose>', value: '5.4', unit: 'mmol/L', referenceRange: '' }] }] });
  const screen = render(<MedicalRecordScreen account={{ id: 'patient-1' }} profile={{ age: 30, allergies: [], hardLimits: {} }} />);
  fireEvent.press(screen.getByTestId('accordion-toggle-labs'));
  await waitFor(() => expect(screen.getByText('Panel')).toBeTruthy());
  fireEvent.press(screen.getByText('Xem trước nội dung PDF'));
  expect(screen.getAllByText('<Glucose>').length).toBeGreaterThan(0);
  expect(screen.getAllByText('5.4 mmol/L').length).toBeGreaterThan(0);
  expect(screen.getAllByText(/chưa được kiểm tra y tế/).length).toBeGreaterThan(0);
  expect(Print.printToFileAsync).not.toHaveBeenCalled();
});

test('loads all pages of account lab records before showing and exporting them', async () => {
  const firstPage = Array.from({ length: 100 }, (_, index) => ({
    id: `record-${index + 1}`,
    title: `Synthetic panel ${index + 1}`,
    sourceDate: '2026-11-01',
    results: [],
  }));
  const lastRecord = {
    id: 'record-101',
    title: 'Synthetic panel 101',
    sourceDate: '2026-11-02',
    results: [{ id: 'result-101', name: 'Result 101', value: '5.2', unit: 'mg/L', referenceRange: '' }],
  };
  api.getMyHealthRecords.mockImplementation(async ({ limit, offset }) => ({
    items: offset === 0 ? firstPage : [lastRecord],
    total: 101,
    limit,
    offset,
  }));

  const screen = render(<MedicalRecordScreen account={{ id: 'patient-1' }} profile={{ age: 30, allergies: [], hardLimits: {} }} />);

  await waitFor(() => expect(api.getMyHealthRecords).toHaveBeenCalledWith({ limit: 100, offset: 100 }));
  fireEvent.press(screen.getByTestId('accordion-toggle-labs'));
  expect(screen.getByText('Synthetic panel 101')).toBeTruthy();

  fireEvent.press(screen.getByRole('button', { name: 'Xem trước nội dung PDF' }));
  expect(screen.getAllByText('Result 101').length).toBeGreaterThan(0);
  expect(screen.getAllByText('5.2 mg/L').length).toBeGreaterThan(0);

  fireEvent.press(screen.getByRole('button', { name: 'Xuất PDF cục bộ' }));
  await waitFor(() => expect(screen.getByText('Đã tạo PDF cục bộ và mở bảng chia sẻ.')).toBeTruthy());
  expect(Print.printToFileAsync).toHaveBeenCalledWith(expect.objectContaining({
    html: expect.stringContaining('Result 101'),
  }));
  expect(Print.printToFileAsync).toHaveBeenCalledWith(expect.objectContaining({
    html: expect.stringContaining('5.2 mg/L'),
  }));
});

test('does not show or export a partial record list when a later page fails', async () => {
  api.getMyHealthRecords
    .mockResolvedValueOnce({ items: [{ id: 'partial-record', title: 'Partial synthetic panel', results: [] }], total: 101 })
    .mockRejectedValueOnce(new Error('Không thể tải trang hồ sơ tiếp theo.'));
  const screen = render(<MedicalRecordScreen account={{ id: 'patient-1' }} profile={{ age: 30, allergies: [], hardLimits: {} }} />);

  fireEvent.press(screen.getByTestId('accordion-toggle-labs'));
  await waitFor(() => expect(screen.getByText('Không thể tải trang hồ sơ tiếp theo.')).toBeTruthy());
  expect(screen.queryByText('Partial synthetic panel')).toBeNull();
  expect(screen.getByRole('button', { name: 'Xuất PDF cục bộ' }).props.accessibilityState.disabled).toBe(true);
  expect(screen.getByRole('button', { name: 'Xem trước nội dung PDF' }).props.accessibilityState.disabled).toBe(true);
  expect(Print.printToFileAsync).not.toHaveBeenCalled();
});

test('opens the blood test scanner directly from the lab section when provided', async () => {
  const onScanBloodTest = jest.fn();
  const screen = render(<MedicalRecordScreen profile={{ age: 30, allergies: [], hardLimits: {} }} onScanBloodTest={onScanBloodTest} />);
  fireEvent.press(screen.getByTestId('accordion-toggle-labs'));
  fireEvent.press(screen.getByRole('button', { name: 'Quét / thêm kết quả xét nghiệm máu' }));
  expect(onScanBloodTest).toHaveBeenCalledTimes(1);
});

test('renders weight-adjusted dynamic nutrients and fixed caps', async () => {
  api.searchDatasetHospitalDiets.mockResolvedValueOnce({
    items: [{
      code: 'BT02-X',
      name: 'Chế độ ăn thông thường (Năng lượng: 2200- 2400 (Kcal))',
      ageGroup: 'adult',
      guidelines: {
        energyKcal: { min: 2200, max: 2400, unit: 'kcal' },
        macros: {
          protein: { min: 66, max: 84, unit: 'g/day' },
          carbohydrate: { min: 350, max: 440, unit: 'g/day' },
          fat: { min: 40, max: 65, unit: 'g/day' },
        },
        sodiumMg: { min: null, max: 2400, unit: 'mg', comparator: '<=' },
        fiberG: { min: 15, max: 25, unit: 'g' },
        fluidMl: { min: 2000, max: 2500, unit: 'ml' },
        weightBasisNote: null,
      },
    }],
  });

  const screen = render(
    <MedicalRecordScreen
      profile={{
        mode: 'patient',
        gender: 'male',
        age: 30,
        heightCm: 170,
        weightKg: 65,
        activityLevel: 'moderate',
        conditionType: 'other',
        hospitalDietCode: 'BT02-X',
        allergies: [],
        hardLimits: { energyKcal: { min: 1500, max: 1700 } },
        medicalLimitsConfirmed: true,
      }}
    />,
  );

  fireEvent.press(screen.getByTestId('accordion-toggle-conditions'));
  expect(await screen.findByText('Chế độ ăn thông thường (Mức năng lượng cao)')).toBeTruthy();
  expect(screen.getByText('Chỉ số dinh dưỡng tham khảo (QĐ 2879/QĐ-BYT)')).toBeTruthy();
  expect(screen.getByText('Chỉ số động (điều chỉnh theo cân nặng)')).toBeTruthy();
  expect(screen.getByText('Năng lượng: 2720–2970 kcal')).toBeTruthy();
  expect(screen.getByText('Chỉ số cố định (giữ nguyên theo QĐ 2879)')).toBeTruthy();
  expect(screen.getByText('Natri: ≤ 2400 mg')).toBeTruthy();
  expect(screen.queryByText('Năng lượng: 1500–1700 kcal')).toBeNull();

  fireEvent.press(screen.getByRole('button', { name: 'Xem trước nội dung PDF' }));
  expect(screen.queryByText(/Chỉ tiêu đã nhập:/)).toBeNull();
  expect(screen.queryByText(/1500–1700 kcal/)).toBeNull();
});

test('updates dynamic nutrition values immediately when profile weight changes while keeping fixed caps unchanged', async () => {
  api.searchDatasetHospitalDiets.mockResolvedValueOnce({
    items: [{
      code: 'BT02-X',
      name: 'Chế độ ăn thông thường (Năng lượng: 2200- 2400 (Kcal))',
      ageGroup: 'adult',
      guidelines: {
        energyKcal: { min: 2200, max: 2400, unit: 'kcal' },
        macros: {
          protein: { min: 66, max: 84, unit: 'g/day' },
          carbohydrate: { min: 350, max: 440, unit: 'g/day' },
          fat: { min: 40, max: 65, unit: 'g/day' },
        },
        sodiumMg: { min: null, max: 2400, unit: 'mg', comparator: '<=' },
        fiberG: { min: 15, max: 25, unit: 'g' },
        weightBasisNote: null,
      },
    }],
  });

  const baseProfile = {
    mode: 'healthy',
    gender: 'male',
    age: 30,
    heightCm: 175,
    weightKg: 55,
    activityLevel: 'moderate',
    conditionType: 'other',
    hospitalDietCode: 'BT02-X',
    allergies: [],
    hardLimits: {},
  };

  const screen = render(<MedicalRecordScreen profile={baseProfile} />);
  fireEvent.press(screen.getByTestId('accordion-toggle-conditions'));
  expect(await screen.findByText('Năng lượng: 2310–2520 kcal')).toBeTruthy();
  expect(screen.getByText('Natri: ≤ 2400 mg')).toBeTruthy();

  screen.rerender(<MedicalRecordScreen profile={{ ...baseProfile, weightKg: 75 }} />);
  expect(screen.getByText('Năng lượng: 3140–3430 kcal')).toBeTruthy();
  expect(screen.getByText('Chất đạm (Protein): 94–120 g/ngày')).toBeTruthy();
  expect(screen.getByText('Natri: ≤ 2400 mg')).toBeTruthy();
  expect(screen.getByText('Chất xơ: 15–25 g')).toBeTruthy();
});

test('supports inline editing of anthropometrics with live BMI, searchable single-select disease list from onboarding, allergies, save, and cancel', async () => {
  api.searchDatasetHospitalDiets.mockResolvedValue({
    items: [
      { id: 'diet-1', code: 'DD01-X', name: 'Đái tháo đường', ageGroup: 'adult', conditionTypes: ['diabetes'] },
      { id: 'diet-2', code: 'TM01-X', name: 'Tăng huyết áp', ageGroup: 'adult', conditionTypes: ['hypertension'] },
    ],
    pagination: { hasMore: false },
  });
  const onNavigate = jest.fn();
  const onSaveProfile = jest.fn().mockImplementation(async next => next);
  const initialProfile = {
    username: 'Nguyen An',
    mode: 'healthy',
    gender: 'male',
    age: 30,
    heightCm: 170,
    weightKg: 70,
    activityLevel: 'moderate',
    conditionType: 'unspecified',
    hospitalDietCode: null,
    allergies: ['Tôm'],
    hardLimits: {},
  };

  const screen = render(<MedicalRecordScreen profile={initialProfile} onNavigate={onNavigate} onSaveProfile={onSaveProfile} />);

  // View-only mode shows Chưa có bệnh lý when none selected
  fireEvent.press(screen.getByTestId('accordion-toggle-conditions'));
  expect(screen.getByText('Chưa có bệnh lý')).toBeTruthy();
  expect(screen.queryByLabelText('Chiều cao (cm)')).toBeNull();
  expect(screen.getByTestId('medical-record-bmi-value').props.children[0]).toBe(24.2);

  // Enter inline edit mode without navigating and without custom "add disease" inputs
  fireEvent.press(screen.getByRole('button', { name: 'Sửa' }));
  expect(onNavigate).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Chiều cao (cm)')).toBeTruthy();
  expect(screen.queryByLabelText('Thêm tên bệnh lý mới')).toBeNull();
  expect(await screen.findByRole('radio', { name: 'Đái tháo đường' })).toBeTruthy();

  // Case-insensitive search filters the list and clearing restores it
  fireEvent.changeText(screen.getByLabelText('Tìm kiếm bệnh lý'), 'HUYẾT ÁP');
  expect(screen.queryByRole('radio', { name: 'Đái tháo đường' })).toBeNull();
  expect(screen.getByRole('radio', { name: 'Tăng huyết áp' })).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Xóa từ khóa tìm kiếm bệnh lý'));
  expect(screen.getByRole('radio', { name: 'Đái tháo đường' })).toBeTruthy();

  // Edit weight and verify live BMI update immediately (80 / 1.7^2 = 27.7)
  fireEvent.changeText(screen.getByLabelText('Cân nặng (kg)'), '80');
  expect(screen.getByTestId('medical-record-bmi-value').props.children[0]).toBe(27.7);

  // Cancel restores original data
  fireEvent.press(screen.getByRole('button', { name: 'Hủy' }));
  expect(screen.queryByLabelText('Cân nặng (kg)')).toBeNull();
  expect(screen.getByTestId('medical-record-bmi-value').props.children[0]).toBe(24.2);
  expect(onSaveProfile).not.toHaveBeenCalled();

  // Enter edit mode again, select one disease then replace with another, edit allergies, and Save
  fireEvent.press(screen.getByRole('button', { name: 'Sửa' }));
  fireEvent.changeText(screen.getByLabelText('Chiều cao (cm)'), '175');
  fireEvent.changeText(screen.getByLabelText('Cân nặng (kg)'), '75');
  fireEvent.changeText(screen.getByLabelText('Tuổi'), '32');

  fireEvent.press(await screen.findByRole('radio', { name: 'Đái tháo đường' }));
  expect(screen.getByRole('radio', { name: 'Đái tháo đường' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByTestId('disease-radio-dot-diet-1')).toBeTruthy();
  expect(screen.queryByTestId('disease-radio-dot-diet-2')).toBeNull();
  fireEvent.press(screen.getByRole('radio', { name: 'Tăng huyết áp' }));
  expect(screen.getByRole('radio', { name: 'Đái tháo đường' }).props.accessibilityState.selected).toBe(false);
  expect(screen.getByRole('radio', { name: 'Tăng huyết áp' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByTestId('disease-radio-dot-diet-2')).toBeTruthy();
  expect(screen.queryByTestId('disease-radio-dot-diet-1')).toBeNull();

  fireEvent.press(screen.getByTestId('accordion-toggle-allergies'));
  expect(screen.queryByLabelText('Thêm dị ứng mới')).toBeNull();
  fireEvent.press(screen.getByRole('checkbox', { name: 'Tôm' }));
  fireEvent.press(screen.getByRole('checkbox', { name: 'Hải sản' }));
  fireEvent.press(screen.getByRole('checkbox', { name: 'Giáp xác (tôm, cua)' }));

  fireEvent.press(screen.getByRole('button', { name: 'Lưu' }));
  await waitFor(() => expect(onSaveProfile).toHaveBeenCalledWith(expect.objectContaining({
    age: 32,
    heightCm: 175,
    weightKg: 75,
    conditionType: 'hypertension',
    hospitalDietCode: 'TM01-X',
    allergies: ['Hải sản', 'Giáp xác (tôm, cua)'],
  })));
  expect(screen.queryByLabelText('Chiều cao (cm)')).toBeNull();
  expect(screen.getByText('Tăng huyết áp')).toBeTruthy();
  expect(screen.getByText('Giáp xác (tôm, cua)')).toBeTruthy();
});

test('resets confirmed nutrition hardLimits back to default when the user changes disease', async () => {
  api.searchDatasetHospitalDiets.mockResolvedValue({
    items: [
      { id: 'diet-1', code: 'DD01-X', name: 'Đái tháo đường', ageGroup: 'adult', conditionTypes: ['diabetes'] },
      { id: 'diet-2', code: 'TM01-X', name: 'Tăng huyết áp', ageGroup: 'adult', conditionTypes: ['hypertension'] },
    ],
    pagination: { hasMore: false },
  });
  const onSaveProfile = jest.fn().mockImplementation(async next => next);
  const screen = render(
    <MedicalRecordScreen
      profile={{
        username: 'Nguyen An',
        mode: 'patient',
        gender: 'male',
        age: 35,
        heightCm: 170,
        weightKg: 70,
        activityLevel: 'moderate',
        conditionType: 'diabetes',
        hospitalDietCode: 'DD01-X',
        allergies: [],
        hardLimits: { carbohydrateG: { max: 110 }, fatG: { max: 18 } },
        medicalLimitsConfirmed: true,
      }}
      onSaveProfile={onSaveProfile}
    />,
  );

  fireEvent.press(screen.getByRole('button', { name: 'Sửa' }));
  fireEvent.press(screen.getByTestId('accordion-toggle-conditions'));
  fireEvent.press(await screen.findByRole('radio', { name: 'Tăng huyết áp' }));
  fireEvent.press(screen.getByRole('button', { name: 'Lưu' }));

  await waitFor(() => expect(onSaveProfile).toHaveBeenCalledWith(expect.objectContaining({
    mode: 'healthy',
    conditionType: 'hypertension',
    hospitalDietCode: 'TM01-X',
    hardLimits: {},
    medicalLimitsConfirmed: false,
  })));
  expect(screen.queryByText('Ràng buộc dinh dưỡng đang áp dụng')).toBeNull();
});

test('sends numeric QĐ 2879 reference ranges to AI analysis and displays Giới hạn mới when before is null', async () => {
  api.getMyHealthRecords.mockResolvedValueOnce({
    items: [{
      id: 'rec-1',
      title: 'Xét nghiệm máu',
      sourceDate: '2026-12-08',
      note: '',
      canAccess: true,
      results: [{ id: 'r1', name: 'Glucose', value: '140', unit: 'mg/dL', referenceRange: '70-110' }],
    }],
    total: 1,
  });
  api.searchDatasetHospitalDiets.mockResolvedValueOnce({
    items: [{
      code: 'BT02-X',
      name: 'Chế độ ăn thông thường (Năng lượng: 2200- 2400 (Kcal))',
      ageGroup: 'adult',
      guidelines: {
        energyKcal: { min: 2200, max: 2400, unit: 'kcal' },
        macros: {
          protein: { min: 66, max: 84, unit: 'g/day' },
          carbohydrate: { min: 350, max: 440, unit: 'g/day' },
          fat: { min: 40, max: 65, unit: 'g/day' },
        },
        sodiumMg: { min: null, max: 2000, unit: 'mg', comparator: '<' },
        weightBasisNote: null,
      },
    }],
  });
  api.analyzeMyHealthRecordNutrition = jest.fn().mockResolvedValueOnce({
    analysis: {
      summary: 'Đề xuất thu hẹp chất béo.',
      changes: [{
        nutrient: 'fatG',
        label: 'Chất béo (Lipid)',
        unit: 'g',
        before: null,
        after: { max: 65 },
        reason: 'Hỗ trợ kiểm soát mỡ máu.',
        relatedMarkers: ['Cholesterol'],
      }],
      disclaimer: 'Tham khảo.',
      evidenceFingerprint: 'a'.repeat(64),
    },
  });

  const onSaveProfile = jest.fn().mockImplementation(async next => next);
  const screen = render(
    <MedicalRecordScreen
      account={{ id: 'patient-1' }}
      profile={{
        mode: 'patient',
        gender: 'male',
        age: 30,
        heightCm: 170,
        weightKg: 65,
        activityLevel: 'moderate',
        conditionType: 'other',
        hospitalDietCode: 'BT02-X',
        allergies: [],
        hardLimits: { energyKcal: { min: 2720, max: 2800 } },
        medicalLimitsConfirmed: true,
      }}
      onSaveProfile={onSaveProfile}
    />,
  );

  fireEvent.press(screen.getByTestId('accordion-toggle-conditions'));
  await screen.findByText('Năng lượng: 2720–2970 kcal');
  fireEvent.press(screen.getByTestId('accordion-toggle-labs'));
  fireEvent.press(await screen.findByRole('button', { name: 'AI phân tích & điều chỉnh dinh dưỡng' }));

  await waitFor(() => expect(api.analyzeMyHealthRecordNutrition).toHaveBeenCalledWith(expect.objectContaining({
    dietBaseline: expect.objectContaining({
      ranges: expect.objectContaining({
        energyKcal: { min: 2720, max: 2970 },
        sodiumMg: { max: 2000 },
      }),
    }),
  })));
  expect(await screen.findByText('Giới hạn mới')).toBeTruthy();
  expect(screen.queryByText('Chưa đặt giới hạn')).toBeNull();

  // Confirming replaces old hardLimits (energyKcal) cleanly with only the new lab's confirmed limits (fatG)
  fireEvent.press(screen.getByRole('button', { name: 'Xác nhận áp dụng thay đổi' }));
  await waitFor(() => expect(onSaveProfile).toHaveBeenCalledWith(expect.objectContaining({
    hardLimits: { fatG: { max: 65 } },
  })));
});
