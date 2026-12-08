import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import { colors } from '../../theme/tokens';

const FALLBACK_CONTAINER_WIDTH = 320;

export function formatRulerValue(value, decimals = 1) {
  const factor = 10 ** decimals;
  const rounded = Math.round(Number(value) * factor) / factor;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

export function stepNumericValue(currentValue, fallback, delta, min, max, decimals = 1) {
  const parsed = Number(String(currentValue ?? '').trim());
  const base = String(currentValue ?? '').trim() !== '' && Number.isFinite(parsed) ? parsed : fallback;
  const clamped = Math.min(max, Math.max(min, base + delta));
  return formatRulerValue(clamped, decimals);
}

export function rulerIndexFromValue({ value, defaultValue, min, max, step }) {
  const count = Math.max(1, Math.round((max - min) / step) + 1);
  const text = String(value ?? '').trim();
  const parsed = text === '' ? defaultValue : Number(text);
  const candidate = Number.isFinite(parsed) ? parsed : defaultValue;
  const clamped = Math.min(max, Math.max(min, candidate));
  return Math.min(count - 1, Math.max(0, Math.round((clamped - min) / step)));
}

export function rulerValueFromOffset({ offsetX, min, max, step, tickWidth, decimals = 1 }) {
  const count = Math.max(1, Math.round((max - min) / step) + 1);
  const rawIndex = Math.round((Number.isFinite(offsetX) ? offsetX : 0) / tickWidth);
  const index = Math.min(count - 1, Math.max(0, rawIndex));
  return { index, value: formatRulerValue(min + index * step, decimals) };
}

const RulerTick = memo(function RulerTick({ index, min, step, majorEvery, mediumEvery, tickWidth, decimals }) {
  const isMajor = index % majorEvery === 0;
  const isMedium = !isMajor && mediumEvery > 0 && index % mediumEvery === 0;
  return (
    <View style={[styles.tickSlot, { width: tickWidth }]}>
      <View style={styles.tickTrack}>
        <View style={[styles.tick, isMedium && styles.tickMedium, isMajor && styles.tickMajor]} />
      </View>
      {isMajor ? <Text numberOfLines={1} style={styles.tickLabel}>{formatRulerValue(min + index * step, decimals)}</Text> : null}
    </View>
  );
});

export default function RulerPicker({
  value,
  defaultValue,
  min,
  max,
  step,
  decimals = 1,
  majorEvery = 10,
  mediumEvery = 5,
  tickWidth = 12,
  unit,
  label,
  testID = 'ruler-picker',
  onChange,
}) {
  const flatListRef = useRef(null);
  const isUserScrollingRef = useRef(false);
  const lastEmittedRef = useRef(null);
  const lastLayoutWidthRef = useRef(0);
  const [containerWidth, setContainerWidth] = useState(0);

  const count = useMemo(() => Math.max(1, Math.round((max - min) / step) + 1), [max, min, step]);
  const indices = useMemo(() => Array.from({ length: count }, (_, index) => index), [count]);
  const targetIndex = useMemo(
    () => rulerIndexFromValue({ value, defaultValue, min, max, step }),
    [value, defaultValue, min, max, step],
  );
  const effectiveWidth = containerWidth || FALLBACK_CONTAINER_WIDTH;
  const sidePadding = Math.max(0, (effectiveWidth - tickWidth) / 2);

  const getItemLayout = useCallback(
    (_, index) => ({ length: tickWidth, offset: tickWidth * index, index }),
    [tickWidth],
  );

  const syncToIndex = useCallback(
    (index, animated) => {
      flatListRef.current?.scrollToOffset?.({ offset: index * tickWidth, animated });
    },
    [tickWidth],
  );

  useEffect(() => {
    const trimmed = String(value ?? '').trim();
    if (trimmed !== '' && trimmed === lastEmittedRef.current) return;
    lastEmittedRef.current = null;
    if (containerWidth <= 0 || isUserScrollingRef.current) return;
    const isLayoutResize = lastLayoutWidthRef.current !== containerWidth;
    lastLayoutWidthRef.current = containerWidth;
    syncToIndex(targetIndex, !isLayoutResize);
  }, [containerWidth, syncToIndex, targetIndex, value]);

  const emitFromOffset = useCallback(
    offsetX => {
      const { value: nextValue } = rulerValueFromOffset({ offsetX, min, max, step, tickWidth, decimals });
      if (nextValue === lastEmittedRef.current) return;
      lastEmittedRef.current = nextValue;
      onChange?.(nextValue);
    },
    [decimals, max, min, onChange, step, tickWidth],
  );

  const handleLayout = useCallback(event => {
    const nextWidth = Math.round(event?.nativeEvent?.layout?.width || 0);
    if (nextWidth > 0) setContainerWidth(current => (current === nextWidth ? current : nextWidth));
  }, []);

  const handleScrollBeginDrag = useCallback(() => {
    isUserScrollingRef.current = true;
  }, []);

  const handleScroll = useCallback(
    event => {
      if (!isUserScrollingRef.current) return;
      emitFromOffset(event?.nativeEvent?.contentOffset?.x ?? 0);
    },
    [emitFromOffset],
  );

  const handleScrollEndDrag = useCallback(
    event => {
      emitFromOffset(event?.nativeEvent?.contentOffset?.x ?? 0);
      const velocityX = Math.abs(event?.nativeEvent?.velocity?.x ?? 0);
      if (velocityX < 0.05) isUserScrollingRef.current = false;
    },
    [emitFromOffset],
  );

  const handleMomentumScrollEnd = useCallback(
    event => {
      emitFromOffset(event?.nativeEvent?.contentOffset?.x ?? 0);
      isUserScrollingRef.current = false;
    },
    [emitFromOffset],
  );

  const renderItem = useCallback(
    ({ item }) => (
      <RulerTick
        index={item}
        min={min}
        step={step}
        majorEvery={majorEvery}
        mediumEvery={mediumEvery}
        tickWidth={tickWidth}
        decimals={decimals}
      />
    ),
    [decimals, majorEvery, mediumEvery, min, step, tickWidth],
  );

  return (
    <View style={styles.wrapper}>
      <View style={styles.container} onLayout={handleLayout}>
        <FlatList
          ref={flatListRef}
          testID={testID}
          accessibilityLabel={label}
          data={indices}
          keyExtractor={item => String(item)}
          horizontal
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          bounces={false}
          decelerationRate="fast"
          snapToInterval={tickWidth}
          snapToAlignment="start"
          scrollEventThrottle={16}
          initialNumToRender={35}
          maxToRenderPerBatch={25}
          windowSize={5}
          getItemLayout={getItemLayout}
          contentContainerStyle={[styles.content, { paddingHorizontal: sidePadding }]}
          renderItem={renderItem}
          onScrollBeginDrag={handleScrollBeginDrag}
          onScroll={handleScroll}
          onScrollEndDrag={handleScrollEndDrag}
          onMomentumScrollEnd={handleMomentumScrollEnd}
        />
        <View pointerEvents="none" style={styles.centerNeedle} />
      </View>
      <Text style={styles.hint}>Kéo thước sang phải để giảm, sang trái để tăng (mỗi vạch {step} {unit})</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { marginTop: 22 },
  container: { height: 74, justifyContent: 'flex-start', position: 'relative' },
  content: { alignItems: 'flex-start' },
  tickSlot: { alignItems: 'center', height: 74, overflow: 'visible' },
  tickTrack: { height: 54, justifyContent: 'center', alignItems: 'center' },
  tick: { width: 1.5, height: 21, backgroundColor: '#B9C3D3', borderRadius: 1 },
  tickMedium: { width: 1.5, height: 30, backgroundColor: '#8E9DB7' },
  tickMajor: { width: 2, height: 38, backgroundColor: '#5F6F8D' },
  tickLabel: { color: '#5F6F8D', fontSize: 10, fontWeight: '700', marginTop: 2, width: 44, textAlign: 'center' },
  centerNeedle: {
    position: 'absolute',
    left: '50%',
    top: 0,
    width: 3,
    height: 54,
    marginLeft: -1.5,
    borderRadius: 2,
    backgroundColor: colors.primary,
  },
  hint: { color: colors.muted, fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: 8 },
});
