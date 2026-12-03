import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import ProfileSetupScreen from './ProfileSetupScreen';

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
