import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import BrandMark from './BrandMark';

test('draws three diagonal cutouts across the CLINICARE mark', () => {
  const screen = render(<BrandMark size={200} color="#245CFF" cutout="#FFFFFF" />);
  const ribbons = ['brand-ribbon-1', 'brand-ribbon-2', 'brand-ribbon-3']
    .map(testID => StyleSheet.flatten(screen.getByTestId(testID).props.style));

  expect(screen.getByLabelText('Biểu tượng CLINICARE')).toBeTruthy();
  expect(ribbons.map(({ left }) => left)).toEqual([26, 94, 162]);
  expect(ribbons.map(({ width }) => width)).toEqual([12, 12, 12]);
  expect(ribbons.map(({ transform }) => transform)).toEqual([
    [{ rotate: '-43deg' }],
    [{ rotate: '-43deg' }],
    [{ rotate: '-43deg' }],
  ]);
});
