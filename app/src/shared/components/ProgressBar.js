import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { colors } from '../../theme/tokens';
import { motionCurves, motionDurations, useReducedMotion } from '../../theme/motion';

export default function ProgressBar({ value = 0, color = colors.primary, label = 'Tiến độ' }) {
  const reducedMotion = useReducedMotion();
  const normalizedValue = Math.min(100, Math.max(0, Number(value) || 0));
  const [trackWidth, setTrackWidth] = useState(0);
  const translateX = useRef(new Animated.Value(0)).current;
  const hasAnimatedInitial = useRef(false);

  useEffect(() => {
    if (trackWidth <= 0) return undefined;
    const targetTranslateX = -trackWidth * (1 - normalizedValue / 100);
    if (reducedMotion || !hasAnimatedInitial.current) {
      hasAnimatedInitial.current = true;
      translateX.setValue(targetTranslateX);
      return undefined;
    }
    const animation = Animated.timing(translateX, {
      toValue: targetTranslateX,
      duration: motionDurations.chart,
      easing: motionCurves.easeOut,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [normalizedValue, reducedMotion, trackWidth, translateX]);

  const width = `${normalizedValue}%`;
  return <View
    accessibilityRole="progressbar"
    accessibilityLabel={label}
    accessibilityValue={{ min: 0, max: 100, now: Math.round(normalizedValue) }}
    style={styles.track}
    onLayout={event => {
      const measured = event.nativeEvent?.layout?.width || 0;
      if (measured > 0 && measured !== trackWidth) setTrackWidth(measured);
    }}
  >
    <Animated.View
      style={[
        styles.fill,
        { backgroundColor: color },
        trackWidth > 0
          ? { width: '100%', transform: [{ translateX }] }
          : { width },
      ]}
    />
  </View>;
}

const styles = StyleSheet.create({
  track: { height: 9, backgroundColor: '#D9D9D9', borderRadius: 8, overflow: 'hidden', marginTop: 8 },
  fill: { height: '100%', borderRadius: 8 },
});
