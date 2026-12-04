import React from 'react';
import { processColor } from 'react-native';
import { render } from '@testing-library/react-native';
import BrandMark from './BrandMark';

test('draws the supplied vector mark with a blue cross and white ribbons on light backgrounds', () => {
  const screen = render(<BrandMark size={200} color="#2260FF" cutout="#FFFFFF" />);

  expect(screen.getByLabelText('Biểu tượng CLINICARE')).toBeTruthy();
  expect(screen.getAllByTestId(/^brand-ribbon-/)).toHaveLength(3);
  expect(screen.getAllByTestId(/^brand-cross-/)).toHaveLength(4);
  expect(screen.getByTestId('brand-ribbon-1').props.fill.payload).toBe(processColor('#FFFFFF'));
  expect(screen.getByTestId('brand-cross-1').props.fill.payload).toBe(processColor('#2260FF'));
});

test('reverses the supplied vector mark to a white cross with blue ribbons on blue backgrounds', () => {
  const screen = render(<BrandMark size={150} color="#FFFFFF" cutout="#2260FF" />);

  expect(screen.getByTestId('brand-ribbon-1').props.fill.payload).toBe(processColor('#2260FF'));
  expect(screen.getByTestId('brand-cross-1').props.fill.payload).toBe(processColor('#FFFFFF'));
});
