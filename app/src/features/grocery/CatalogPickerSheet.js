import { memo, useCallback } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import MotionPressable from '../../shared/components/MotionPressable';
import ModalTransitionView from '../../shared/components/ModalTransitionView';
import TextInput from '../../shared/components/ScalableTextInput';
import { colors, radius, spacing } from '../../theme/tokens';
import { motionOffsets } from '../../theme/motion';
import {
  formatGroceryUnit,
  getAllowedUnitOptions,
  getFoodMeasurement,
} from './grocery-model';

export const UnitChips = memo(function UnitChips({ options, selectedUnit, onSelect, disabled, testPrefix }) {
  return (
    <View style={styles.unitChipRow}>
      {options.map(unit => {
        const active = selectedUnit === unit.key;
        return (
          <MotionPressable
            key={unit.key}
            testID={testPrefix ? `${testPrefix}-${unit.key}` : undefined}
            accessibilityRole="button"
            accessibilityLabel={`Chọn đơn vị ${unit.label}`}
            accessibilityState={{ selected: active, disabled: Boolean(disabled) }}
            haptic="selection"
            disabled={disabled}
            onPress={() => onSelect(unit.key)}
            style={[styles.unitChip, active && styles.unitChipActive]}
          >
            <Text style={[styles.unitChipText, active && styles.unitChipTextActive]}>
              {unit.label}
            </Text>
          </MotionPressable>
        );
      })}
    </View>
  );
});

const CatalogFoodRow = memo(function CatalogFoodRow({ food, active, onSelect }) {
  const measurement = getFoodMeasurement(food);
  const priceRange = food.priceReference?.priceEstimateRangeVnd;
  const priceText = priceRange && Number.isFinite(priceRange.lowVnd) && Number.isFinite(priceRange.highVnd)
    ? `Ước tính tham khảo ${Math.round(priceRange.lowVnd).toLocaleString('vi-VN')}–${Math.round(priceRange.highVnd).toLocaleString('vi-VN')} ₫ / 100 ${food.priceReference.packageBaseUnit || 'g'} · không tính ngân sách`
    : Number.isFinite(food.priceReference?.effectivePriceVnd)
      ? `Quan sát WinMart chưa rõ ngày chụp: ${Math.round(food.priceReference.effectivePriceVnd).toLocaleString('vi-VN')} ₫`
      : '';
  return (
    <MotionPressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      haptic="selection"
      pressScale={motionOffsets.pressScaleRow}
      pressOpacity={0.82}
      style={[styles.searchResult, active && styles.searchResultActive]}
      onPress={() => onSelect(food)}
    >
      <View style={styles.catalogItemCopy}>
        <Text style={styles.foodName}>{food.name}</Text>
        <Text style={styles.foodMeta}>
          {measurement.categoryLabel} · {measurement.unitHint}
        </Text>
        {!!priceText && <Text style={styles.foodMeta}>{priceText}</Text>}
      </View>
      <View style={[styles.selectPill, active && styles.selectPillActive]}>
        <Text style={[styles.selectPillText, active && styles.selectPillTextActive]}>
          {active ? 'Đã chọn' : 'Chọn'}
        </Text>
      </View>
    </MotionPressable>
  );
});

export default function CatalogPickerSheet({
  visible,
  targetMode = 'shopping',
  catalogQuery,
  onChangeQuery,
  catalogCategory,
  onSelectCategory,
  catalogCategories,
  catalogItems,
  catalogCount,
  catalogTotalCount,
  catalogLoading,
  catalogLoadingMore,
  catalogError,
  catalogNotice = '',
  selectedFood,
  onSelectFood,
  amount,
  onChangeAmount,
  unit,
  onSelectUnit,
  submittingTarget,
  sheetError,
  onSubmitSearch,
  onRetryCatalog,
  onLoadMore,
  onAddToPantry,
  onAddToShopping,
  onClose,
}) {
  const selectedMeasurement = selectedFood ? getFoodMeasurement(selectedFood) : null;
  const selectedUnitOptions = selectedFood ? getAllowedUnitOptions(selectedFood) : [];
  const busy = Boolean(submittingTarget);
  const preferShopping = targetMode === 'shopping';

  const renderCatalogItem = useCallback(({ item }) => (
    <CatalogFoodRow
      food={item}
      active={selectedFood?.id === item.id}
      onSelect={onSelectFood}
    />
  ), [onSelectFood, selectedFood?.id]);

  const keyExtractor = useCallback(item => item.id, []);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Đóng bảng chọn thực phẩm"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <ModalTransitionView visible={visible} variant="sheet" style={styles.sheet}>
          <View style={styles.handle} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          <View style={styles.headerRow}>
            <View style={styles.headerTitleBox}>
              <Text accessibilityRole="header" style={styles.title}>Danh mục nguyên liệu</Text>
              {catalogTotalCount > 0 ? (
                <Text style={styles.countText}>{catalogCount}/{catalogTotalCount} nguyên liệu</Text>
              ) : null}
            </View>
            <MotionPressable
              accessibilityRole="button"
              accessibilityLabel="Đóng chọn món"
              haptic="selection"
              style={styles.closeButton}
              onPress={onClose}
            >
              <AppIcon name="x" size={18} color={colors.text} />
            </MotionPressable>
          </View>

          <Text style={styles.hint}>
            Chọn nguyên liệu để hệ thống áp dụng đơn vị đong đếm phù hợp.
          </Text>
          {!!catalogNotice && <Text style={styles.hint}>{catalogNotice}</Text>}

          <View style={styles.searchRow}>
            <View style={styles.searchInputWrap}>
              <TextInput
                accessibilityLabel="Tìm nguyên liệu"
                value={catalogQuery}
                onChangeText={onChangeQuery}
                placeholder="Tìm nguyên liệu (vd: Cà chua, gạo, sữa...)"
                placeholderTextColor={colors.muted}
                style={styles.searchInput}
                returnKeyType="search"
                maxLength={100}
                onSubmitEditing={onSubmitSearch}
              />
              {catalogQuery.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Xóa từ khóa tìm kiếm"
                  style={styles.clearQueryButton}
                  onPress={() => onChangeQuery('')}
                >
                  <AppIcon name="x" size={15} color={colors.muted} />
                </Pressable>
              ) : null}
            </View>
            <MotionPressable
              accessibilityRole="button"
              haptic="selection"
              style={styles.searchButton}
              disabled={catalogLoading}
              onPress={onSubmitSearch}
            >
              {catalogLoading
                ? <ActivityIndicator color={colors.surface} />
                : <Text style={styles.searchButtonText}>Tìm kiếm</Text>}
            </MotionPressable>
          </View>

          {catalogCategories.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={styles.categoryScroll}
              contentContainerStyle={styles.categoryChipScroll}
            >
              <MotionPressable
                accessibilityRole="button"
                accessibilityState={{ selected: catalogCategory === '' }}
                haptic="selection"
                style={[styles.categoryChip, catalogCategory === '' && styles.categoryChipActive]}
                onPress={() => onSelectCategory('')}
              >
                <Text style={[styles.categoryChipText, catalogCategory === '' && styles.categoryChipTextActive]}>
                  Tất cả
                </Text>
              </MotionPressable>
              {catalogCategories.map(category => {
                const active = catalogCategory === category.key;
                return (
                  <MotionPressable
                    key={category.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    haptic="selection"
                    style={[styles.categoryChip, active && styles.categoryChipActive]}
                    onPress={() => onSelectCategory(category.key)}
                  >
                    <Text style={[styles.categoryChipText, active && styles.categoryChipTextActive]}>
                      {category.label} ({category.count})
                    </Text>
                  </MotionPressable>
                );
              })}
            </ScrollView>
          ) : null}

          {selectedFood && selectedMeasurement ? (
            <View style={styles.selectedCard}>
              <View style={styles.selectedHeaderRow}>
                <View style={styles.selectedCopy}>
                  <Text style={styles.selectedLabel}>Đang chọn</Text>
                  <Text style={styles.selectedName}>{selectedFood.name}</Text>
                </View>
                <View style={styles.selectedCategoryPill}>
                  <Text style={styles.selectedCategoryText}>{selectedMeasurement.categoryLabel}</Text>
                </View>
              </View>
              <View style={styles.amountRow}>
                <TextInput
                  accessibilityLabel="Số lượng trong kho"
                  value={amount}
                  onChangeText={onChangeAmount}
                  keyboardType="decimal-pad"
                  placeholder="Số lượng"
                  placeholderTextColor={colors.muted}
                  style={styles.amountInput}
                  editable={!busy}
                />
                <View style={styles.unitTagBox}>
                  <Text style={styles.unitTagText}>{formatGroceryUnit(unit)}</Text>
                </View>
              </View>
              <UnitChips
                testPrefix="add-unit"
                options={selectedUnitOptions}
                selectedUnit={unit}
                disabled={busy}
                onSelect={onSelectUnit}
              />
              <Text style={styles.measurementHint}>{selectedMeasurement.unitHint}</Text>
              {sheetError ? (
                <Text accessibilityRole="alert" style={styles.error}>{sheetError}</Text>
              ) : null}
              <View style={styles.actionRow}>
                <MotionPressable
                  accessibilityRole="button"
                  haptic="light"
                  style={preferShopping ? styles.equalSecondaryButton : styles.equalPrimaryButton}
                  disabled={busy}
                  onPress={onAddToPantry}
                >
                  {submittingTarget === 'pantry'
                    ? <ActivityIndicator color={preferShopping ? colors.primaryDark : colors.surface} />
                    : <Text style={preferShopping ? styles.secondaryButtonText : styles.primaryButtonText}>Thêm vào kho</Text>}
                </MotionPressable>
                <MotionPressable
                  accessibilityRole="button"
                  haptic="light"
                  style={preferShopping ? styles.equalPrimaryButton : styles.equalSecondaryButton}
                  disabled={busy}
                  onPress={onAddToShopping}
                >
                  {submittingTarget === 'shopping'
                    ? <ActivityIndicator color={preferShopping ? colors.surface : colors.primaryDark} />
                    : <Text style={preferShopping ? styles.primaryButtonText : styles.secondaryButtonText}>Thêm vào giỏ</Text>}
                </MotionPressable>
              </View>
            </View>
          ) : sheetError ? (
            <Text accessibilityRole="alert" style={styles.error}>{sheetError}</Text>
          ) : null}

          {catalogError ? (
            <View style={styles.catalogErrorBox}>
              <Text accessibilityRole="alert" style={styles.error}>{catalogError}</Text>
              {onRetryCatalog ? (
                <MotionPressable
                  accessibilityRole="button"
                  haptic="selection"
                  style={styles.retryCatalogButton}
                  onPress={onRetryCatalog}
                >
                  <Text style={styles.secondaryButtonText}>Thử tải lại danh sách</Text>
                </MotionPressable>
              ) : null}
            </View>
          ) : null}

          {catalogLoading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.stateText}>Đang tải danh sách món ăn…</Text>
            </View>
          ) : (
            <FlatList
              data={catalogItems}
              keyExtractor={keyExtractor}
              renderItem={renderCatalogItem}
              extraData={selectedFood?.id}
              style={styles.catalogList}
              contentContainerStyle={styles.catalogListContent}
              keyboardShouldPersistTaps="handled"
              initialNumToRender={16}
              maxToRenderPerBatch={16}
              windowSize={6}
              ListEmptyComponent={!catalogError ? (
                <Text style={styles.emptyCatalogText}>
                  Không có món nào phù hợp trong danh sách dữ liệu. Chỉ hỗ trợ thêm món có trong danh sách đã cung cấp.
                </Text>
              ) : null}
              ListFooterComponent={catalogItems.length < catalogCount ? (
                <MotionPressable
                  accessibilityRole="button"
                  haptic="selection"
                  style={styles.loadMoreButton}
                  disabled={catalogLoadingMore}
                  onPress={onLoadMore}
                >
                  {catalogLoadingMore
                    ? <ActivityIndicator color={colors.primaryDark} />
                    : <Text style={styles.secondaryButtonText}>Tải thêm món ({catalogItems.length}/{catalogCount})</Text>}
                </MotionPressable>
              ) : null}
            />
          )}
        </ModalTransitionView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.backdrop,
  },
  sheet: {
    maxHeight: '90%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerTitleBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  title: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
  },
  countText: {
    color: colors.primaryDark,
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    backgroundColor: colors.softBlue,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
  },
  closeButton: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17,
    marginTop: spacing.xs,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  searchInputWrap: {
    flex: 1,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.sm,
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
  },
  searchInput: {
    flex: 1,
    minHeight: 44,
    color: colors.text,
    fontSize: 14,
  },
  clearQueryButton: {
    minWidth: 32,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchButton: {
    minHeight: 46,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchButtonText: {
    color: colors.surface,
    fontSize: 13,
    fontWeight: '800',
  },
  categoryScroll: {
    flexGrow: 0,
    marginTop: spacing.sm,
  },
  categoryChipScroll: {
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  categoryChip: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.softBlue,
    justifyContent: 'center',
    alignItems: 'center',
  },
  categoryChipActive: {
    backgroundColor: colors.primary,
  },
  categoryChipText: {
    color: colors.primaryDark,
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  categoryChipTextActive: {
    color: colors.surface,
  },
  selectedCard: {
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.selectionTint,
    borderWidth: 1,
    borderColor: colors.selectionBorder,
  },
  selectedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  selectedCopy: {
    flex: 1,
    minWidth: 0,
  },
  selectedLabel: {
    color: colors.primaryDark,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  selectedName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    marginTop: 2,
  },
  selectedCategoryPill: {
    minHeight: 28,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.softBlue,
    justifyContent: 'center',
    alignItems: 'center',
  },
  selectedCategoryText: {
    color: colors.primaryDark,
    fontSize: 11,
    fontWeight: '800',
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  amountInput: {
    flex: 1,
    minHeight: 46,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  unitTagBox: {
    minWidth: 68,
    minHeight: 46,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.softBlue,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unitTagText: {
    color: colors.primaryDark,
    fontSize: 14,
    fontWeight: '800',
  },
  unitChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  unitChip: {
    flexGrow: 1,
    minWidth: 56,
    minHeight: 38,
    borderRadius: radius.sm,
    backgroundColor: colors.softBlue,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  unitChipActive: {
    backgroundColor: colors.primary,
  },
  unitChipText: {
    color: colors.primaryDark,
    fontSize: 13,
    fontWeight: '800',
  },
  unitChipTextActive: {
    color: colors.surface,
  },
  measurementHint: {
    color: colors.primaryDark,
    fontSize: 12,
    fontWeight: '700',
    marginTop: spacing.xs,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  equalSecondaryButton: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.softBlue,
    borderRadius: radius.sm,
  },
  equalPrimaryButton: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.sm,
  },
  primaryButtonText: {
    color: colors.surface,
    fontWeight: '800',
    fontSize: 13,
    textAlign: 'center',
  },
  secondaryButtonText: {
    color: colors.primaryDark,
    fontWeight: '800',
    fontSize: 13,
    textAlign: 'center',
  },
  catalogErrorBox: {
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.dangerSoft,
    gap: spacing.sm,
  },
  retryCatalogButton: {
    minHeight: 40,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  loadingRow: {
    paddingVertical: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
  },
  stateText: {
    color: colors.muted,
    fontSize: 13,
  },
  catalogList: {
    marginTop: spacing.sm,
    maxHeight: 260,
  },
  catalogListContent: {
    gap: spacing.sm,
    paddingBottom: spacing.sm,
  },
  searchResult: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.canvas,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchResultActive: {
    borderColor: colors.primary,
    backgroundColor: colors.selectionTint,
  },
  catalogItemCopy: {
    flex: 1,
    minWidth: 0,
  },
  foodName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
  },
  foodMeta: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  selectPill: {
    minHeight: 32,
    minWidth: 68,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.softBlue,
    justifyContent: 'center',
    alignItems: 'center',
  },
  selectPillActive: {
    backgroundColor: colors.primary,
  },
  selectPillText: {
    color: colors.primaryDark,
    fontSize: 12,
    fontWeight: '800',
  },
  selectPillTextActive: {
    color: colors.surface,
  },
  emptyCatalogText: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    paddingVertical: spacing.md,
  },
  loadMoreButton: {
    minHeight: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.softBlue,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  error: {
    color: colors.danger,
    fontSize: 13,
    lineHeight: 18,
    marginTop: spacing.xs,
  },
});
