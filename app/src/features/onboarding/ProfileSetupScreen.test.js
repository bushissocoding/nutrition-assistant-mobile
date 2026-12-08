import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import ProfileSetupScreen from './ProfileSetupScreen';
import { api } from '../../services/api';
import { AVOIDED_INGREDIENTS } from '../../../../shared/domain/personalization.cjs';

jest.mock('../../services/api', () => ({ api: { searchDatasetHospitalDiets: jest.fn() } }));

const SAMPLE_DIETS = [
  { id: 'tn05-x', code: 'TN05-X', name: 'Suy thận cấp, giai đoạn trước lọc thận', diseaseGroupLabel: 'Bệnh thận', ageGroup: 'adult', conditionTypes: ['acute-kidney-disease'] },
  { id: 'dd01-x', code: 'DD01-X', name: 'Đái tháo đường không có biến chứng', diseaseGroupLabel: 'Đái tháo đường', ageGroup: 'adult', conditionTypes: ['diabetes'] },
  { id: 'tm05-x', code: 'TM05-X', name: 'Suy tim giai đoạn 4 (suy tim mất bù)', diseaseGroupLabel: 'Tim mạch', ageGroup: 'adult', conditionTypes: ['heart-failure-stage-4'] },
  { id: 'tm3-x', code: 'TM3-X', name: 'Suy tim giai đoạn 4 (suy tim mất bù)', diseaseGroupLabel: 'Tim mạch', ageGroup: 'pediatric', conditionTypes: [] },
];

beforeEach(() => {
  jest.clearAllMocks();
  api.searchDatasetHospitalDiets.mockResolvedValue({
    items: SAMPLE_DIETS,
    pagination: { limit: 100, offset: 0, total: SAMPLE_DIETS.length, hasMore: false },
  });
});

function openDiseaseStep(screen) {
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByText(/Tiếp tục/));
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

test('does not offer a back action during mandatory first-time profile setup', () => {
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'patient_1' }} onComplete={jest.fn()} />);

  expect(screen.queryByRole('button', { name: 'Quay lại' })).toBeNull();
});

test('loads paginated hospital diets, hides disease codes in list rows, and filters by name or code', async () => {
  api.searchDatasetHospitalDiets
    .mockResolvedValueOnce({
      items: SAMPLE_DIETS.slice(0, 2),
      pagination: { limit: 100, offset: 0, total: 4, hasMore: true },
    })
    .mockResolvedValueOnce({
      items: SAMPLE_DIETS.slice(2),
      pagination: { limit: 100, offset: 2, total: 4, hasMore: false },
    });

  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'patient_1', age: '30', heightCm: '170', weightKg: '65' }} onComplete={jest.fn()} />);
  openDiseaseStep(screen);

  expect(await screen.findByText('Suy thận cấp, giai đoạn trước lọc thận')).toBeTruthy();
  expect(screen.getByText('Đái tháo đường không có biến chứng')).toBeTruthy();
  expect(screen.getByText('Suy tim giai đoạn 4 (suy tim mất bù)')).toBeTruthy();
  expect(screen.getByText('Suy tim giai đoạn 4 (suy tim mất bù) (Trẻ em)')).toBeTruthy();

  // Codes must not be rendered visibly in the list rows
  expect(screen.queryByText(/TN05-X/)).toBeNull();
  expect(screen.queryByText(/DD01-X/)).toBeNull();
  expect(screen.queryByText(/TM05-X/)).toBeNull();

  await waitFor(() => {
    expect(api.searchDatasetHospitalDiets).toHaveBeenNthCalledWith(1, { limit: 100, offset: 0 }, { signal: expect.anything() });
    expect(api.searchDatasetHospitalDiets).toHaveBeenNthCalledWith(2, { limit: 100, offset: 2 }, { signal: expect.anything() });
  });

  const searchInput = screen.getByLabelText('Tìm kiếm bệnh');

  // Search by Vietnamese name without diacritics (including Đ/đ -> d)
  fireEvent.changeText(searchInput, 'dai thao duong');
  expect(screen.getByText('Đái tháo đường không có biến chứng')).toBeTruthy();
  expect(screen.queryByText('Suy thận cấp, giai đoạn trước lọc thận')).toBeNull();

  // Search by disease code while row still shows only the disease name
  fireEvent.changeText(searchInput, 'tn05-x');
  expect(screen.getByText('Suy thận cấp, giai đoạn trước lọc thận')).toBeTruthy();
  expect(screen.queryByText('Đái tháo đường không có biến chứng')).toBeNull();
  expect(screen.queryByText(/TN05-X/)).toBeNull();

  // Empty search state
  fireEvent.changeText(searchInput, 'khong-ton-tai-xyz');
  expect(screen.getByText('Không tìm thấy bệnh phù hợp với từ khóa đã nhập.')).toBeTruthy();

  // Clear button restores list
  fireEvent.press(screen.getByRole('button', { name: 'Xóa từ khóa tìm kiếm' }));
  expect(screen.getByText('Đái tháo đường không có biến chứng')).toBeTruthy();
});

test('moves through the 6-step assessment wizard without health status step and saves hospitalDietCode on healthy profile', async () => {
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

  const kidneyOption = await screen.findByRole('radio', { name: 'Suy thận cấp, giai đoạn trước lọc thận' });
  fireEvent.press(kidneyOption);
  fireEvent.press(screen.getByText(/Tiếp tục/));

  // Step 5 is now allergies directly; "Tình trạng sức khỏe" is removed
  expect(screen.queryByText('Tình trạng sức khỏe')).toBeNull();
  expect(screen.getByText('Bạn có dị ứng gì không?')).toBeTruthy();

  fireEvent.press(screen.getByRole('checkbox', { name: 'Tôm' }));
  fireEvent.press(screen.getByRole('button', { name: /Lưu hồ sơ/ }));

  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({
    mode: 'healthy',
    gender: 'male',
    age: '30',
    heightCm: '170',
    weightKg: '65',
    conditionType: 'acute-kidney-disease',
    hospitalDietCode: 'TN05-X',
    allergies: ['Tôm'],
  }));
});

test('reuses all available recipe ingredient choices in the allergy selector', async () => {
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'patient_1', weightKg: '65', heightCm: '170', age: '30' }} onComplete={jest.fn()} />);
  openDiseaseStep(screen);
  fireEvent.press(screen.getByText('Bỏ qua'));

  expect(await screen.findByText('Bạn có dị ứng gì không?')).toBeTruthy();
  for (const item of AVOIDED_INGREDIENTS) {
    expect(screen.getByRole('checkbox', { name: item.label })).toBeTruthy();
  }
  // Regression: labels containing commas (e.g. "Giáp xác (tôm, cua)") must stay intact, highlight as checked, and toggle off cleanly
  const crustacean = screen.getByRole('checkbox', { name: 'Giáp xác (tôm, cua)' });
  const mollusk = screen.getByRole('checkbox', { name: 'Nhuyễn thể (mực, sò, ốc)' });
  fireEvent.press(crustacean);
  fireEvent.press(mollusk);
  expect(screen.getByRole('checkbox', { name: 'Giáp xác (tôm, cua)' }).props.accessibilityState.checked).toBe(true);
  expect(screen.getByRole('checkbox', { name: 'Nhuyễn thể (mực, sò, ốc)' }).props.accessibilityState.checked).toBe(true);
  expect(screen.getByText('2/24')).toBeTruthy();
  fireEvent.press(screen.getByRole('checkbox', { name: 'Giáp xác (tôm, cua)' }));
  expect(screen.getByRole('checkbox', { name: 'Giáp xác (tôm, cua)' }).props.accessibilityState.checked).toBe(false);
  expect(screen.getByText('1/24')).toBeTruthy();

  expect(screen.queryByText(/không xác nhận dị ứng y tế/)).toBeNull();
  expect(screen.queryByText('Tôi không khai báo dị ứng')).toBeNull();
  expect(screen.queryByText(/Thu hồi quyền xử lý dữ liệu/)).toBeNull();
});

test('maps hospital diets without explicit conditionTypes to other while preserving hospitalDietCode', async () => {
  const onComplete = jest.fn();
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'patient_1', age: '10', heightCm: '140', weightKg: '35' }} onComplete={onComplete} />);

  openDiseaseStep(screen);
  fireEvent.press(await screen.findByRole('radio', { name: 'Suy tim giai đoạn 4 (suy tim mất bù) (Trẻ em)' }));
  fireEvent.press(screen.getByText(/Tiếp tục/));
  fireEvent.press(screen.getByRole('button', { name: /Lưu hồ sơ/ }));

  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({
    mode: 'healthy',
    conditionType: 'other',
    hospitalDietCode: 'TM3-X',
  }));
});

test('keeps onboarding usable when hospital diet list fails to load', async () => {
  api.searchDatasetHospitalDiets.mockRejectedValue(new Error('unavailable'));
  const onComplete = jest.fn();
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'patient_1', age: '30', heightCm: '170', weightKg: '65' }} onComplete={onComplete} />);

  openDiseaseStep(screen);
  expect(await screen.findByText(/Không tải được danh sách bệnh lúc này/)).toBeTruthy();
  expect(screen.queryByRole('radio', { name: 'Không khai báo bệnh lý' })).toBeNull();
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByRole('button', { name: /Lưu hồ sơ/ }));

  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({
    conditionType: 'unspecified',
    hospitalDietCode: null,
  }));
});

test('keeps measurement screen text inside Text components for native rendering', () => {
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'patient_1' }} onComplete={jest.fn()} />);

  fireEvent.press(screen.getByText('Bỏ qua'));

  expectNativeStringsInsideText(screen.toJSON());
});

test('pre-fills default 60kg, 160cm, 20yo and keeps the wizard on the measurement step when a required value is cleared to invalid', () => {
  const screen = render(<ProfileSetupScreen onComplete={jest.fn()} />);
  expect(screen.queryByRole('radio', { name: 'Không muốn trả lời' })).toBeNull();
  fireEvent.press(screen.getByText(/Tiếp tục/));
  expect(screen.getByLabelText('Cân nặng tính bằng kilogram').props.value).toBe('60');

  fireEvent.changeText(screen.getByLabelText('Cân nặng tính bằng kilogram'), '');
  fireEvent.press(screen.getByText(/Tiếp tục/));

  expect(screen.getByText('Nhập cân nặng từ 2 đến 500 kg.')).toBeTruthy();
  expect(screen.getByLabelText('Cân nặng tính bằng kilogram')).toBeTruthy();
});

test('saves a complete profile with a Vietnamese display name containing spaces', async () => {
  const onComplete = jest.fn();
  const screen = render(<ProfileSetupScreen initialProfile={{ username: 'Nguyễn Văn An', age: '30', heightCm: '170', weightKg: '65', activityLevel: 'moderate' }} onComplete={onComplete} />);

  openDiseaseStep(screen);
  await screen.findByText('Suy thận cấp, giai đoạn trước lọc thận');
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByRole('button', { name: 'Lưu hồ sơ' }));

  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({
    username: 'Nguyễn Văn An',
    age: '30',
    heightCm: '170',
    weightKg: '65',
    conditionType: 'unspecified',
    hospitalDietCode: null,
  }));
  expect(screen.queryByText(/Tên người dùng gồm/)).toBeNull();
});

test('skipping optional steps preserves existing allergy exclusions and safety flags', async () => {
  const onComplete = jest.fn();
  const initialProfile = { username: 'patient_1', mode: 'healthy', age: '30', heightCm: '170', weightKg: '65', activityLevel: 'moderate', allergies: ['tôm'], redFlags: ['chestPain'] };
  const screen = render(<ProfileSetupScreen initialProfile={initialProfile} onComplete={onComplete} />);

  openDiseaseStep(screen);
  await screen.findByText('Suy thận cấp, giai đoạn trước lọc thận');
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText('Bỏ qua'));

  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ allergies: ['tôm'], redFlags: ['chestPain'] }));
});

test('updates weight and height in decimal increments when swiping the rulers', async () => {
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
  await screen.findByText('Suy thận cấp, giai đoạn trước lọc thận');
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText('Bỏ qua'));

  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({
    weightKg: '60.7',
    heightCm: '165.5',
  }));
});

test('updates age smoothly when scrolling or tapping the vertical age wheel', async () => {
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
  await screen.findByText('Suy thận cấp, giai đoạn trước lọc thận');
  fireEvent.press(screen.getByText('Bỏ qua'));
  fireEvent.press(screen.getByText('Bỏ qua'));

  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ age: '24' }));
});

test('merges adult BT01-X and BT02-X into one normal diet option and classifies code via Mifflin-St Jeor TDEE', async () => {
  api.searchDatasetHospitalDiets.mockResolvedValue({
    items: [
      { id: 'bt02-x', code: 'BT02-X', name: 'Chế độ ăn thông thường (Năng lượng: 2200- 2400 (Kcal))', ageGroup: 'adult', conditionTypes: [] },
      { id: 'bt01-x', code: 'BT01-X', name: 'Chế độ ăn thông thường (Năng lượng: 1800- 1900 (Kcal))', ageGroup: 'adult', conditionTypes: [] },
      { id: 'bt-x', code: 'BT-X', name: 'Chế độ ăn thông thường', ageGroup: 'pediatric', conditionTypes: [] },
    ],
    pagination: { limit: 100, offset: 0, total: 3, hasMore: false },
  });

  const onCompleteHigh = jest.fn();
  const highScreen = render(
    <ProfileSetupScreen
      initialProfile={{ username: 'patient_high', gender: 'male', age: '30', heightCm: '170', weightKg: '65', activityLevel: 'moderate' }}
      onComplete={onCompleteHigh}
    />,
  );
  fireEvent.press(highScreen.getByText(/Tiếp tục/));
  fireEvent.press(highScreen.getByText(/Tiếp tục/));
  fireEvent.press(highScreen.getByText(/Tiếp tục/));
  fireEvent.press(highScreen.getByText(/Tiếp tục/));

  const mergedOption = await highScreen.findByRole('radio', { name: 'Chế độ ăn thông thường' });
  expect(highScreen.queryByText(/2200- 2400/)).toBeNull();
  expect(highScreen.queryByText(/1800- 1900/)).toBeNull();
  expect(highScreen.getByRole('radio', { name: 'Chế độ ăn thông thường (Trẻ em)' })).toBeTruthy();

  fireEvent.press(mergedOption);
  fireEvent.press(highScreen.getByText(/Tiếp tục/));
  fireEvent.press(highScreen.getByRole('button', { name: /Lưu hồ sơ/ }));
  expect(onCompleteHigh).toHaveBeenCalledWith(expect.objectContaining({ hospitalDietCode: 'BT02-X', conditionType: 'other' }));

  const onCompleteLow = jest.fn();
  const lowScreen = render(
    <ProfileSetupScreen
      initialProfile={{ username: 'patient_low', gender: 'female', age: '28', heightCm: '158', weightKg: '50', activityLevel: 'low' }}
      onComplete={onCompleteLow}
    />,
  );
  fireEvent.press(lowScreen.getByText(/Tiếp tục/));
  fireEvent.press(lowScreen.getByText(/Tiếp tục/));
  fireEvent.press(lowScreen.getByText(/Tiếp tục/));
  fireEvent.press(lowScreen.getByText(/Tiếp tục/));

  fireEvent.press(await lowScreen.findByRole('radio', { name: 'Chế độ ăn thông thường' }));
  fireEvent.press(lowScreen.getByText(/Tiếp tục/));
  fireEvent.press(lowScreen.getByRole('button', { name: /Lưu hồ sơ/ }));
  expect(onCompleteLow).toHaveBeenCalledWith(expect.objectContaining({ hospitalDietCode: 'BT01-X', conditionType: 'other' }));
});
