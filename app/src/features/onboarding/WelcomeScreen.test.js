import React from 'react';
import { render } from '@testing-library/react-native';
import WelcomeScreen from './WelcomeScreen';

test('shows the CLINICARE mark above the welcome account actions', () => {
  const screen = render(<WelcomeScreen onLogin={jest.fn()} onRegister={jest.fn()} />);

  expect(screen.getByLabelText('Biểu tượng CLINICARE')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Đăng Nhập' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Đăng Ký' })).toBeTruthy();
});
