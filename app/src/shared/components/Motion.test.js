import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { Platform, Text, Vibration } from 'react-native';
import MotionPressable from './MotionPressable';
import ScreenTransitionView from './ScreenTransitionView';
import ModalTransitionView from './ModalTransitionView';
import ProgressBar from './ProgressBar';
import { triggerHaptic } from '../../services/haptics';

describe('shared motion components and haptics', () => {
  const originalOS = Platform.OS;

  afterEach(() => {
    Platform.OS = originalOS;
    jest.restoreAllMocks();
  });

  test('MotionPressable fires onPress, preserves accessibility props, and triggers Android selection haptics', () => {
    Platform.OS = 'android';
    const vibrateSpy = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
    const onPress = jest.fn();

    const screen = render(
      <MotionPressable accessibilityRole="button" accessibilityLabel="Mở thực đơn" haptic="selection" onPress={onPress}>
        <Text>Thực đơn</Text>
      </MotionPressable>,
    );

    const button = screen.getByRole('button', { name: 'Mở thực đơn' });
    fireEvent(button, 'pressIn');
    fireEvent(button, 'pressOut');
    fireEvent.press(button);

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(vibrateSpy).toHaveBeenCalledWith(10);
  });

  test('triggerHaptic skips vibration on web and iOS to avoid heavy fixed-duration buzz', () => {
    const vibrateSpy = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
    vibrateSpy.mockClear();

    Platform.OS = 'web';
    expect(triggerHaptic('selection')).toBe(false);

    Platform.OS = 'ios';
    expect(triggerHaptic('light')).toBe(false);

    expect(vibrateSpy).not.toHaveBeenCalled();
  });

  test('ScreenTransitionView and ModalTransitionView render children cleanly across transition keys', () => {
    const screen = render(
      <ScreenTransitionView transitionKey="home" direction="none">
        <Text>Trang chủ</Text>
      </ScreenTransitionView>,
    );
    expect(screen.getByText('Trang chủ')).toBeTruthy();

    screen.rerender(
      <ScreenTransitionView transitionKey="diary" direction="forward">
        <Text>Nhật ký</Text>
      </ScreenTransitionView>,
    );
    expect(screen.getByText('Nhật ký')).toBeTruthy();

    const modal = render(
      <ModalTransitionView visible variant="sheet" testID="sheet-content">
        <Text>Chọn ngày</Text>
      </ModalTransitionView>,
    );
    expect(modal.getByTestId('sheet-content')).toBeTruthy();
    expect(modal.getByText('Chọn ngày')).toBeTruthy();
  });

  test('ProgressBar exposes clamped accessibility values and handles layout measurements', () => {
    const screen = render(<ProgressBar value={145} label="Năng lượng" />);
    const bar = screen.getByLabelText('Năng lượng');
    expect(bar.props.accessibilityRole).toBe('progressbar');
    expect(bar.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 100 });

    fireEvent(bar, 'layout', { nativeEvent: { layout: { width: 200 } } });
    screen.rerender(<ProgressBar value={50} label="Năng lượng" />);
    expect(screen.getByLabelText('Năng lượng').props.accessibilityValue.now).toBe(50);
  });
});
