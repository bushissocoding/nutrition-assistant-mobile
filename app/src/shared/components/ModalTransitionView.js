import { useEffect, useRef } from 'react';
import { Animated } from 'react-native';
import { motionCurves, motionDurations, motionOffsets, useReducedMotion } from '../../theme/motion';

export default function ModalTransitionView({
  visible,
  variant = 'popover',
  style,
  children,
  ...rest
}) {
  const reducedMotion = useReducedMotion();
  const opacity = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!visible) return undefined;

    const isSheet = variant === 'sheet';
    const startY = reducedMotion ? 0 : isSheet ? motionOffsets.sheetY : motionOffsets.modalY;
    const startScale = reducedMotion || isSheet ? 1 : 0.95;
    const duration = reducedMotion
      ? motionDurations.reducedFade
      : isSheet
        ? motionDurations.modal
        : motionDurations.micro;
    const easing = isSheet ? motionCurves.sheet : motionCurves.easeOut;

    opacity.setValue(0);
    translateY.setValue(startY);
    scale.setValue(startScale);

    const animation = Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration, easing, useNativeDriver: true }),
      Animated.timing(translateY, { toValue: 0, duration, easing, useNativeDriver: true }),
      Animated.timing(scale, { toValue: 1, duration, easing, useNativeDriver: true }),
    ]);
    animation.start();

    return () => animation.stop();
  }, [opacity, reducedMotion, scale, translateY, variant, visible]);

  return (
    <Animated.View
      style={[
        style,
        {
          opacity,
          transform: [{ translateY }, { scale }],
        },
      ]}
      {...rest}
    >
      {children}
    </Animated.View>
  );
}
