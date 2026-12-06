import { StyleSheet } from 'react-native';
import AppIcon from './AppIcon';
import MotionPressable from './MotionPressable';
import { colors } from '../../theme/tokens';

export const BACK_BUTTON_SIZE = 44;

export default function BackButton({
  onPress,
  tone = 'default',
  accessibilityLabel = 'Quay lại',
  disabled = false,
  style,
  testID,
}) {
  const inverse = tone === 'inverse';
  return (
    <MotionPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      haptic="selection"
      pressScale={0.92}
      onPress={onPress}
      style={[styles.button, inverse ? styles.inverse : styles.standard, style]}
      testID={testID}
    >
      <AppIcon
        name="chevron-left"
        size={22}
        color={inverse ? '#FFFFFF' : colors.primary}
      />
    </MotionPressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: BACK_BUTTON_SIZE,
    height: BACK_BUTTON_SIZE,
    borderRadius: BACK_BUTTON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  standard: {
    backgroundColor: colors.softBlue,
  },
  inverse: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
});
