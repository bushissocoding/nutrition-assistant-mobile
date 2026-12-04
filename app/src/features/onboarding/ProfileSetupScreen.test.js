import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import ProfileSetupScreen from './ProfileSetupScreen';
import { api } from '../../services/api';

jest.mock('../../services/api', () => ({ api: { searchDatasetHospitalDiets: jest.fn() } }));

beforeEach(() => {
  jest.clearAllMocks();
  api.searchDatasetHospitalDiets.mockResolvedValue({ items: [] });
});

function openPatientDietStep(screen) {
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByRole('radio', { name: 'Tiểu đường' }));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByRole('radio', { name: 'Theo chỉ tiêu đã được bác sĩ xác nhận' }));
}

function expectNativeStringsInsideText(node, insideText = false) {
  if (Array.isArray(node)) {
    node.forEach(child => expectNativeStringsInsideText(child, insideText));
    return;
  }
  if (typeof node === 'string' || typeof node === 'number') {
    expect(insideText).toBe(true);
    return;
  }
  if (!node || typeof node !== 'object') return;
  const isText = insideText || String(node.type).includes('Text');
  (node.children || []).forEach(child => expectNativeStringsInsideText(child, isText));
}

test('uses the shared page inset without a duplicate wizard offset', () => {
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'patient_1' }} onComplete={jest.fn()} />);

  expect(StyleSheet.flatten(screen.getByTestId('profile-setup-top-bar').props.style).paddingTop).toBe(12);
});

test('shows a diabetes hospital reference and demo prefill without confirming medical limits', async () => {
  api.searchDatasetHospitalDiets.mockResolvedValue({ items: [{ id: 'dd01-x', code: 'DD01-X', name: 'Chế độ ăn đái tháo đường', diseaseGroupLabel: 'Đái tháo đường', review: { status: 'pending-source-verification' }, appHardLimitSuggestions: {}, demoPrefillExample: { disclaimer: 'Minh họa tổng hợp.', limits: { energyKcal: { min: 1800, max: 2200 }, proteinG: { min: 50 }, fatG: { max: 60 }, carbohydrateG: { max: 250 }, fiberG: { min: 20 }, sodiumMg: { max: 2000 }, unknownNutrient: { max: 9 } } } }] });
  const onComplete = jest.fn();
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'patient_1', age: '30', heightCm: '170', weightKg: '65' }} onComplete={onComplete} />);
  openPatientDietStep(screen);
  expect(await screen.findByText(/DD01-X/)).toBeTruthy();
  expect(screen.getByText(/Số liệu minh họa, chưa xác minh/)).toBeTruthy();
  expect(api.searchDatasetHospitalDiets).toHaveBeenCalledWith({ conditionType: 'diabetes', limit: 20 }, { signal: expect.anything() });
  fireEvent.press(screen.getByRole('button', { name: 'Điền gợi ý tham khảo' }));
  expect(screen.getByLabelText('Năng lượng min (kcal)').props.value).toBe('1800');
  expect(screen.getByLabelText('Năng lượng max (kcal)').props.value).toBe('2200');
  expect(screen.getByLabelText('Tinh bột (Glucid) max (g)').props.value).toBe('250');
  expect(screen.getByLabelText('Xác nhận đã đối chiếu các giới hạn với bác sĩ').props.accessibilityState.checked).toBe(false);
  expect(screen.getByTestId('hospital-diet-preview-dd01-x').props.children).toMatch(/E: 1800–2200 kcal · P: ≥50 g · L: ≤60 g · G: ≤250 g · Fiber: ≥20 g · Natri: ≤2000 mg/);
  expect(screen.getByText(/Mã tham khảo đã chọn: DD01-X/)).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: /Bỏ chọn mã tham khảo/ }));
  expect(screen.queryByText(/Mã tham khảo đã chọn: DD01-X/)).toBeNull();
});

test('clears stale nutrient inputs when switching prefill diet and clears code when changing condition', async () => {
  api.searchDatasetHospitalDiets.mockResolvedValue({
    items: [
      { id: 'dd01-x', code: 'DD01-X', name: 'Đái tháo đường 1', diseaseGroupLabel: 'Đái tháo đường', review: { status: 'source-verified-awaiting-clinical' }, appHardLimitSuggestions: {}, demoPrefillExample: { limits: { energyKcal: { min: 1500, max: 1700 }, fiberG: { min: 20, max: 25 } } } },
      { id: 'dd03-x', code: 'DD03-X', name: 'Đái tháo đường 3', diseaseGroupLabel: 'Đái tháo đường', review: { status: 'source-verified-awaiting-clinical' }, appHardLimitSuggestions: {}, demoPrefillExample: { limits: { energyKcal: { min: 1800, max: 1900 }, sodiumMg: { max: 2000, comparator: '<=' } } } },
    ],
  });
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'patient_1', age: '30', heightCm: '170', weightKg: '65' }} onComplete={jest.fn()} />);
  openPatientDietStep(screen);
  expect(await screen.findByText(/DD03-X/)).toBeTruthy();

  const buttons = screen.getAllByRole('button', { name: 'Điền gợi ý tham khảo' });
  fireEvent.press(buttons[0]);
  expect(screen.getByLabelText('Chất xơ min (g)').props.value).toBe('20');
  expect(screen.getByText(/Mã tham khảo đã chọn: DD01-X/)).toBeTruthy();

  fireEvent.press(buttons[1]);
  expect(screen.getByLabelText('Chất xơ min (g)').props.value).toBe('');
  expect(screen.getByLabelText('Chất xơ max (g)').props.value).toBe('');
  expect(screen.getByLabelText('Natri max (mg)').props.value).toBe('2000');
  expect(screen.getByText(/Mã tham khảo đã chọn: DD03-X/)).toBeTruthy();

  fireEvent.press(screen.getByRole('button', { name: 'Quay lại bước trước' }));
  fireEvent.press(screen.getByRole('radio', { name: 'Tăng huyết áp' }));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  expect(screen.queryByText(/Mã tham khảo đã chọn: DD03-X/)).toBeNull();
});

test('shows source-verified status as awaiting clinical review', async () => {
  api.searchDatasetHospitalDiets.mockResolvedValue({ items: [{ id: 'dd01-x', code: 'DD01-X', name: 'Chế độ ăn đái tháo đường', diseaseGroupLabel: 'Đái tháo đường', review: { status: 'source-verified-awaiting-clinical' }, appHardLimitSuggestions: {}, demoPrefillExample: { disclaimer: 'Minh họa tổng hợp.', limits: { energyKcal: { min: 1500, max: 1700, unit: 'kcal' } } } }] });
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'patient_1', age: '30', heightCm: '170', weightKg: '65' }} onComplete={jest.fn()} />);
  openPatientDietStep(screen);
  expect(await screen.findByText(/Nguồn PDF đã đối chiếu; chờ chuyên môn xác nhận/)).toBeTruthy();
  expect(screen.getByText(/Số liệu minh họa, chưa xác minh/)).toBeTruthy();
});

test('uses clinically reviewed hard-limit suggestions instead of the demo prefill', async () => {
  api.searchDatasetHospitalDiets.mockResolvedValue({ items: [{ id: 'dd01-x', code: 'DD01-X', name: 'Chế độ ăn đái tháo đường', diseaseGroupLabel: 'Đái tháo đường', review: { status: 'clinically-reviewed' }, appHardLimitSuggestions: { energyKcal: { min: 1600, max: 1800, unit: 'kcal' } }, demoPrefillExample: { disclaimer: 'Minh họa tổng hợp.', limits: { energyKcal: { min: 1500, max: 1700, unit: 'kcal' } } } }] });
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'patient_1', age: '30', heightCm: '170', weightKg: '65' }} onComplete={jest.fn()} />);
  openPatientDietStep(screen);
  expect(await screen.findByText(/DD01-X/)).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Điền gợi ý tham khảo' }));
  expect(screen.getByLabelText('Năng lượng min (kcal)').props.value).toBe('1600');
  expect(screen.getByLabelText('Năng lượng max (kcal)').props.value).toBe('1800');
});

test('keeps patient setup available when hospital diet references fail to load', async () => {
  api.searchDatasetHospitalDiets.mockRejectedValue(new Error('unavailable'));
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'patient_1', age: '30', heightCm: '170', weightKg: '65' }} onComplete={jest.fn()} />);
  openPatientDietStep(screen);
  expect(await screen.findByText(/Không tải được gợi ý tham khảo/)).toBeTruthy();
  expect(screen.getByLabelText('Năng lượng min (kcal)')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Tiếp tục/ })).toBeTruthy();
});

test('moves through the assessment wizard and saves only the completed demo profile', () => {
  const onComplete = jest.fn();
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'patient_1' }} onComplete={onComplete} />);

  fireEvent.press(screen.getByRole('radio', { name: 'Nam' }));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.changeText(screen.getByLabelText('Cân nặng tính bằng kilogram'), '65');
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.changeText(screen.getByLabelText('Chiều cao tính bằng centimet'), '170');
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.changeText(screen.getByLabelText('Tuổi'), '30');
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByRole('radio', { name: 'Suy thận cấp' }));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.changeText(screen.getByLabelText('Dị ứng hoặc thực phẩm cần tránh'), 'tôm');
  fireEvent.press(screen.getByRole('button', { name: /Lưu hồ sơ/ }));

  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({
    gender: 'male', age: '30', heightCm: '170', weightKg: '65', conditionType: 'acute-kidney-disease', allergies: ['tôm'],
  }));
});

test('keeps measurement screen text inside Text components for native rendering', () => {
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'patient_1' }} onComplete={jest.fn()} />);

  fireEvent.press(screen.getByText('Bỏ qua'));

  expectNativeStringsInsideText(screen.toJSON());
});

test('keeps the wizard on the measurement step when a required value is invalid', () => {
  const screen = render(<ProfileSetupScreen onComplete={jest.fn()} />);
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText(/Tiếp tục/));

  expect(screen.getByText('Nhập cân nặng từ 2 đến 500 kg.')).toBeTruthy();
  expect(screen.getByLabelText('Cân nặng tính bằng kilogram')).toBeTruthy();
});

test('saves a complete profile with a Vietnamese display name containing spaces', () => {
  const onComplete = jest.fn();
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'Nguyễn Văn An', age: '30', heightCm: '170', weightKg: '65', activityLevel: 'moderate' }} onComplete={onComplete} />);

  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText('Tôi không khai báo dị ứng'));
  fireEvent.press(screen.getByRole('button', { name: 'Lưu hồ sơ' }));

  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ username: 'Nguyễn Văn An', age: '30', heightCm: '170', weightKg: '65' }));
  expect(screen.queryByText(/Tên người dùng gồm/)).toBeNull();
});

test('skipping optional steps preserves existing allergy exclusions and safety flags', () => {
  const onComplete = jest.fn();
  const initialProfile = { username: 'patient_1', mode: 'healthy', age: '30', heightCm: '170', weightKg: '65', activityLevel: 'moderate', allergies: ['tôm'], redFlags: ['chestPain'] };
  const screen = render(<ProfileSetupScreen initialProfile={initialProfile} onComplete={onComplete} />);

  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText('Bỏ qua'));

  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ allergies: ['tôm'], redFlags: ['chestPain'] }));
});

test('updates weight and height in decimal increments when swiping the rulers', () => {
  const onComplete = jest.fn();
  const screen = render(
    <ProfileSetupScreen
      initialProfile={{ username: 'patient_1', age: '28', activityLevel: 'moderate' }}
      onComplete={onComplete}
    />,
  );
  const scrollEvent = x => ({
    nativeEvent: {
      contentOffset: { x, y: 0 },
      contentSize: { width: 60000, height: 74 },
      layoutMeasurement: { width: 320, height: 74 },
    },
  });

  fireEvent.press(screen.getByText('Bỏ qua'));

  const weightRuler = screen.getByTestId('weight-ruler');
  fireEvent(weightRuler, 'scrollBeginDrag');
  fireEvent.scroll(weightRuler, scrollEvent((61.3 - 2) / 0.1 * 12));
  fireEvent(weightRuler, 'scrollEndDrag', { nativeEvent: { contentOffset: { x: (61.3 - 2) / 0.1 * 12, y: 0 }, velocity: { x: 0 } } });
  expect(screen.getByLabelText('Cân nặng tính bằng kilogram').props.value).toBe('61.3');

  fireEvent(weightRuler, 'scrollBeginDrag');
  fireEvent.scroll(weightRuler, scrollEvent((59.7 - 2) / 0.1 * 12));
  fireEvent(weightRuler, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: (59.7 - 2) / 0.1 * 12, y: 0 } } });
  expect(screen.getByLabelText('Cân nặng tính bằng kilogram').props.value).toBe('59.7');

  fireEvent.press(screen.getByRole('button', { name: 'Tăng một đơn vị' }));
  expect(screen.getByLabelText('Cân nặng tính bằng kilogram').props.value).toBe('60.7');

  fireEvent.press(screen.getByText(/Tiếp tục/));

  const heightRuler = screen.getByTestId('height-ruler');
  fireEvent(heightRuler, 'scrollBeginDrag');
  fireEvent.scroll(heightRuler, scrollEvent((165.5 - 50) / 0.5 * 14));
  fireEvent(heightRuler, 'scrollEndDrag', { nativeEvent: { contentOffset: { x: (165.5 - 50) / 0.5 * 14, y: 0 }, velocity: { x: 0 } } });
  expect(screen.getByLabelText('Chiều cao tính bằng centimet').props.value).toBe('165.5');

  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText('Bỏ qua'));

  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({
    weightKg: '60.7',
    heightCm: '165.5',
  }));
});

test('updates age smoothly when scrolling or tapping the vertical age wheel', () => {
  const onComplete = jest.fn();
  const screen = render(
    <ProfileSetupScreen
      initialProfile={{ username: 'patient_1', weightKg: '60', heightCm: '165', age: '20', activityLevel: 'moderate' }}
      onComplete={onComplete}
    />,
  );

  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText(/Tiếp tục/));

  const ageWheel = screen.getByTestId('age-wheel');
  const yForAge = age => (age - 1) * 76;

  fireEvent(ageWheel, 'scrollBeginDrag');
  fireEvent.scroll(ageWheel, {
    nativeEvent: {
      contentOffset: { x: 0, y: yForAge(25) },
      contentSize: { width: 220, height: 120 * 76 },
      layoutMeasurement: { width: 220, height: 380 },
    },
  });
  fireEvent(ageWheel, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 0, y: yForAge(25) } } });
  expect(screen.getByLabelText('Tuổi').props.value).toBe('25');

  fireEvent.press(screen.getByRole('button', { name: 'Chọn tuổi 24' }));
  expect(screen.getByLabelText('Tuổi').props.value).toBe('24');

  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText('Bỏ qua'));

  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ age: '24' }));
});
