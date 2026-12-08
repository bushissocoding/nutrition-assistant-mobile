import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import BackButton, { BACK_BUTTON_SIZE } from './BackButton';
import ScreenHeader from './ScreenHeader';
import { colors } from '../../theme/tokens';

describe('BackButton and ScreenHeader', () => {
  test('BackButton renders a uniform 44x44 circular button with softBlue fill on light surfaces', () => {
    const onPress = jest.fn();
    const screen = render(<BackButton onPress={onPress} testID="back-btn" />);

    const button = screen.getByRole('button', { name: 'Quay lại' });
    const flattened = StyleSheet.flatten(button.props.style);
    expect(flattened.width).toBe(BACK_BUTTON_SIZE);
    expect(flattened.height).toBe(BACK_BUTTON_SIZE);
    expect(flattened.borderRadius).toBe(BACK_BUTTON_SIZE / 2);
    expect(flattened.backgroundColor).toBe(colors.softBlue);

    fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test('BackButton inverse tone uses translucent white fill on primary headers', () => {
    const screen = render(<BackButton onPress={jest.fn()} tone="inverse" accessibilityLabel="Quay lại trang trước" />);
    const button = screen.getByRole('button', { name: 'Quay lại trang trước' });
    const flattened = StyleSheet.flatten(button.props.style);
    expect(flattened.backgroundColor).toBe('rgba(255, 255, 255, 0.18)');
  });

  test('ScreenHeader renders centered title, optional BackButton, and optional right action', () => {
    const onBack = jest.fn();
    const screen = render(
      <ScreenHeader
        title="Nhật ký bữa ăn"
        onBack={onBack}
        backAccessibilityLabel="Quay lại trang chủ"
        right={<Text>Hành động</Text>}
      />,
    );

    const heading = screen.getByRole('header', { name: 'Nhật ký bữa ăn' });
    expect(StyleSheet.flatten(heading.props.style).color).toBe(colors.primary);
    expect(screen.getByText('Hành động')).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Quay lại trang chủ' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  test('ScreenHeader balances left and right slot widths so title stays centered on screen', () => {
    const screen = render(
      <ScreenHeader
        title="Thông báo"
        right={<Text>Đọc tất cả</Text>}
        sideWidth={112}
      />,
    );

    expect(StyleSheet.flatten(screen.getByTestId('screen-header-left-spacer').props.style).width).toBe(112);
    expect(screen.getByRole('header', { name: 'Thông báo' })).toBeTruthy();
  });
});
