import { forwardRef, useCallback, useRef } from 'react';
import { Animated, Pressable } from 'react-native';
import { motionCurves, motionDurations, motionOffsets, useReducedMotion } from '../../theme/motion';
import { triggerHaptic } from '../../services/haptics';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const DEFAULT_RETENTION = Object.freeze({ top: 12, bottom: 12, left: 12, right: 12 });

const MotionPressable = forwardRef(function MotionPressable(
  {
    style,
    disabled = false,
    pressScale = motionOffsets.pressScaleButton,
    pressOpacity = 0.92,
    haptic = 'none',
    onPress,
    onPressIn,
    onPressOut,
    pressRetentionOffset = DEFAULT_RETENTION,
    children,
    ...rest
  },
  ref,
) {
  const reducedMotion = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;

  const animateTo = useCallback((toScale, toOpacity, duration) => {
    Animated.parallel([
      Animated.timing(scale, {
        toValue: reducedMotion ? 1 : toScale,
        duration,
        easing: motionCurves.easeOut,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: toOpacity,
        duration,
        easing: motionCurves.easeOut,
        useNativeDriver: true,
      }),
    ]).start();
  }, [opacity, reducedMotion, scale]);

  const handlePressIn = useCallback(event => {
    if (!disabled) animateTo(pressScale, pressOpacity, motionDurations.pressIn);
    onPressIn?.(event);
  }, [animateTo, disabled, onPressIn, pressOpacity, pressScale]);

  const handlePressOut = useCallback(event => {
    animateTo(1, 1, motionDurations.pressOut);
    onPressOut?.(event);
  }, [animateTo, onPressOut]);

  const handlePress = useCallback(event => {
    if (!disabled && haptic !== 'none') triggerHaptic(haptic);
    onPress?.(event);
  }, [disabled, haptic, onPress]);

  return (
    <AnimatedPressable
      ref={ref}
      disabled={disabled}
      pressRetentionOffset={pressRetentionOffset}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={handlePress}
      style={[
        style,
        {
          opacity,
          transform: [{ scale }],
        },
      ]}
      {...rest}
    >
      {children}
    </AnimatedPressable>
  );
});

export default MotionPressable;
