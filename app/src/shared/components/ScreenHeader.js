import { useState } from 'react';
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
  sideWidth,
  centerAbsolute = false,
  tone = 'default',
  style,
  titleStyle,
  titlePointerEvents,
}) {
  const inverse = tone === 'inverse';
  const showLeft = Boolean(onBack);
  const showRight = Boolean(right);
  const [measuredRightWidth, setMeasuredRightWidth] = useState(0);

  const symmetricSideWidth = (showLeft || showRight)
    ? Math.max(
        BACK_BUTTON_SIZE,
        Number.isFinite(sideWidth) ? sideWidth : 0,
        showRight ? measuredRightWidth : 0,
      )
    : 0;

  const resolvedTitleStyle = inverse || titleStyle
    ? StyleSheet.flatten([styles.title, inverse && styles.titleInverse, titleStyle])
    : styles.title;

  if (centerAbsolute) {
    return (
      <View style={[styles.header, style]}>
        <View style={styles.leftSlot}>
          {showLeft ? (
            <BackButton
              onPress={onBack}
              tone={tone}
              accessibilityLabel={backAccessibilityLabel}
              testID={backTestID}
            />
          ) : null}
        </View>

        <View testID="screen-header-absolute-center" pointerEvents="none" style={styles.absoluteCenterLayer}>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={StyleSheet.flatten([styles.absoluteTitle, inverse && styles.titleInverse, titleStyle])}
          >
            {title}
          </Text>
        </View>

        <View style={styles.rightSlot}>
          {showRight ? right : null}
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.header, style]}>
      {showLeft ? (
        <View style={[styles.leftSlot, { minWidth: symmetricSideWidth }]}>
          <BackButton
            onPress={onBack}
            tone={tone}
            accessibilityLabel={backAccessibilityLabel}
            testID={backTestID}
          />
        </View>
      ) : showRight ? (
        <View testID="screen-header-left-spacer" style={[styles.sideSpacer, { width: symmetricSideWidth }]} />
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
        <View style={[styles.rightSlot, { minWidth: symmetricSideWidth }]}>
          <View
            onLayout={event => {
              const nextWidth = Math.ceil(event.nativeEvent.layout.width);
              if (nextWidth > 0 && nextWidth !== measuredRightWidth) {
                setMeasuredRightWidth(nextWidth);
              }
            }}
          >
            {right}
          </View>
        </View>
      ) : showLeft ? (
        <View testID="screen-header-right-spacer" style={[styles.sideSpacer, { width: symmetricSideWidth }]} />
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
  absoluteCenterLayer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  absoluteTitle: {
    color: colors.primary,
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
});
