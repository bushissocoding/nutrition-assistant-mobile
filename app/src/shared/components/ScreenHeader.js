import { StyleSheet, View } from 'react-native';
import BackButton, { BACK_BUTTON_SIZE } from './BackButton';
import Text from './ScalableText';
import { colors, spacing } from '../../theme/tokens';

export default function ScreenHeader({
  title,
  onBack,
  backAccessibilityLabel = 'Quay lại',
  backTestID,
  right = null,
  tone = 'default',
  style,
  titleStyle,
  titlePointerEvents,
}) {
  const inverse = tone === 'inverse';
  const showLeft = Boolean(onBack);
  const showRight = Boolean(right);

  const resolvedTitleStyle = inverse || titleStyle
    ? StyleSheet.flatten([styles.title, inverse && styles.titleInverse, titleStyle])
    : styles.title;

  return (
    <View style={[styles.header, style]}>
      {showLeft ? (
        <View style={styles.leftSlot}>
          <BackButton
            onPress={onBack}
            tone={tone}
            accessibilityLabel={backAccessibilityLabel}
            testID={backTestID}
          />
        </View>
      ) : showRight ? (
        <View style={styles.sideSpacer} />
      ) : null}

      <Text
        accessibilityRole="header"
        numberOfLines={1}
        pointerEvents={titlePointerEvents}
        style={resolvedTitleStyle}
      >
        {title}
      </Text>

      {showRight ? (
        <View style={styles.rightSlot}>{right}</View>
      ) : showLeft ? (
        <View style={styles.sideSpacer} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  leftSlot: {
    minWidth: BACK_BUTTON_SIZE,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  rightSlot: {
    minWidth: BACK_BUTTON_SIZE,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  sideSpacer: {
    width: BACK_BUTTON_SIZE,
    height: BACK_BUTTON_SIZE,
  },
  title: {
    flex: 1,
    minWidth: 0,
    color: colors.primary,
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  titleInverse: {
    color: '#FFFFFF',
  },
});
