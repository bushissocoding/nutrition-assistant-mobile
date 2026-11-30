import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { StyleSheet, Text as NativeText, TouchableOpacity } from 'react-native';
import ScalableText from './ScalableText';
import ScalableTextInput from './ScalableTextInput';
import { ELDERLY_MODE_KEY, TypographyProvider, useTypography } from './TypographyContext';
import * as SecureStore from '../../services/secure-storage';

jest.mock('../../services/secure-storage', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn() }));

function TypographyProbe() {
  const { elderlyMode, setElderlyMode } = useTypography();
  return <>
    <ScalableText testID="sample" style={{ fontSize: 16, lineHeight: 20 }}>Nội dung mẫu</ScalableText>
    <ScalableTextInput testID="sample-input" style={{ fontSize: 16, lineHeight: 20 }} />
    <TouchableOpacity accessibilityRole="switch" accessibilityLabel="Chế độ người cao tuổi" accessibilityState={{ checked: elderlyMode }} onPress={() => setElderlyMode(!elderlyMode)}>
      <NativeText>Chế độ người cao tuổi</NativeText>
    </TouchableOpacity>
  </>;
}

beforeEach(() => {
  jest.clearAllMocks();
  SecureStore.getItemAsync.mockResolvedValue(null);
  SecureStore.setItemAsync.mockResolvedValue(undefined);
});

test('restores elderly mode and scales existing text and line-height styles', async () => {
  SecureStore.getItemAsync.mockResolvedValue('true');
  const screen = render(<TypographyProvider><TypographyProbe /></TypographyProvider>);

  await waitFor(() => expect(screen.getByRole('switch', { name: 'Chế độ người cao tuổi' }).props.accessibilityState.checked).toBe(true));
  expect(StyleSheet.flatten(screen.getByTestId('sample').props.style)).toMatchObject({ fontSize: 20, lineHeight: 25 });
  expect(StyleSheet.flatten(screen.getByTestId('sample-input').props.style)).toMatchObject({ fontSize: 20, lineHeight: 25 });
});

test('saves a mode change before enlarging app text', async () => {
  const screen = render(<TypographyProvider><TypographyProbe /></TypographyProvider>);
  const elderlyMode = await screen.findByRole('switch', { name: 'Chế độ người cao tuổi' });

  expect(StyleSheet.flatten(screen.getByTestId('sample').props.style).fontSize).toBe(16);
  fireEvent.press(elderlyMode);

  await waitFor(() => expect(SecureStore.setItemAsync).toHaveBeenCalledWith(ELDERLY_MODE_KEY, 'true'));
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Chế độ người cao tuổi' }).props.accessibilityState.checked).toBe(true));
  expect(StyleSheet.flatten(screen.getByTestId('sample').props.style).fontSize).toBe(20);
  expect(StyleSheet.flatten(screen.getByTestId('sample-input').props.style).fontSize).toBe(20);
});
