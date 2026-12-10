import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, Modal, Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import ModalTransitionView from '../../shared/components/ModalTransitionView';
import ScreenHeader from '../../shared/components/ScreenHeader';
import TextInput from '../../shared/components/ScalableTextInput';
import LabScanFlow from './LabScanFlow';
import { colors, radius } from '../../theme/tokens';
import { api } from '../../services/api';
import {
  AVOIDED_INGREDIENTS,
  BUDGET_PRESETS_VND,
  SPECIAL_DIETS,
  SPECIAL_DIET_BY_ID,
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
  includeSnack: false,
};

function copyPreferences(value) {
  const diets = Array.isArray(value?.specialDiets) ? value.specialDiets.slice(0, 1) : [];
  return {
    dietaryVariety: value?.dietaryVariety || 'balanced',
    foodPreferences: Array.isArray(value?.foodPreferences) ? [...value.foodPreferences] : ['Vietnamese'],
    allergyReminder: typeof value?.allergyReminder === 'boolean' ? value.allergyReminder : true,
    trackConfirmedTargets: typeof value?.trackConfirmedTargets === 'boolean' ? value.trackConfirmedTargets : false,
    monthlyBudgetVnd: value?.monthlyBudgetVnd === null || value?.monthlyBudgetVnd === undefined || value?.monthlyBudgetVnd === ''
      ? null
      : Number(value.monthlyBudgetVnd),
    specialDiets: diets,
    avoidedIngredients: Array.isArray(value?.avoidedIngredients) ? [...value.avoidedIngredients] : [],
    includeSnack: value?.includeSnack === true,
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
    || !sameStringList(current.avoidedIngredients, saved.avoidedIngredients)
    || current.includeSnack !== saved.includeSnack;
}

function formatVnd(amount) {
  return Number(amount).toLocaleString('vi-VN') + ' ₫';
}

function formatBudgetPreset(amount) {
  return `${Math.round(amount / 1000000)} triệu`;
}

function estimateDailyBudgetVnd(monthlyBudgetVnd) {
  if (!isValidMonthlyBudget(monthlyBudgetVnd) || monthlyBudgetVnd === null) return null;
  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return Math.floor(monthlyBudgetVnd / daysInMonth);
}

export default function PersonalizationScreen({
  onBack,
  onOpenMedicalRecord,
  profile = null,
  onSaveProfile,
  healthRecordConsent = false,
  onEnableHealthRecordStorage,
  initialScreen = 'preferences',
}) {
  if (initialScreen === 'scan') {
    return (
      <LabScanFlow
        onBack={onBack}
        onOpenMedicalRecord={onOpenMedicalRecord}
        profile={profile}
        onSaveProfile={onSaveProfile}
        healthRecordConsent={healthRecordConsent}
        onEnableHealthRecordStorage={onEnableHealthRecordStorage}
      />
    );
  }
  return <PersonalizationPreferencesView onBack={onBack} />;
}

function PersonalizationPreferencesView({ onBack }) {
  const [preferences, setPreferences] = useState(defaultPreferences);
  const [savedPreferences, setSavedPreferences] = useState(defaultPreferences);
  const [preferencesLoading, setPreferencesLoading] = useState(true);
  const [preferencesSaving, setPreferencesSaving] = useState(false);
  const [preferencesError, setPreferencesError] = useState('');
  const [preferencesNotice, setPreferencesNotice] = useState('');
  const [leaveConfirmVisible, setLeaveConfirmVisible] = useState(false);

  const selectedDietId = preferences.specialDiets[0] || null;
  const selectedDietTitle = selectedDietId ? (SPECIAL_DIET_BY_ID[selectedDietId]?.title || selectedDietId) : null;
  const avoidedIngredientSet = useMemo(() => new Set(preferences.avoidedIngredients), [preferences.avoidedIngredients]);

  const preferencesDirty = useMemo(
    () => hasPersonalizationChanges(preferences, savedPreferences),
    [preferences, savedPreferences],
  );

  const monthlyBudgetValue = preferences.monthlyBudgetVnd;
  const monthlyBudgetNumber = monthlyBudgetValue === null ? null : Number(monthlyBudgetValue);
  const monthlyBudgetValid = isValidMonthlyBudget(monthlyBudgetNumber);
  const dailyBudgetPreview = useMemo(
    () => (monthlyBudgetValid ? estimateDailyBudgetVnd(monthlyBudgetNumber) : null),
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

  const selectSpecialDiet = useCallback(dietId => {
    setPreferencesNotice('');
    setPreferences(current => ({
      ...current,
      specialDiets: current.specialDiets[0] === dietId ? [] : [dietId],
    }));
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
    const digits = text.replace(/\D/g, '').slice(0, 15);
    setBudgetValue(digits ? Number(digits) : null);
  }, [setBudgetValue]);

  const savePreferences = useCallback(async () => {
    if (preferencesSaving || preferencesLoading || !preferencesDirty || !monthlyBudgetValid) return false;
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
      return true;
    } catch (error) {
      setPreferencesError(error?.message || 'Không lưu được lựa chọn. Các thay đổi vẫn còn để bạn thử lại.');
      return false;
    } finally {
      setPreferencesSaving(false);
    }
  }, [monthlyBudgetValid, preferences, preferencesDirty, preferencesLoading, preferencesSaving]);

  const handleBackPress = useCallback(() => {
    if (preferencesSaving) return;
    if (preferencesDirty) {
      setLeaveConfirmVisible(true);
      return;
    }
    onBack?.();
  }, [onBack, preferencesDirty, preferencesSaving]);

  useEffect(() => {
    if (!BackHandler?.addEventListener) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (leaveConfirmVisible) {
        setLeaveConfirmVisible(false);
        return true;
      }
      if (preferencesDirty) {
        setLeaveConfirmVisible(true);
        return true;
      }
      return false;
    });
    return () => subscription?.remove?.();
  }, [leaveConfirmVisible, preferencesDirty]);

  const handleDiscardAndLeave = useCallback(() => {
    setLeaveConfirmVisible(false);
    onBack?.();
  }, [onBack]);

  const handleSaveAndLeave = useCallback(async () => {
    const ok = await savePreferences();
    setLeaveConfirmVisible(false);
    if (ok) onBack?.();
  }, [onBack, savePreferences]);

  const controlsDisabled = preferencesLoading || preferencesSaving;
  const saveDisabled = !preferencesDirty || !monthlyBudgetValid || controlsDisabled;
  const avoidedCount = preferences.avoidedIngredients.length;
  const budgetSummaryValue = monthlyBudgetValid && monthlyBudgetNumber !== null
    ? formatVnd(monthlyBudgetNumber)
    : 'Không giới hạn';

  return (
    <View style={styles.root}>
    <ScreenHeader
      title="Cá nhân hóa"
      onBack={handleBackPress}
      style={styles.header}
    />
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >

      {/* Hộp tổng kết tối giản & tinh tế */}
      <View style={styles.summaryCard}>
        <SummaryRow
          label="Chế độ ăn"
          value={selectedDietTitle || 'Không chọn'}
          highlighted={Boolean(selectedDietTitle)}
          accent={Boolean(selectedDietTitle)}
        />
        <View style={styles.summaryRowDivider} />
        <SummaryRow
          label="Nguyên liệu tránh"
          value={avoidedCount > 0 ? `${avoidedCount} nguyên liệu` : 'Không có'}
          highlighted={avoidedCount > 0}
        />
        <View style={styles.summaryRowDivider} />
        <SummaryRow
          label="Bữa phụ"
          value={preferences.includeSnack ? 'Có' : 'Không'}
          highlighted={preferences.includeSnack}
        />
        <View style={styles.summaryRowDivider} />
        <SummaryRow
          label="Ngân sách tháng"
          value={budgetSummaryValue}
          highlighted={monthlyBudgetValid && monthlyBudgetNumber !== null}
        />
        <View style={styles.summaryFooter}>
          <Text style={styles.summaryFootnote}>
            {'Áp dụng cho thực đơn đề xuất.\nDị ứng trong hồ sơ luôn được ưu tiên.'}
          </Text>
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
        {/* Mục 1: Chế độ ăn đặc biệt (chọn 1 trong 4) */}
        <View style={styles.sectionHeaderRow}>
          <Text accessibilityRole="header" style={styles.mainSectionTitle}>Chế độ ăn đặc biệt</Text>
        </View>
        <Text style={styles.sectionSubcopy}>Chọn tối đa 1 chế độ ăn bạn muốn ưu tiên khi ứng dụng gợi ý thực đơn.</Text>
        <View style={styles.dietList}>
          {SPECIAL_DIETS.map(diet => (
            <SpecialDietCard
              key={diet.id}
              diet={diet}
              image={DIET_IMAGES[diet.id]}
              selected={selectedDietId === diet.id}
              onSelect={selectSpecialDiet}
            />
          ))}
        </View>

        {/* Mục 2: Nguyên liệu cần tránh */}
        <View style={styles.sectionHeaderRow}>
          <Text accessibilityRole="header" style={styles.mainSectionTitle}>Nguyên liệu cần tránh</Text>
          {avoidedCount > 0 && (
            <Pressable accessibilityRole="button" onPress={clearAvoidedIngredients} style={styles.clearButton}>
              <Text style={styles.clearButtonText}>Xóa tất cả ({avoidedCount})</Text>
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

        <View style={styles.sectionHeaderRow}>
          <Text accessibilityRole="header" style={styles.mainSectionTitle}>Bữa phụ</Text>
        </View>
        <Text style={styles.sectionSubcopy}>Chọn để thêm một món vào khung bữa phụ trong thực đơn mỗi ngày.</Text>
        <Pressable
          testID="include-snack-toggle"
          accessibilityRole="switch"
          accessibilityLabel="Có bữa phụ"
          accessibilityState={{ checked: preferences.includeSnack }}
          onPress={() => setPreferences(current => ({ ...current, includeSnack: !current.includeSnack }))}
          style={[styles.snackToggle, preferences.includeSnack && styles.snackToggleSelected]}
        >
          <View style={styles.snackToggleCopy}>
            <Text style={styles.snackToggleTitle}>Thêm bữa phụ mỗi ngày</Text>
            <Text style={styles.snackToggleDescription}>{preferences.includeSnack ? 'Đang bật · tối đa một món' : 'Đang tắt · chỉ gồm ba bữa chính'}</Text>
          </View>
          <View style={[styles.snackToggleTrack, preferences.includeSnack && styles.snackToggleTrackSelected]}>
            <View style={[styles.snackToggleThumb, preferences.includeSnack && styles.snackToggleThumbSelected]} />
          </View>
        </Pressable>

        {/* Mục 3: Ngân sách chi tiêu mong muốn */}
        <View style={styles.sectionHeaderRow}>
          <Text accessibilityRole="header" style={styles.mainSectionTitle}>Ngân sách chi tiêu mong muốn</Text>
        </View>
        <View style={styles.budgetCard}>
          <Text style={styles.budgetIntro}>
            Chọn nhanh hoặc nhập mức ngân sách tháng tùy ý. Ứng dụng sẽ chia đều theo ngày khi tạo thực đơn (chỉ áp dụng khi có nguồn giá đầy đủ).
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
              style={styles.budgetInput}
              placeholder="Ví dụ: 5000000"
            />
            <Text style={styles.budgetCurrency}>₫ / tháng</Text>
          </View>

          {!monthlyBudgetValid ? (
            <Text accessibilityRole="alert" style={styles.budgetError}>
              Nhập tối thiểu 100.000 đồng hoặc để trống.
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

    <Modal
      visible={leaveConfirmVisible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => setLeaveConfirmVisible(false)}
    >
      <View testID="unsaved-personalization-modal" accessibilityRole="alert" accessibilityViewIsModal style={styles.modalOverlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Đóng hộp thoại nhắc lưu"
          style={styles.modalBackdrop}
          onPress={() => setLeaveConfirmVisible(false)}
        />
        <ModalTransitionView visible={leaveConfirmVisible} variant="sheet" style={styles.modalSheet}>
          <View style={styles.modalIconWrap}>
            <AppIcon name="circle-alert" size={22} color={colors.primary} />
          </View>
          <Text accessibilityRole="header" style={styles.modalTitle}>Chưa lưu thay đổi</Text>
          <Text style={styles.modalMessage}>
            {monthlyBudgetValid
              ? 'Bạn có thay đổi cá nhân hóa chưa được lưu. Bạn muốn lưu lại trước khi quay về không?'
              : 'Ngân sách bạn nhập chưa hợp lệ nên chưa thể lưu. Bạn muốn ở lại chỉnh sửa hay bỏ thay đổi?'}
          </Text>
          <View style={styles.modalActions}>
            {monthlyBudgetValid ? (
              <Pressable
                accessibilityRole="button"
                disabled={preferencesSaving}
                style={({ pressed }) => [styles.modalPrimaryBtn, pressed && styles.pressedFeedback]}
                onPress={handleSaveAndLeave}
              >
                {preferencesSaving
                  ? <ActivityIndicator color="white" />
                  : <Text style={styles.modalPrimaryText}>Lưu và thoát</Text>}
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                style={({ pressed }) => [styles.modalPrimaryBtn, pressed && styles.pressedFeedback]}
                onPress={() => setLeaveConfirmVisible(false)}
              >
                <Text style={styles.modalPrimaryText}>Ở lại chỉnh sửa</Text>
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              disabled={preferencesSaving}
              style={({ pressed }) => [styles.modalSecondaryBtn, pressed && styles.pressedFeedback]}
              onPress={handleDiscardAndLeave}
            >
              <Text style={styles.modalSecondaryText}>Bỏ thay đổi</Text>
            </Pressable>
            {monthlyBudgetValid ? (
              <Pressable
                accessibilityRole="button"
                disabled={preferencesSaving}
                style={({ pressed }) => [styles.modalGhostBtn, pressed && styles.pressedFeedback]}
                onPress={() => setLeaveConfirmVisible(false)}
              >
                <Text style={styles.modalGhostText}>Ở lại</Text>
              </Pressable>
            ) : null}
          </View>
        </ModalTransitionView>
      </View>
    </Modal>
    </View>
  );
}

const SummaryRow = memo(function SummaryRow({ label, value, highlighted, accent }) {
  return (
    <View style={styles.summaryRow}>
      <Text style={styles.summaryRowLabel}>{label}</Text>
      <Text
        style={[
          styles.summaryRowValue,
          highlighted && styles.summaryRowValueActive,
          accent && styles.summaryRowValueAccent,
        ]}
      >
        {value}
      </Text>
    </View>
  );
});

const SpecialDietCard = memo(function SpecialDietCard({ diet, image, selected, onSelect }) {
  const handlePress = useCallback(() => onSelect(diet.id), [diet.id, onSelect]);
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
      <View style={[styles.dietImageFrame, selected && styles.dietImageFrameSelected]}>
        <Image source={image} style={styles.dietImage} resizeMode="cover" fadeDuration={0} />
      </View>
      <View style={styles.dietCopy}>
        <Text style={styles.dietTitle}>{diet.title}</Text>
        <Text style={styles.dietSubtitle}>{diet.subtitle}</Text>
      </View>
      <View style={[styles.dietRadioOuter, selected && styles.dietRadioOuterSelected]}>
        {selected ? <View style={styles.dietRadioInner} /> : null}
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
  root: { flex: 1 },
  screen: { flex: 1, backgroundColor: '#F6F8FC' },
  content: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 112 },
  header: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6, backgroundColor: '#F6F8FC' },
  pressedFeedback: { opacity: 0.86 },
  summaryCard: {
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#E4EAF4',
    overflow: 'hidden',
    shadowColor: '#0F1E3C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  summaryRowLabel: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  summaryRowValue: {
    flexShrink: 1,
    color: colors.muted,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
  },
  summaryRowValueActive: {
    color: colors.text,
    fontWeight: '800',
  },
  summaryRowValueAccent: {
    color: colors.primary,
  },
  summaryRowDivider: {
    height: 1,
    backgroundColor: '#EEF2F8',
    marginHorizontal: 16,
  },
  summaryFooter: {
    borderTopWidth: 1,
    borderColor: '#EEF2F8',
    backgroundColor: '#FAFBFD',
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  summaryFootnote: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 24,
    marginBottom: 4,
    gap: 8,
  },
  mainSectionTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  sectionSubcopy: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 12,
  },
  snackToggle: {
    minHeight: 66,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#E4EAF4',
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  snackToggleSelected: { borderColor: colors.primary, backgroundColor: '#F2F6FF' },
  snackToggleCopy: { flex: 1 },
  snackToggleTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  snackToggleDescription: { color: colors.muted, fontSize: 12, marginTop: 3 },
  snackToggleTrack: {
    width: 48,
    height: 28,
    borderRadius: 14,
    padding: 3,
    backgroundColor: '#D9E0EC',
    justifyContent: 'center',
  },
  snackToggleTrackSelected: { backgroundColor: colors.primary },
  snackToggleThumb: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.surface },
  snackToggleThumbSelected: { alignSelf: 'flex-end' },
  clearButton: { paddingVertical: 4, paddingHorizontal: 8 },
  clearButtonText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  dietList: { gap: 10 },
  dietCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 84,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: '#E4EAF4',
    shadowColor: '#0F1E3C',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 5,
    elevation: 1,
  },
  dietCardSelected: {
    backgroundColor: '#F2F6FF',
    borderColor: colors.primary,
  },
  dietImageFrame: {
    width: 60,
    height: 60,
    borderRadius: 30,
    padding: 2,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: '#E8EDF6',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0F1E3C',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 1,
  },
  dietImageFrameSelected: {
    borderColor: colors.selectionBorder,
  },
  dietImage: { width: 54, height: 54, borderRadius: 27 },
  dietCopy: { flex: 1 },
  dietTitle: { color: colors.text, fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  dietSubtitle: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 3 },
  dietRadioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.checkboxBorder,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dietRadioOuterSelected: {
    borderColor: colors.primary,
  },
  dietRadioInner: {
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: colors.primary,
  },
  ingredientWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  ingredientPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingVertical: 5,
    paddingLeft: 5,
    paddingRight: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#E4EAF4',
    shadowColor: '#0F1E3C',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  ingredientPillSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  ingredientBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ingredientBadgeSelected: {
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.85)',
  },
  ingredientEmoji: { fontSize: 17 },
  ingredientLabel: { color: colors.text, fontSize: 13.5, fontWeight: '700' },
  ingredientLabelSelected: { color: colors.surface },
  budgetCard: {
    padding: 16,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#E4EAF4',
    shadowColor: '#0F1E3C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  budgetIntro: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  presetChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: '#F4F7FC',
    borderWidth: 1,
    borderColor: '#E4EAF4',
  },
  presetChipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  presetChipText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  presetChipTextSelected: { color: colors.surface },
  inputLabel: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 15, marginBottom: 7 },
  budgetInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#DCE4F2',
    borderRadius: 14,
    backgroundColor: '#FAFBFD',
    paddingHorizontal: 13,
  },
  budgetInputErrorBorder: { borderColor: colors.warning },
  budgetInput: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700', paddingVertical: 10 },
  budgetCurrency: { color: colors.muted, fontSize: 13, fontWeight: '700', marginLeft: 8 },
  budgetError: { color: colors.warning, fontSize: 12, lineHeight: 17, marginTop: 6 },
  budgetPreviewBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: '#F2F6FF',
    borderWidth: 1,
    borderColor: '#DCE7FF',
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
    borderRadius: 14,
    backgroundColor: colors.successSoft,
  },
  successText: { flex: 1, color: colors.success, fontSize: 13, fontWeight: '700', lineHeight: 19 },
  copy: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 5 },
  link: { color: colors.primary, fontSize: 14, fontWeight: '800', marginTop: 7 },
  primary: {
    minHeight: 54,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    marginTop: 22,
    paddingHorizontal: 16,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 2,
  },
  primaryText: { color: 'white', fontSize: 15, fontWeight: '800' },
  disabled: { opacity: 0.45, shadowOpacity: 0, elevation: 0 },
  notice: { padding: 12, backgroundColor: '#FFF7E6', borderRadius: 12, marginTop: 10 },
  loadingRow: { minHeight: 48, flexDirection: 'row', gap: 9, alignItems: 'center' },
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.backdrop },
  modalBackdrop: { ...StyleSheet.absoluteFillObject },
  modalSheet: {
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 28,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    backgroundColor: colors.surface,
    alignItems: 'center',
  },
  modalIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.softBlue,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  modalTitle: { color: colors.text, fontSize: 19, fontWeight: '800', textAlign: 'center' },
  modalMessage: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 8,
    paddingHorizontal: 8,
  },
  modalActions: { width: '100%', gap: 10, marginTop: 20 },
  modalPrimaryBtn: {
    minHeight: 50,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  modalPrimaryText: { color: colors.surface, fontSize: 15, fontWeight: '800' },
  modalSecondaryBtn: {
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: '#F2F5FC',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  modalSecondaryText: { color: colors.danger, fontSize: 14.5, fontWeight: '800' },
  modalGhostBtn: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalGhostText: { color: colors.muted, fontSize: 14, fontWeight: '700' },
});
