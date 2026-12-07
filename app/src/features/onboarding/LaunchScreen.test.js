import React from 'react';
import { act, render } from '@testing-library/react-native';
import LaunchScreen from './LaunchScreen';

afterEach(() => jest.useRealTimers());

test('shows the splash, loading and welcome quote before continuing', () => {
  jest.useFakeTimers();
  const onComplete = jest.fn();
  const screen = render(<LaunchScreen onComplete={onComplete} ready />);

  expect(screen.getByLabelText('Biểu tượng CLINICARE')).toBeTruthy();
  expect(screen.getByText('THIẾT KẾ BỞI NHÓM 05')).toBeTruthy();
  act(() => jest.advanceTimersByTime(899));
  expect(screen.queryByText('Đang tải…')).toBeNull();
  act(() => jest.advanceTimersByTime(1));
  expect(screen.getByText('Đang tải…')).toBeTruthy();
  act(() => jest.advanceTimersByTime(2199));
  expect(screen.getByText('Đang tải…')).toBeTruthy();
  expect(screen.queryByText(/Sức khỏe là sự hài hòa/)).toBeNull();
  act(() => jest.advanceTimersByTime(1));
  expect(screen.getByText(/Sức khỏe là sự hài hòa/)).toBeTruthy();
  act(() => jest.advanceTimersByTime(1499));
  expect(onComplete).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(1));
  expect(onComplete).toHaveBeenCalledTimes(1);
});
