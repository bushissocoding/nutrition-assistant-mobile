import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import { colors } from '../../theme/tokens';
import { useReducedMotion } from '../../theme/motion';
import { triggerSelectionHaptic } from '../../services/haptics';

export const AGE_MIN = 1;
export const AGE_MAX = 120;
export const AGE_DEFAULT = 20;
export const AGE_ITEM_HEIGHT = 76;
const VISIBLE_ITEMS = 5;
const WHEEL_HEIGHT = AGE_ITEM_HEIGHT * VISIBLE_ITEMS;
const VERTICAL_PADDING = AGE_ITEM_HEIGHT * 2;
const HIGHLIGHT_HEIGHT = 108;

export function ageIndexFromValue(value, min = AGE_MIN, max = AGE_MAX, fallback = AGE_DEFAULT) {
  const text = String(value ?? '').trim();
  const parsed = text === '' ? fallback : Number(text);
  const candidate = Number.isFinite(parsed) ? Math.round(parsed) : fallback;
  const clamped = Math.min(max, Math.max(min, candidate));
  return clamped - min;
}

export function ageValueFromOffset(offsetY, min = AGE_MIN, max = AGE_MAX, itemHeight = AGE_ITEM_HEIGHT) {
  const count = max - min + 1;
  const rawIndex = Math.round((Number.isFinite(offsetY) ? offsetY : 0) / itemHeight);
  const index = Math.min(count - 1, Math.max(0, rawIndex));
  return { index, age: min + index, value: String(min + index) };
}

const AgeWheelItem = memo(function AgeWheelItem({ age, index, scrollY, reducedMotion, onPressIndex }) {
  const center = index * AGE_ITEM_HEIGHT;
  const inputRange = [
    center - AGE_ITEM_HEIGHT * 2,
    center - AGE_ITEM_HEIGHT,
    center,
    center + AGE_ITEM_HEIGHT,
    center + AGE_ITEM_HEIGHT * 2,
  ];

  const scale = scrollY.interpolate({
    inputRange,
    outputRange: [0.36, 0.56, 1, 0.56, 0.36],
    extrapolate: 'clamp',
  });

  const translateY = reducedMotion
    ? 0
    : scrollY.interpolate({
      inputRange,
      outputRange: [10, -8, 0, 8, -10],
      extrapolate: 'clamp',
    });

  const mutedOpacity = scrollY.interpolate({
    inputRange: [
      center - AGE_ITEM_HEIGHT * 2,
      center - AGE_ITEM_HEIGHT,
      center - AGE_ITEM_HEIGHT * 0.42,
      center,
      center + AGE_ITEM_HEIGHT * 0.42,
      center + AGE_ITEM_HEIGHT,
      center + AGE_ITEM_HEIGHT * 2,
    ],
    outputRange: [0.42, 0.92, 0.15, 0, 0.15, 0.92, 0.42],
    extrapolate: 'clamp',
  });

  const activeOpacity = scrollY.interpolate({
    inputRange: [
      center - AGE_ITEM_HEIGHT * 0.65,
      center - AGE_ITEM_HEIGHT * 0.25,
      center,
      center + AGE_ITEM_HEIGHT * 0.25,
      center + AGE_ITEM_HEIGHT * 0.65,
    ],
    outputRange: [0, 0.9, 1, 0.9, 0],
    extrapolate: 'clamp',
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Chọn tuổi ${age}`}
      onPress={() => onPressIndex(index)}
      style={styles.itemSlot}
    >
      <Animated.View style={[styles.itemTransform, { transform: [{ translateY }, { scale }] }]}>
        <Animated.Text allowFontScaling={false} style={[styles.ageNumberMuted, { opacity: mutedOpacity }]}>
          {age}
        </Animated.Text>
        <Animated.Text allowFontScaling={false} style={[styles.ageNumberActive, { opacity: activeOpacity }]}>
          {age}
        </Animated.Text>
      </Animated.View>
    </Pressable>
  );
});

export default function AgeWheelPicker({
  value,
  min = AGE_MIN,
  max = AGE_MAX,
  defaultValue = AGE_DEFAULT,
  testID = 'age-wheel',
  onChange,
}) {
  const reducedMotion = useReducedMotion();
  const listRef = useRef(null);
  const initialIndex = useRef(ageIndexFromValue(value, min, max, defaultValue)).current;
  const scrollY = useRef(new Animated.Value(initialIndex * AGE_ITEM_HEIGHT)).current;
  const isUserScrollingRef = useRef(false);
  const momentumStartedRef = useRef(false);
  const endDragTimerRef = useRef(null);
  const lastEmittedRef = useRef(String(min + initialIndex));

  const ages = useMemo(
    () => Array.from({ length: max - min + 1 }, (_, index) => min + index),
    [min, max],
  );

  const targetIndex = useMemo(
    () => ageIndexFromValue(value, min, max, defaultValue),
    [value, min, max, defaultValue],
  );

  const clearEndDragTimer = useCallback(() => {
    if (endDragTimerRef.current) {
      clearTimeout(endDragTimerRef.current);
      endDragTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearEndDragTimer(), [clearEndDragTimer]);

  const scrollToIndex = useCallback(
    (index, animated) => {
      const offset = index * AGE_ITEM_HEIGHT;
      const list = listRef.current;
      const scroller = typeof list?.scrollToOffset === 'function' ? list : list?.getNode?.();
      scroller?.scrollToOffset?.({ offset, animated: animated && !reducedMotion });
      if (!animated || reducedMotion) scrollY.setValue(offset);
    },
    [reducedMotion, scrollY],
  );

  useEffect(() => {
    const trimmed = String(value ?? '').trim();
    if (trimmed !== '' && trimmed === lastEmittedRef.current) return;
    lastEmittedRef.current = trimmed === '' ? String(min + targetIndex) : trimmed;
    if (isUserScrollingRef.current) return;
    scrollToIndex(targetIndex, true);
  }, [min, scrollToIndex, targetIndex, value]);

  const emitFromOffset = useCallback(
    (offsetY, withHaptic = true) => {
      const { value: nextValue } = ageValueFromOffset(offsetY, min, max, AGE_ITEM_HEIGHT);
      if (nextValue === lastEmittedRef.current) return;
      lastEmittedRef.current = nextValue;
      if (withHaptic) triggerSelectionHaptic();
      onChange?.(nextValue);
    },
    [max, min, onChange],
  );

  const handleScrollListener = useCallback(
    event => {
      if (!isUserScrollingRef.current) return;
      emitFromOffset(event?.nativeEvent?.contentOffset?.y ?? 0, true);
    },
    [emitFromOffset],
  );

  const onAnimatedScroll = useMemo(
    () =>
      Animated.event(
        [{ nativeEvent: { contentOffset: { y: scrollY } } }],
        { useNativeDriver: true, listener: handleScrollListener },
      ),
    [handleScrollListener, scrollY],
  );

  const handleScrollBeginDrag = useCallback(() => {
    clearEndDragTimer();
    isUserScrollingRef.current = true;
    momentumStartedRef.current = false;
  }, [clearEndDragTimer]);

  const handleMomentumScrollBegin = useCallback(() => {
    clearEndDragTimer();
    momentumStartedRef.current = true;
  }, [clearEndDragTimer]);

  const handleScrollEndDrag = useCallback(
    event => {
      const offsetY = event?.nativeEvent?.contentOffset?.y ?? 0;
      emitFromOffset(offsetY, false);
      const velocityY = Math.abs(event?.nativeEvent?.velocity?.y ?? 0);
      if (velocityY < 0.05) {
        isUserScrollingRef.current = false;
        return;
      }
      clearEndDragTimer();
      endDragTimerRef.current = setTimeout(() => {
        if (!momentumStartedRef.current) isUserScrollingRef.current = false;
      }, 180);
    },
    [clearEndDragTimer, emitFromOffset],
  );

  const handleMomentumScrollEnd = useCallback(
    event => {
      clearEndDragTimer();
      emitFromOffset(event?.nativeEvent?.contentOffset?.y ?? 0, false);
      isUserScrollingRef.current = false;
      momentumStartedRef.current = false;
    },
    [clearEndDragTimer, emitFromOffset],
  );

  const handlePressIndex = useCallback(
    index => {
      clearEndDragTimer();
      isUserScrollingRef.current = false;
      const nextValue = String(min + index);
      lastEmittedRef.current = nextValue;
      triggerSelectionHaptic();
      onChange?.(nextValue);
      scrollToIndex(index, true);
    },
    [clearEndDragTimer, min, onChange, scrollToIndex],
  );

  const getItemLayout = useCallback(
    (_, index) => ({ length: AGE_ITEM_HEIGHT, offset: AGE_ITEM_HEIGHT * index, index }),
    [],
  );

  const renderItem = useCallback(
    ({ item, index }) => (
      <AgeWheelItem
        age={item}
        index={index}
        scrollY={scrollY}
        reducedMotion={reducedMotion}
        onPressIndex={handlePressIndex}
      />
    ),
    [handlePressIndex, reducedMotion, scrollY],
  );

  return (
    <View style={styles.wrapper}>
      <View style={styles.wheelFrame}>
        <View pointerEvents="none" style={styles.centerHighlight} />
        <Animated.FlatList
          ref={listRef}
          testID={testID}
          accessibilityLabel="Con lăn chọn tuổi"
          data={ages}
          keyExtractor={item => String(item)}
          renderItem={renderItem}
          getItemLayout={getItemLayout}
          initialScrollIndex={initialIndex}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          snapToInterval={AGE_ITEM_HEIGHT}
          snapToAlignment="start"
          decelerationRate="fast"
          nestedScrollEnabled
          scrollEventThrottle={16}
          onScroll={onAnimatedScroll}
          onScrollBeginDrag={handleScrollBeginDrag}
          onScrollEndDrag={handleScrollEndDrag}
          onMomentumScrollBegin={handleMomentumScrollBegin}
          onMomentumScrollEnd={handleMomentumScrollEnd}
          windowSize={7}
          initialNumToRender={9}
          maxToRenderPerBatch={11}
          removeClippedSubviews={false}
        />
      </View>
      <Text style={styles.hint}>Kéo lên hoặc xuống để chọn tuổi</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  wheelFrame: {
    width: 220,
    height: WHEEL_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  centerHighlight: {
    position: 'absolute',
    top: (WHEEL_HEIGHT - HIGHLIGHT_HEIGHT) / 2,
    width: 168,
    height: HIGHLIGHT_HEIGHT,
    borderRadius: 27,
    borderWidth: 5,
    borderColor: '#C6DDFF',
    backgroundColor: colors.primary,
  },
  listContent: {
    paddingVertical: VERTICAL_PADDING,
  },
  itemSlot: {
    width: 220,
    height: AGE_ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemTransform: {
    width: 168,
    height: AGE_ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ageNumberMuted: {
    color: '#5F6F8D',
    fontSize: 68,
    lineHeight: AGE_ITEM_HEIGHT,
    fontWeight: '900',
    textAlign: 'center',
    includeFontPadding: false,
  },
  ageNumberActive: {
    position: 'absolute',
    color: 'white',
    fontSize: 68,
    lineHeight: AGE_ITEM_HEIGHT,
    fontWeight: '900',
    textAlign: 'center',
    includeFontPadding: false,
  },
  hint: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 4,
    textAlign: 'center',
  },
});
