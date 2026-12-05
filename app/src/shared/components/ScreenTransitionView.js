import { useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { motionCurves, motionDurations, motionOffsets, useReducedMotion } from '../../theme/motion';

export default function ScreenTransitionView({ transitionKey, direction = 'none', style, children }) {
  const reducedMotion = useReducedMotion();
  const opacity = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const previousKey = useRef(transitionKey);

  useEffect(() => {
    if (previousKey.current === transitionKey) return undefined;
    previousKey.current = transitionKey;

    if (direction === 'none') {
      opacity.setValue(1);
      translateX.setValue(0);
      return undefined;
    }

    const startX = reducedMotion
      ? 0
      : direction === 'back'
        ? motionOffsets.backX
        : direction === 'forward'
          ? motionOffsets.pushX
          : 0;
    const duration = reducedMotion
      ? motionDurations.reducedFade
      : direction === 'back'
        ? motionDurations.transitionBack
        : motionDurations.transition;

    opacity.setValue(reducedMotion ? 0.85 : 0.72);
    translateX.setValue(startX);

    const animation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration,
        easing: motionCurves.easeOut,
        useNativeDriver: true,
      }),
      Animated.timing(translateX, {
        toValue: 0,
        duration,
        easing: motionCurves.easeOut,
        useNativeDriver: true,
      }),
    ]);
    animation.start();

    return () => animation.stop();
  }, [direction, opacity, reducedMotion, transitionKey, translateX]);

  return (
    <Animated.View
      style={[
        styles.container,
        style,
        {
          opacity,
          transform: [{ translateX }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
