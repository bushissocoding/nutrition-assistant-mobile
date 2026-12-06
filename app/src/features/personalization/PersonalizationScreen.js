import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import ScreenHeader from '../../shared/components/ScreenHeader';
import TextInput from '../../shared/components/ScalableTextInput';
import { colors, radius } from '../../theme/tokens';
import { api } from '../../services/api';
import { getDailyMealBudgetVnd } from '../meal-planning/meal-plan-budget.cjs';
import {
  AVOIDED_INGREDIENTS,
  BUDGET_PRESETS_VND,
  SPECIAL_DIETS,
  isValidMonthlyBudget,
} from '../../../../shared/domain/personalization.cjs';

const DIET_IMAGES = {
  dairy_free: require('../../../../assets/personalization/diet-dairy-free.jpg'),
  gluten_free: require('../../../../assets/personalization/diet-gluten-free.jpg'),
  vegan: require('../../../../assets/personalization/diet-vegan.jpg'),
  vegetarian: require('../../../../assets/personalization/diet-vegetarian.jpg'),
};

const defaultPreferences = {
  dietaryVariety: 'balanced',
  foodPreferences: ['Vietnamese'],
  allergyReminder: true,
  trackConfirmedTargets: false,
  monthlyBudgetVnd: null,
  specialDiets: [],
  avoidedIngredients: [],
};

function copyPreferences(value) {
  return {
    dietaryVariety: value?.dietaryVariety || 'balanced',
    foodPreferences: Array.isArray(value?.foodPreferences) ? [...value.foodPreferences] : ['Vietnamese'],
    allergyReminder: typeof value?.allergyReminder === 'boolean' ? value.allergyReminder : true,
    trackConfirmedTargets: typeof value?.trackConfirmedTargets === 'boolean' ? value.trackConfirmedTargets : false,
    monthlyBudgetVnd: value?.monthlyBudgetVnd === null || value?.monthlyBudgetVnd === undefined || value?.monthlyBudgetVnd === ''
      ? null
      : Number(value.monthlyBudgetVnd),
    specialDiets: Array.isArray(value?.specialDiets) ? [...value.specialDiets] : [],
    avoidedIngredients: Array.isArray(value?.avoidedIngredients) ? [...value.avoidedIngredients] : [],
  };
}

function sameStringList(a, b) {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return false;
  }
  return true;
}

function hasPersonalizationChanges(current, saved) {
  return current.monthlyBudgetVnd !== saved.monthlyBudgetVnd
    || !sameStringList(current.specialDiets, saved.specialDiets)
    || !sameStringList(current.avoidedIngredients, saved.avoidedIngredients);
}

function formatVnd(amount) {
  return Number(amount).toLocaleString('vi-VN') + ' ₫';
}

function formatBudgetPreset(amount) {
  return `${Math.round(amount / 1000000)} triệu`;
}

export default function PersonalizationScreen({ onBack }) {
  const [preferences, setPreferences] = useState(defaultPreferences);
  const [savedPreferences, setSavedPreferences] = useState(defaultPreferences);
  const [preferencesLoading, setPreferencesLoading] = useState(true);
  const [preferencesSaving, setPreferencesSaving] = useState(false);
  const [preferencesError, setPreferencesError] = useState('');
  const [preferencesNotice, setPreferencesNotice] = useState('');

  const specialDietSet = useMemo(() => new Set(preferences.specialDiets), [preferences.specialDiets]);
  const avoidedIngredientSet = useMemo(() => new Set(preferences.avoidedIngredients), [preferences.avoidedIngredients]);

  const preferencesDirty = useMemo(
    () => hasPersonalizationChanges(preferences, savedPreferences),
    [preferences, savedPreferences],
  );

  const monthlyBudgetValue = preferences.monthlyBudgetVnd;
  const monthlyBudgetNumber = monthlyBudgetValue === null ? null : Number(monthlyBudgetValue);
  const monthlyBudgetValid = isValidMonthlyBudget(monthlyBudgetNumber);
  const dailyBudgetPreview = useMemo(
    () => (monthlyBudgetValid && monthlyBudgetNumber !== null ? getDailyMealBudgetVnd(monthlyBudgetNumber) : null),
    [monthlyBudgetValid, monthlyBudgetNumber],
  );
  const perMealBudgetPreview = dailyBudgetPreview !== null ? Math.floor(dailyBudgetPreview / 3) : null;

  const loadPreferences = useCallback(async () => {
    setPreferencesLoading(true);
    setPreferencesError('');
    setPreferencesNotice('');
    try {
      const result = await api.getMyPersonalization();
      const loaded = result?.preferences;
      if (!loaded || !Array.isArray(loaded.foodPreferences)) {
        throw new Error('API chưa trả về lựa chọn cá nhân hóa hợp lệ.');
      }
      const next = copyPreferences(loaded);
      setPreferences(next);
      setSavedPreferences(next);
    } catch (error) {
      setPreferencesError(error?.message || 'Không tải được lựa chọn cá nhân hóa.');
    } finally {
      setPreferencesLoading(false);
    }
  }, []);

  useEffect(() => { loadPreferences(); }, [loadPreferences]);

  const toggleSpecialDiet = useCallback(dietId => {
    setPreferencesNotice('');
    setPreferences(current => {
      const exists = current.specialDiets.includes(dietId);
      return {
        ...current,
        specialDiets: exists
          ? current.specialDiets.filter(item => item !== dietId)
          : [...current.specialDiets, dietId],
      };
    });
  }, []);

  const toggleAvoidedIngredient = useCallback(ingredientId => {
    setPreferencesNotice('');
    setPreferences(current => {
      const exists = current.avoidedIngredients.includes(ingredientId);
      return {
        ...current,
        avoidedIngredients: exists
          ? current.avoidedIngredients.filter(item => item !== ingredientId)
          : [...current.avoidedIngredients, ingredientId],
      };
    });
  }, []);

  const clearAvoidedIngredients = useCallback(() => {
    setPreferencesNotice('');
    setPreferences(current => (current.avoidedIngredients.length ? { ...current, avoidedIngredients: [] } : current));
  }, []);

  const setBudgetValue = useCallback(value => {
    setPreferencesNotice('');
    setPreferences(current => (current.monthlyBudgetVnd === value ? current : { ...current, monthlyBudgetVnd: value }));
  }, []);

  const handleBudgetInputChange = useCallback(text => {
    const digits = text.replace(/\D/g, '').slice(0, 9);
    setBudgetValue(digits ? Number(digits) : null);
  }, [setBudgetValue]);

  const savePreferences = useCallback(async () => {
    if (preferencesSaving || preferencesLoading || !preferencesDirty || !monthlyBudgetValid) return;
    setPreferencesSaving(true);
    setPreferencesError('');
    setPreferencesNotice('');
    try {
      const payload = copyPreferences(preferences);
      const result = await api.saveMyPersonalization(payload);
      const next = copyPreferences(result?.preferences || payload);
      setPreferences(next);
      setSavedPreferences(next);
      setPreferencesNotice('Lựa chọn cá nhân hóa đã được lưu vào tài khoản.');
    } catch (error) {
      setPreferencesError(error?.message || 'Không lưu được lựa chọn. Các thay đổi vẫn còn để bạn thử lại.');
    } finally {
      setPreferencesSaving(false);
    }
  }, [monthlyBudgetValid, preferences, preferencesDirty, preferencesLoading, preferencesSaving]);

  const controlsDisabled = preferencesLoading || preferencesSaving;
  const saveDisabled = !preferencesDirty || !monthlyBudgetValid || controlsDisabled;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <ScreenHeader
        title="Cá nhân hóa"
        onBack={onBack}
        style={styles.header}
      />

      <View style={styles.heroCard}>
        <View style={styles.heroTopRow}>
          <View style={styles.heroIconWrap}>
            <AppIcon name="sliders-horizontal" size={20} color={colors.primary} />
          </View>
          <View style={styles.flexOne}>
            <Text style={styles.heroTitle}>Cá nhân hóa thực đơn</Text>
            <Text style={styles.heroCopy}>
              Các lựa chọn dưới đây sẽ trực tiếp điều chỉnh thực đơn đề xuất của bạn. Dị ứng và giới hạn sức khỏe trong hồ sơ luôn được ưu tiên tuyệt đối.
            </Text>
          </View>
        </View>
        <View style={styles.summaryRow}>
          <SummaryPill label={`${preferences.specialDiets.length} chế độ ăn`} active={preferences.specialDiets.length > 0} />
          <SummaryPill label={`${preferences.avoidedIngredients.length} nguyên liệu tránh`} active={preferences.avoidedIngredients.length > 0} />
          <SummaryPill
            label={monthlyBudgetValid && monthlyBudgetNumber !== null ? formatVnd(monthlyBudgetNumber) + '/tháng' : 'Chưa đặt ngân sách'}
            active={monthlyBudgetValid && monthlyBudgetNumber !== null}
          />
        </View>
      </View>

      {preferencesLoading && (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.copy}>Đang tải lựa chọn tài khoản…</Text>
        </View>
      )}

      {!!preferencesError && (
        <View accessibilityRole="alert" style={styles.notice}>
          <Text style={styles.copy}>{preferencesError}</Text>
          <TouchableOpacity accessibilityRole="button" disabled={controlsDisabled} onPress={loadPreferences}>
            <Text style={styles.link}>Tải lại lựa chọn</Text>
          </TouchableOpacity>
        </View>
      )}

      <View pointerEvents={controlsDisabled ? 'none' : 'auto'} style={controlsDisabled ? styles.disabled : null}>
        {/* Mục 1: Chế độ ăn đặc biệt */}
        <View style={styles.sectionHeaderRow}>
          <Text accessibilityRole="header" style={styles.mainSectionTitle}>Chế độ ăn đặc biệt</Text>
          {preferences.specialDiets.length > 0 && (
            <View style={styles.countBadge}>
              <Text style={styles.countBadgeText}>Đã chọn {preferences.specialDiets.length}</Text>
            </View>
          )}
        </View>
        <Text style={styles.sectionSubcopy}>Chọn một hoặc nhiều chế độ ăn bạn muốn ưu tiên khi ứng dụng gợi ý thực đơn.</Text>
        <View style={styles.dietList}>
          {SPECIAL_DIETS.map(diet => (
            <SpecialDietCard
              key={diet.id}
              diet={diet}
              image={DIET_IMAGES[diet.id]}
              selected={specialDietSet.has(diet.id)}
              onToggle={toggleSpecialDiet}
            />
          ))}
        </View>

        {/* Mục 2: Nguyên liệu cần tránh */}
        <View style={styles.sectionHeaderRow}>
          <Text accessibilityRole="header" style={styles.mainSectionTitle}>Nguyên liệu cần tránh</Text>
          {preferences.avoidedIngredients.length > 0 && (
            <Pressable accessibilityRole="button" onPress={clearAvoidedIngredients} style={styles.clearButton}>
              <Text style={styles.clearButtonText}>Xóa tất cả ({preferences.avoidedIngredients.length})</Text>
            </Pressable>
          )}
        </View>
        <Text style={styles.sectionSubcopy}>
          Chọn các nguyên liệu bạn không muốn ăn trong thực đơn đề xuất (khác với dị ứng y tế trong hồ sơ).
        </Text>
        <View style={styles.ingredientWrap}>
          {AVOIDED_INGREDIENTS.map(item => (
            <AvoidedIngredientPill
              key={item.id}
              item={item}
              selected={avoidedIngredientSet.has(item.id)}
              onToggle={toggleAvoidedIngredient}
            />
          ))}
        </View>

        {/* Mục 3: Ngân sách chi tiêu mong muốn */}
        <View style={styles.sectionHeaderRow}>
          <Text accessibilityRole="header" style={styles.mainSectionTitle}>Ngân sách chi tiêu mong muốn</Text>
        </View>
        <View style={styles.budgetCard}>
          <Text style={styles.budgetIntro}>
            Chọn mức ngân sách tháng mong muốn. Ứng dụng sẽ chia đều theo số ngày khi tạo thực đơn (chỉ áp dụng khi có nguồn giá đầy đủ).
          </Text>
          <View style={styles.presetRow}>
            {BUDGET_PRESETS_VND.map(amount => (
              <BudgetPresetChip
                key={amount}
                label={formatBudgetPreset(amount)}
                value={amount}
                selected={monthlyBudgetNumber === amount}
                onSelect={setBudgetValue}
              />
            ))}
            <BudgetPresetChip
              label="Không giới hạn"
              value={null}
              selected={monthlyBudgetNumber === null}
              onSelect={setBudgetValue}
            />
          </View>

          <Text style={styles.inputLabel}>Ngân sách tháng (VNĐ)</Text>
          <View style={[styles.budgetInputWrap, !monthlyBudgetValid && styles.budgetInputErrorBorder]}>
            <TextInput
              accessibilityLabel="Ngân sách tháng (đồng)"
              value={monthlyBudgetValue == null ? '' : String(monthlyBudgetValue)}
              onChangeText={handleBudgetInputChange}
              keyboardType="number-pad"
              maxLength={9}
              style={styles.budgetInput}
              placeholder="Ví dụ: 5000000"
            />
            <Text style={styles.budgetCurrency}>₫ / tháng</Text>
          </View>

          {!monthlyBudgetValid ? (
            <Text accessibilityRole="alert" style={styles.budgetError}>
              Nhập từ 100.000 đến 280.000.000 đồng hoặc để trống.
            </Text>
          ) : dailyBudgetPreview !== null ? (
            <View style={styles.budgetPreviewBox}>
              <View style={styles.budgetPreviewItem}>
                <Text style={styles.budgetPreviewLabel}>Ước tính mỗi ngày</Text>
                <Text style={styles.budgetPreviewValue}>{formatVnd(dailyBudgetPreview)}</Text>
              </View>
              <View style={styles.budgetPreviewDivider} />
              <View style={styles.budgetPreviewItem}>
                <Text style={styles.budgetPreviewLabel}>Trung bình mỗi bữa</Text>
                <Text style={styles.budgetPreviewValue}>{formatVnd(perMealBudgetPreview)}</Text>
              </View>
            </View>
          ) : null}
        </View>
      </View>

      {!!preferencesNotice && (
        <View style={styles.successBanner}>
          <AppIcon name="check" size={16} color={colors.success} />
          <Text accessibilityLiveRegion="polite" style={styles.successText}>{preferencesNotice}</Text>
        </View>
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: saveDisabled }}
        style={({ pressed }) => [
          styles.primary,
          saveDisabled && styles.disabled,
          pressed && !saveDisabled && styles.pressedFeedback,
        ]}
        disabled={saveDisabled}
        onPress={savePreferences}
      >
        {preferencesSaving ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>Lưu lựa chọn</Text>}
      </Pressable>
    </ScrollView>
  );
}

const SummaryPill = memo(function SummaryPill({ label, active }) {
  return (
    <View style={[styles.summaryPill, active && styles.summaryPillActive]}>
      <Text style={[styles.summaryPillText, active && styles.summaryPillTextActive]}>{label}</Text>
    </View>
  );
});

const SpecialDietCard = memo(function SpecialDietCard({ diet, image, selected, onToggle }) {
  const handlePress = useCallback(() => onToggle(diet.id), [diet.id, onToggle]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={diet.title}
      accessibilityHint={diet.subtitle}
      accessibilityState={{ selected }}
      unstable_pressDelay={0}
      style={({ pressed }) => [
        styles.dietCard,
        selected && styles.dietCardSelected,
        pressed && styles.pressedFeedback,
      ]}
      onPress={handlePress}
    >
      <View style={styles.dietImageFrame}>
        <Image source={image} style={styles.dietImage} resizeMode="cover" fadeDuration={0} />
      </View>
      <View style={styles.dietCopy}>
        <Text style={styles.dietTitle}>{diet.title}</Text>
        <Text style={styles.dietSubtitle}>{diet.subtitle}</Text>
      </View>
      <View style={[styles.dietCheckCircle, selected && styles.dietCheckCircleSelected]}>
        {selected ? <AppIcon name="check" size={14} color="white" /> : null}
      </View>
    </Pressable>
  );
});

const AvoidedIngredientPill = memo(function AvoidedIngredientPill({ item, selected, onToggle }) {
  const handlePress = useCallback(() => onToggle(item.id), [item.id, onToggle]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.label}
      accessibilityState={{ selected }}
      unstable_pressDelay={0}
      style={({ pressed }) => [
        styles.ingredientPill,
        selected && styles.ingredientPillSelected,
        pressed && styles.pressedFeedback,
      ]}
      onPress={handlePress}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.ingredientBadge,
          { backgroundColor: item.badgeBg },
          selected && styles.ingredientBadgeSelected,
        ]}
      >
        <Text style={styles.ingredientEmoji}>{item.emoji}</Text>
      </View>
      <Text style={[styles.ingredientLabel, selected && styles.ingredientLabelSelected]}>{item.label}</Text>
    </Pressable>
  );
});

const BudgetPresetChip = memo(function BudgetPresetChip({ label, value, selected, onSelect }) {
  const handlePress = useCallback(() => onSelect(value), [onSelect, value]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      unstable_pressDelay={0}
      style={({ pressed }) => [
        styles.presetChip,
        selected && styles.presetChipSelected,
        pressed && styles.pressedFeedback,
      ]}
      onPress={handlePress}
    >
      <Text style={[styles.presetChipText, selected && styles.presetChipTextSelected]}>{label}</Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 112 },
  header: { marginBottom: 8 },
  flexOne: { flex: 1 },
  pressedFeedback: { opacity: 0.85 },
  heroCard: {
    padding: 15,
    borderRadius: 18,
    backgroundColor: colors.canvas,
    borderWidth: 1,
    borderColor: colors.selectionBorder,
  },
  heroTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  heroIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.selectionBorder,
  },
  heroTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  heroCopy: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 4 },
  summaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 12 },
  summaryPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  summaryPillActive: {
    backgroundColor: colors.softBlue,
    borderColor: colors.selectionBorder,
  },
  summaryPillText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  summaryPillTextActive: { color: colors.primaryDark },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 22,
    marginBottom: 6,
    gap: 8,
  },
  mainSectionTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  sectionSubcopy: { color: colors.muted, fontSize: 13, lineHeight: 19, marginBottom: 12 },
  countBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.softBlue,
  },
  countBadgeText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  clearButton: { paddingVertical: 4, paddingHorizontal: 8 },
  clearButtonText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  dietList: { gap: 12 },
  dietCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    minHeight: 84,
    borderRadius: 18,
    backgroundColor: '#F5F7FC',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  dietCardSelected: {
    backgroundColor: colors.selectionTint,
    borderColor: colors.primary,
  },
  dietImageFrame: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surface,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dietImage: { width: 56, height: 56 },
  dietCopy: { flex: 1 },
  dietTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  dietSubtitle: { color: colors.muted, fontSize: 13.5, lineHeight: 19, marginTop: 3 },
  dietCheckCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.checkboxBorder,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dietCheckCircleSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  ingredientWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  ingredientPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: 48,
    paddingVertical: 5,
    paddingLeft: 6,
    paddingRight: 16,
    borderRadius: radius.pill,
    backgroundColor: '#F4F7FC',
    borderWidth: 1,
    borderColor: colors.border,
  },
  ingredientPillSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  ingredientBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ingredientBadgeSelected: {
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.85)',
  },
  ingredientEmoji: { fontSize: 18 },
  ingredientLabel: { color: colors.text, fontSize: 14, fontWeight: '700' },
  ingredientLabelSelected: { color: colors.surface },
  budgetCard: {
    padding: 15,
    borderRadius: 18,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  budgetIntro: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  presetChipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  presetChipText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  presetChipTextSelected: { color: colors.surface },
  inputLabel: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 13, marginBottom: 6 },
  budgetInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
  },
  budgetInputErrorBorder: { borderColor: colors.warning },
  budgetInput: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700', paddingVertical: 10 },
  budgetCurrency: { color: colors.muted, fontSize: 13, fontWeight: '700', marginLeft: 8 },
  budgetError: { color: colors.warning, fontSize: 12, lineHeight: 17, marginTop: 6 },
  budgetPreviewBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.softBlue,
  },
  budgetPreviewItem: { flex: 1, alignItems: 'center' },
  budgetPreviewDivider: { width: 1, height: 30, backgroundColor: colors.selectionBorder },
  budgetPreviewLabel: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  budgetPreviewValue: { color: colors.primaryDark, fontSize: 15, fontWeight: '800', marginTop: 3 },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.successSoft,
  },
  successText: { flex: 1, color: colors.success, fontSize: 13, fontWeight: '700', lineHeight: 19 },
  copy: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 5 },
  link: { color: colors.primary, fontSize: 14, fontWeight: '800', marginTop: 7 },
  primary: {
    minHeight: 56,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    marginTop: 18,
    paddingHorizontal: 12,
  },
  primaryText: { color: 'white', fontSize: 15, fontWeight: '800' },
  disabled: { opacity: 0.45 },
  notice: { padding: 12, backgroundColor: '#FFF7E6', borderRadius: 10, marginTop: 10 },
  loadingRow: { minHeight: 48, flexDirection: 'row', gap: 9, alignItems: 'center' },
});
