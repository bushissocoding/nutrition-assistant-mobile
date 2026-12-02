
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import { api } from '../../services/api';
import { colors, radius, spacing } from '../../theme/tokens';
import {
  dateInWeek,
  getMenuItemId,
  getWeekDates,
  isDateEditable,
  removeMenuItems,
  toDateKey,
  weekdayIndex,
} from './menu-week-model.cjs';

const SAMPLE_PLAN = {
  status: 'feasible',
  planFeasible: true,
  plan: [
    {
      id: 'reference-breakfast',
      slot: 'Bữa sáng',
      name: 'Trứng và bánh mì',
      preparationTimeMinutes: 15,
      instructions: ['Dùng trứng cùng bánh mì và cà chua. Đây là món minh họa giao diện.'],
      portions: [
        { foodId: 'sample-egg', food: 'Trứng gà', grams: 50 },
        { foodId: 'sample-bread', food: 'Bánh mì', grams: 38 },
        { foodId: 'sample-tomato', food: 'Cà chua', grams: 90 },
      ],
      nutrients: { energyKcal: 458, proteinG: 18, carbohydrateG: 47, fatG: 19, fiberG: 2 },
    },
    {
      id: 'reference-lunch',
      slot: 'Bữa trưa',
      name: 'Tô salad',
      preparationTimeMinutes: 20,
      portions: [],
      nutrients: { energyKcal: 600, proteinG: 25, carbohydrateG: 68, fatG: 22, fiberG: 3 },
    },
  ],
  dailyTotals: { energyKcal: 1058, proteinG: 43, carbohydrateG: 115, fatG: 41, fiberG: 5 },
  metadata: {},
};

const EMPTY_WEEKLY_MENUS = Object.freeze({});
const WEEKDAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const MACRONUTRIENTS = [
  { key: 'proteinG', label: 'Protein', unit: 'g', displayMaximum: 60 },
  { key: 'fatG', label: 'Lipid', unit: 'g', displayMaximum: 60 },
  { key: 'fiberG', label: 'Chất xơ', unit: 'g', displayMaximum: 35 },
  { key: 'carbohydrateG', label: 'Glucid', unit: 'g', displayMaximum: 220 },
];
const PREFERENCE_LABELS = {
  vegetarian: 'ăn chay',
  low_sugar: 'ít đường',
  low_salt: 'ít muối',
  mild: 'không cay',
  Vietnamese: 'món Việt',
  easy_cook: 'dễ nấu',
};

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function isDisplayablePlan(plan) {
  return plan?.status === 'feasible'
    && plan.planFeasible === true
    && Array.isArray(plan.plan)
    && plan.plan.length > 0;
}

function isPlanAlreadyScheduled(menus, plan) {
  const planId = plan?.savedPlan?.id;
  return Object.values(menus || {}).some(menu => menu === plan || (planId && menu?.savedPlan?.id === planId));
}

function formatDate(date, options) {
  return date.toLocaleDateString('vi-VN', options);
}

function formatDayMonth(date) {
  return String(date.getDate()).padStart(2, '0') + '/' + String(date.getMonth() + 1).padStart(2, '0');
}

function accessibleDate(date) {
  return formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' });
}

function selectedDateLabel(date) {
  const weekday = formatDate(date, { weekday: 'long' });
  return weekday.charAt(0).toLocaleUpperCase('vi-VN') + weekday.slice(1) + ', ' + formatDayMonth(date);
}

function weekRangeLabel(days) {
  return formatDayMonth(days[0]) + ' – ' + formatDayMonth(days[6]);
}

function mealIllustration(meal) {
  const identity = (String(meal?.name || '') + ' ' + String(meal?.slot || '')).toLocaleLowerCase('vi-VN');
  if (/salad|rau|gỏi/.test(identity)) return '🥗';
  if (/trứng|egg|sáng|breakfast/.test(identity)) return '🍳';
  if (/cơm|rice|trưa|lunch/.test(identity)) return '🍚';
  if (/cá|fish|hải sản/.test(identity)) return '🐟';
  return '🍽️';
}

function ingredientIllustration(portion) {
  const name = String(portion?.food || '').toLocaleLowerCase('vi-VN');
  if (/trứng|egg/.test(name)) return '🥚';
  if (/bánh mì|bread|wheat/.test(name)) return '🍞';
  if (/cà chua|tomato/.test(name)) return '🍅';
  if (/cơm|gạo|rice/.test(name)) return '🍚';
  if (/cá|fish/.test(name)) return '🐟';
  return '🥣';
}

function MealCard({ meal, onPress, editing, checked, onToggleSelection }) {
  return (
    <View style={[styles.mealCard, editing && styles.mealCardEditing]}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={'Xem công thức ' + meal.name}
        style={styles.mealCardContent}
        onPress={onPress}
        activeOpacity={0.86}
      >
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.mealPhoto}>
          <Text style={styles.mealPhotoGlyph}>{mealIllustration(meal)}</Text>
        </View>
        <Text style={styles.mealSlot} numberOfLines={1}>{meal.slot || 'Bữa ăn'}</Text>
        <Text style={styles.mealName} numberOfLines={2}>{meal.name}</Text>
        <View style={styles.mealFacts}>
          <Text style={styles.mealFact}>Calories <Text style={styles.mealFactValue}>{meal.nutrients?.energyKcal ?? '—'} kcal</Text></Text>
          <Text style={styles.mealFact}>Time <Text style={styles.mealFactValue}>{meal.preparationTimeMinutes || meal.cookTimeMinutes || '—'} phút</Text></Text>
        </View>
      </TouchableOpacity>
      {editing && (
        <TouchableOpacity
          accessibilityRole="checkbox"
          accessibilityLabel={'Chọn món ' + (meal.slot || 'Bữa ăn') + ' · ' + meal.name}
          accessibilityState={{ checked }}
          onPress={onToggleSelection}
          style={[styles.mealCheckbox, checked && styles.checkboxChecked]}
        >
          {checked && <Text style={styles.checkboxCheck}>✓</Text>}
        </TouchableOpacity>
      )}
    </View>
  );
}

function MetricBar({ label, value, unit, maximum, accessibilityLabel }) {
  const valid = Number.isFinite(value) && value >= 0;
  const percent = valid ? Math.min(100, Math.round((value / maximum) * 100)) : 0;
  const formattedValue = valid ? value + ' ' + unit : 'Chưa có dữ liệu';
  return (
    <View style={styles.metricRow}>
      <View style={styles.metricHeader}>
        <Text style={styles.metricLabel}>{label}</Text>
        <Text style={styles.metricValue}>{formattedValue}</Text>
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={valid ? { min: 0, max: maximum, now: value } : { min: 0, max: maximum }}
        style={styles.progressTrack}
      >
        <View style={[styles.progressFill, { width: percent + '%' }]} />
      </View>
    </View>
  );
}

function NutritionTracker({ plan }) {
  const totals = plan.dailyTotals || {};
  return (
    <View style={styles.trackerCard}>
      <Text accessibilityRole="header" style={styles.trackerTitle}>Calories Tracker</Text>
      <MetricBar label="Tổng Calories" value={totals.energyKcal} unit="kcal" maximum={1400} accessibilityLabel="Tổng Calories, mốc minh họa" />
      <Text accessibilityRole="header" style={styles.macroTitle}>Macronutrient tracking</Text>
      {MACRONUTRIENTS.map(item => (
        <MetricBar
          key={item.key}
          label={item.label}
          value={totals[item.key]}
          unit={item.unit}
          maximum={item.displayMaximum}
          accessibilityLabel={item.label + ', mốc minh họa'}
        />
      ))}
      <Text style={styles.trackerDisclaimer}>
        Các thanh chỉ dùng mốc minh họa để trình bày, không phải mục tiêu cá nhân hay tư vấn y tế.
      </Text>
    </View>
  );
}

function WeekModeSelector({ mode, onChange }) {
  return (
    <View accessibilityRole="tablist" accessibilityLabel="Chọn tuần" style={styles.weekSelector}>
      {[
        { value: 'current', label: 'Tuần này' },
        { value: 'next', label: 'Tuần sau' },
      ].map(option => (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={option.label}
          accessibilityState={{ selected: mode === option.value }}
          key={option.value}
          onPress={() => onChange(option.value)}
          style={[styles.weekOption, mode === option.value && styles.weekOptionSelected]}
        >
          <Text style={[styles.weekOptionText, mode === option.value && styles.weekOptionTextSelected]}>
            {option.label}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

function RecipeView({ meal, onBack, isSample }) {
  const portions = Array.isArray(meal.portions) ? meal.portions : [];
  const instructions = Array.isArray(meal.instructions) ? meal.instructions : [];
  const time = meal.preparationTimeMinutes || meal.cookTimeMinutes || '—';
  const energy = meal.nutrients?.energyKcal ?? '—';
  const description = instructions.length
    ? instructions
    : [meal.explanation || (isSample
      ? 'Món và định lượng chỉ minh họa cách trình bày.'
      : 'Chưa có mô tả cho món ăn này.')];

  return (
    <ScrollView style={styles.recipeScreen} contentContainerStyle={styles.recipeContent}>
      <View style={styles.recipeHeader}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Quay lại lịch ăn" style={styles.recipeBack} onPress={onBack}>
          <Text style={styles.recipeBackText}>‹</Text>
        </TouchableOpacity>
        <Text accessibilityRole="header" style={styles.recipeHeaderTitle}>FOOD</Text>
        <View style={styles.recipeHeaderBalance} />
      </View>
      <View accessibilityLabel={'Hình minh họa ' + meal.name} style={styles.recipeHero}>
        <Text style={styles.recipeHeroGlyph}>{mealIllustration(meal)}</Text>
      </View>
      <View style={styles.recipeFacts}>
        <View style={styles.recipeFact}><Text style={styles.recipeFactIcon}>◷</Text><Text style={styles.recipeFactText}>{time} phút</Text></View>
        <View style={styles.recipeFact}><Text style={styles.recipeFactIcon}>ϟ</Text><Text style={styles.recipeFactText}>{energy} kcal</Text></View>
        <View style={styles.recipeFact}><Text style={styles.recipeFactIcon}>♙</Text><Text style={styles.recipeFactText}>1 phần</Text></View>
      </View>
      <Text accessibilityRole="header" style={styles.recipeSectionTitle}>Nguyên liệu</Text>
      {portions.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.recipeIngredients}>
          {portions.map((portion, index) => (
            <View key={String(portion.foodId || portion.food || index) + ':' + index} style={styles.recipeIngredient}>
              <View style={styles.ingredientIcon}><Text style={styles.ingredientGlyph}>{ingredientIllustration(portion)}</Text></View>
              <Text style={styles.ingredientName} numberOfLines={2}>{portion.food || 'Thực phẩm'}</Text>
              <Text style={styles.ingredientAmount}>{portion.grams ?? '—'} grams</Text>
            </View>
          ))}
        </ScrollView>
      ) : (
        <Text style={styles.recipeEmptyIngredients}>Chưa có dữ liệu nguyên liệu cho món này.</Text>
      )}
      <Text accessibilityRole="header" style={styles.recipeSectionTitle}>Mô tả chi tiết</Text>
      <View style={styles.recipeDescription}>
        {description.map((line, index) => (
          <Text key={'recipe-description-' + index} style={styles.recipeDescriptionText}>
            {instructions.length ? (index + 1) + '. ' : ''}{line}
          </Text>
        ))}
      </View>
      <Text style={styles.recipeDisclaimer}>Thành phần và giá trị dinh dưỡng là ước tính minh họa; không thay thế tư vấn y tế.</Text>
    </ScrollView>
  );
}

export default function MealPlanScreen({
  profile,
  onOpenProfile,
  onPlanGenerated,
  initialPlan,
  weeklyMenus: weeklyMenusFromShell = EMPTY_WEEKLY_MENUS,
  onWeeklyMenusChange,
  onOpenGrocery,
  onBack,
}) {
  const today = new Date();
  const todayKey = toDateKey(today);
  const [mode, setMode] = useState('current');
  const [selectedDateKey, setSelectedDateKey] = useState(todayKey);
  const [weeklyMenus, setWeeklyMenus] = useState(() => {
    const menus = { ...(weeklyMenusFromShell || {}) };
    if (!hasOwn(menus, todayKey) && isDisplayablePlan(initialPlan) && !isPlanAlreadyScheduled(menus, initialPlan)) {
      menus[todayKey] = initialPlan;
    }
    return menus;
  });
  const [selectedMeal, setSelectedMeal] = useState(null);
  const [editing, setEditing] = useState(false);
  const [selectedForDeletion, setSelectedForDeletion] = useState([]);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retryable, setRetryable] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [personalization, setPersonalization] = useState(null);
  const [carouselOffset, setCarouselOffset] = useState(0);
  const [carouselViewport, setCarouselViewport] = useState(0);
  const [carouselContent, setCarouselContent] = useState(0);
  const carouselRef = useRef(null);
  const planIntent = useRef(null);
  const generatedPlan = useRef(null);
  const previousMenusProp = useRef(weeklyMenusFromShell);

  useEffect(() => {
    if (weeklyMenusFromShell !== previousMenusProp.current) {
      previousMenusProp.current = weeklyMenusFromShell;
      setWeeklyMenus(weeklyMenusFromShell || {});
    }
  }, [weeklyMenusFromShell]);

  useEffect(() => {
    if (!isDisplayablePlan(initialPlan) || initialPlan === generatedPlan.current) return;
    setWeeklyMenus(current => {
      if (hasOwn(current, todayKey) || isPlanAlreadyScheduled(current, initialPlan)) return current;
      return { ...current, [todayKey]: initialPlan };
    });
  }, [initialPlan, todayKey]);

  useEffect(() => {
    onWeeklyMenusChange?.(weeklyMenus);
  }, [onWeeklyMenusChange, weeklyMenus]);

  useEffect(() => {
    let active = true;
    api.getMyPersonalization().then(data => {
      if (active && data?.preferences) setPersonalization(data.preferences);
    }).catch(() => {
      if (active) setPersonalization(null);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (isDisplayablePlan(initialPlan) || isDisplayablePlan(weeklyMenusFromShell?.[todayKey])) return undefined;
    let active = true;
    Promise.resolve()
      .then(() => api.getMyMealPlans({ limit: 20, offset: 0 }))
      .then(data => {
        if (!active) return;
        const saved = (Array.isArray(data?.items) ? data.items : []).find(item => isDisplayablePlan(item?.plan));
        if (!saved) return;
        setWeeklyMenus(current => {
          if (hasOwn(current, todayKey)) return current;
          const restored = {
            ...saved.plan,
            savedPlan: {
              id: saved.id,
              createdAt: saved.createdAt,
              catalogVersion: saved.catalogVersion,
              profileUpdatedAt: saved.profileUpdatedAt,
            },
          };
          return { ...current, [todayKey]: restored };
        });
      })
      .catch(requestError => {
        if (active) setRestoreError(requestError?.message || 'Không tải được thực đơn đã lưu.');
      });
    return () => { active = false; };
  }, [initialPlan, todayKey, weeklyMenusFromShell]);

  const weekDates = useMemo(() => getWeekDates(new Date(), mode), [mode, todayKey]);
  const selectedDate = weekDates.find(date => toDateKey(date) === selectedDateKey)
    || new Date(selectedDateKey + 'T00:00:00');
  const selectedIndex = weekdayIndex(selectedDate);
  const editable = isDateEditable(mode, selectedDate, today);
  const menuExists = hasOwn(weeklyMenus, selectedDateKey);
  const activePlan = menuExists
    ? weeklyMenus[selectedDateKey]
    : selectedDateKey === todayKey
      ? (isDisplayablePlan(initialPlan) && !isPlanAlreadyScheduled(weeklyMenus, initialPlan) ? initialPlan : SAMPLE_PLAN)
      : null;
  const activeMeals = Array.isArray(activePlan?.plan) ? activePlan.plan : [];
  const hasMeals = activeMeals.length > 0;
  const isSample = activePlan === SAMPLE_PLAN;
  const carouselMax = Math.max(0, carouselContent - carouselViewport);
  const carouselProgress = carouselMax === 0 ? 1 : Math.min(1, (carouselOffset + carouselViewport) / carouselContent);
  const weekLabel = mode === 'current' ? 'TUẦN NÀY' : 'TUẦN SAU';

  function setMenuForDate(dateKey, menu) {
    setWeeklyMenus(current => ({ ...current, [dateKey]: menu }));
  }

  function changeMode(nextMode) {
    if (nextMode === mode) return;
    const dayIndex = selectedIndex;
    setMode(nextMode);
    setSelectedDateKey(toDateKey(dateInWeek(new Date(), nextMode, dayIndex)));
    setDeleteDialogVisible(false);
    setSelectedForDeletion([]);
    setEditing(false);
    setError('');
    setRetryable(false);
    setCarouselOffset(0);
    carouselRef.current?.scrollTo({ x: 0, animated: false });
  }

  function openDeleteDialog() {
    if (!selectedForDeletion.length) return;
    setDeleteDialogVisible(true);
  }

  function finishEditing() {
    setEditing(false);
    setSelectedForDeletion([]);
    setDeleteDialogVisible(false);
  }

  function toggleDeleteSelection(id) {
    setSelectedForDeletion(current => current.includes(id)
      ? current.filter(selectedId => selectedId !== id)
      : [...current, id]);
  }

  function toggleAllDeleteSelection() {
    const ids = activeMeals.map((meal, index) => getMenuItemId(meal, index));
    setSelectedForDeletion(current => current.length === ids.length ? [] : ids);
  }

  function confirmDelete() {
    if (!editable || !selectedForDeletion.length || !activePlan) return;
    setMenuForDate(selectedDateKey, removeMenuItems(activePlan, selectedForDeletion));
    setSelectedForDeletion([]);
    setDeleteDialogVisible(false);
  }

  async function generatePlan() {
    if (!editable || loading) return;
    if (profile?.mode === 'healthy' && profile.redFlags?.length) {
      setRetryable(false);
      setError('Có dấu hiệu cần được nhân viên y tế đánh giá. Ứng dụng không tạo thực đơn trong trường hợp này.');
      return;
    }
    if (profile?.mode === 'patient' && (!profile.medicalLimitsConfirmed || Object.keys(profile.hardLimits || {}).length === 0)) {
      setRetryable(false);
      setError('Hồ sơ cần có ít nhất một giới hạn dinh dưỡng đã đối chiếu với bác sĩ. Hãy cập nhật hồ sơ trước.');
      return;
    }

    const targetDateKey = selectedDateKey;
    const request = {
      contractVersion: 1,
      dietaryVariety: personalization?.dietaryVariety || 'balanced',
      preferences: (personalization?.foodPreferences || []).map(value => PREFERENCE_LABELS[value]).filter(Boolean).join('; ').slice(0, 200),
    };
    const signature = targetDateKey + ':' + JSON.stringify(request) + ':' + (profile?.updatedAt || '');
    if (planIntent.current?.signature !== signature) {
      planIntent.current = {
        signature,
        key: 'plan-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12),
      };
    }

    setLoading(true);
    setError('');
    setRetryable(false);
    try {
      const data = await api.createMyMealPlan(request, planIntent.current.key);
      if (isDisplayablePlan(data)) {
        setMenuForDate(targetDateKey, data);
        generatedPlan.current = data;
        if (targetDateKey === todayKey) onPlanGenerated?.(data);
        planIntent.current = null;
      } else if (data?.status === 'infeasible') {
        setError(data.infeasibility?.message || 'Chưa có thực đơn khả thi cho ngày này.');
      } else if (data?.status === 'unavailable') {
        setError(data.unavailability?.message || 'Dữ liệu hiện chưa đủ để tạo thực đơn.');
      } else {
        setError('API trả về trạng thái thực đơn không hợp lệ. Hãy thử lại.');
        setRetryable(true);
      }
    } catch (requestError) {
      setError(requestError?.message || 'Không kết nối được API.');
      setRetryable(true);
    } finally {
      setLoading(false);
    }
  }

  if (selectedMeal) {
    return <RecipeView meal={selectedMeal.meal} isSample={selectedMeal.isSample} onBack={() => setSelectedMeal(null)} />;
  }

  return (
    <>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Quay lại trang chủ" style={styles.headerBack} onPress={onBack}>
            <Text style={styles.headerBackText}>‹</Text>
          </TouchableOpacity>
          <Text accessibilityRole="header" style={styles.title}>Thực Đơn</Text>
          <WeekModeSelector mode={mode} onChange={changeMode} />
        </View>

        <View style={styles.weekHeading}>
          <Text style={styles.weekEyebrow}>{weekLabel}</Text>
          <Text style={styles.weekRange}>{weekRangeLabel(weekDates)}</Text>
        </View>
        <View
          testID="weekday-strip"
          accessibilityLabel="Chọn ngày trong tuần"
          style={styles.weekdays}
        >
          {weekDates.map((date, index) => {
            const key = toDateKey(date);
            const past = mode === 'current' && key < todayKey;
            return (
              <TouchableOpacity
                key={key}
                accessibilityRole="button"
                accessibilityLabel={accessibleDate(date) + (past ? ', đã qua, chỉ xem' : '')}
                accessibilityState={{ selected: key === selectedDateKey }}
                onPress={() => {
                  setSelectedDateKey(key);
                  setEditing(false);
                  setSelectedForDeletion([]);
                  setDeleteDialogVisible(false);
                  setError('');
                  setRetryable(false);
                  setCarouselOffset(0);
                  carouselRef.current?.scrollTo({ x: 0, animated: false });
                }}
                style={[styles.dayChip, key === selectedDateKey && styles.dayChipSelected, past && styles.dayChipPast]}
              >
                <Text style={[styles.dayChipName, key === selectedDateKey && styles.dayChipTextSelected]}>{WEEKDAY_SHORT[index]}</Text>
                <Text style={[styles.dayChipDate, key === selectedDateKey && styles.dayChipTextSelected]}>{date.getDate()}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.sectionHeading}>
          <View style={styles.sectionHeadingCopy}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Thực đơn trong ngày</Text>
            <Text style={styles.selectedDate}>{selectedDateLabel(selectedDate)}</Text>
          </View>
          {!editing ? (
            <>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Chỉnh sửa thực đơn"
                accessibilityState={{ disabled: !editable || !hasMeals }}
                disabled={!editable || !hasMeals}
                onPress={() => setEditing(true)}
                style={[styles.editButton, (!editable || !hasMeals) && styles.actionDisabled]}
              >
                <Text style={styles.editButtonText}>Chỉnh sửa</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Đi chợ"
                onPress={() => onOpenGrocery?.(activePlan?.savedPlan?.id)}
                style={styles.groceryButton}
              >
                <Text style={styles.groceryButtonText}>Đi chợ</Text>
              </TouchableOpacity>
            </>
          ) : null}
        </View>

        {!editable && <View style={styles.readOnlyNotice}><Text style={styles.readOnlyIcon}>⌑</Text><Text style={styles.readOnlyText}>Ngày đã qua — chỉ xem, không thể chỉnh sửa thực đơn.</Text></View>}
        {restoreError ? <Text accessibilityRole="alert" style={styles.error}>{restoreError}</Text> : null}
        {error ? (
          <View accessibilityRole="alert" style={styles.errorCard}>
            <Text style={styles.error}>{error}</Text>
            {retryable && editable && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Thử lại tạo thực đơn" onPress={generatePlan}><Text style={styles.retryText}>Thử lại</Text></TouchableOpacity>}
            {profile?.mode === 'patient' && <TouchableOpacity accessibilityRole="button" onPress={onOpenProfile}><Text style={styles.retryText}>Cập nhật hồ sơ</Text></TouchableOpacity>}
          </View>
        ) : null}

        {hasMeals ? (
          <>
            {isSample && <Text style={styles.sampleBadge}>Thực đơn mẫu minh họa</Text>}
            <ScrollView
              ref={carouselRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              decelerationRate="fast"
              snapToInterval={192}
              scrollEventThrottle={16}
              onLayout={event => setCarouselViewport(event.nativeEvent.layout.width)}
              onContentSizeChange={width => setCarouselContent(width)}
              onScroll={event => setCarouselOffset(event.nativeEvent.contentOffset.x)}
              contentContainerStyle={styles.mealCarousel}
            >
              {activeMeals.map((meal, index) => {
                const id = getMenuItemId(meal, index);
                return (
                  <MealCard
                    key={String(meal.id || meal.slot || index) + ':' + index}
                    meal={meal}
                    editing={editing}
                    checked={selectedForDeletion.includes(id)}
                    onToggleSelection={() => toggleDeleteSelection(id)}
                    onPress={() => setSelectedMeal({ meal, isSample })}
                  />
                );
              })}
            </ScrollView>
            <View accessibilityLabel="Tiến độ danh sách món ăn" accessibilityRole="progressbar" style={styles.carouselTrack}>
              <View style={[styles.carouselProgress, { width: (carouselProgress * 100) + '%' }]} />
            </View>
            {editing && (
              <View style={styles.editActions}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={'Xóa (' + selectedForDeletion.length + ')'}
                  accessibilityState={{ disabled: selectedForDeletion.length === 0 }}
                  disabled={selectedForDeletion.length === 0}
                  onPress={openDeleteDialog}
                  style={[styles.deleteButton, !selectedForDeletion.length && styles.actionDisabled]}
                >
                  <Text style={styles.deleteButtonText}>Xóa ({selectedForDeletion.length})</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Xác nhận chỉnh sửa" onPress={finishEditing} style={styles.confirmEditButton}>
                  <Text style={styles.confirmEditText}>Xác nhận</Text>
                </TouchableOpacity>
              </View>
            )}
            <NutritionTracker plan={activePlan} />
            {(isSample || activePlan?.limitations?.length > 0) && (
              <Text style={styles.disclaimer}>
                {isSample ? 'Số liệu minh họa, không được cá nhân hóa và không phải tư vấn dinh dưỡng.' : activePlan.limitations.join(' ')}
              </Text>
            )}
          </>
        ) : (
          <View style={styles.emptyState}>
            <View style={styles.emptyIllustration}><Text style={styles.emptyGlyph}>🍽️</Text></View>
            <Text accessibilityRole="header" style={styles.emptyHeading}>
              {menuExists ? 'Chưa có món trong thực đơn' : 'Chưa có thực đơn cho ngày này'}
            </Text>
            <Text style={styles.emptyText}>
              {editable
                ? 'Bạn có thể tạo thực đơn cho ngày đang chọn. Dị ứng và giới hạn dinh dưỡng đã lưu vẫn được áp dụng.'
                : 'Ngày này chưa có thực đơn được lưu.'}
            </Text>
            {!editable && <Text style={styles.readOnlyText}>Ngày đã qua — chế độ chỉ xem.</Text>}
            {editable && (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Tạo thực đơn cho ngày này"
                disabled={loading}
                onPress={generatePlan}
                style={[styles.primaryButton, loading && styles.actionDisabled]}
              >
                {loading ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.primaryButtonText}>Tạo thực đơn</Text>}
              </TouchableOpacity>
            )}
          </View>
        )}
        <Text style={styles.disclaimer}>Thông tin dinh dưỡng chỉ mang tính tham khảo, không thay thế tư vấn y tế.</Text>
      </ScrollView>

      <Modal visible={deleteDialogVisible} transparent animationType="fade" onRequestClose={() => setDeleteDialogVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View accessibilityViewIsModal style={styles.deleteDialog}>
            <Text accessibilityRole="header" style={styles.dialogTitle}>Xóa món khỏi thực đơn?</Text>
            <Text style={styles.dialogCopy}>Chọn những món bạn muốn bỏ khỏi ngày đang xem.</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Chọn tất cả món" onPress={toggleAllDeleteSelection} style={styles.selectAllButton}>
              <Text style={styles.selectAllText}>{selectedForDeletion.length === activeMeals.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}</Text>
            </TouchableOpacity>
            <ScrollView style={styles.deleteList} contentContainerStyle={styles.deleteListContent}>
              {activeMeals.map((meal, index) => {
                const id = getMenuItemId(meal, index);
                const checked = selectedForDeletion.includes(id);
                return (
                  <TouchableOpacity
                    key={id}
                    accessibilityRole="checkbox"
                    accessibilityLabel={(meal.slot || 'Bữa ăn') + ' · ' + meal.name}
                    accessibilityState={{ checked }}
                    onPress={() => toggleDeleteSelection(id)}
                    style={styles.deleteItem}
                  >
                    <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
                      {checked && <Text style={styles.checkboxCheck}>✓</Text>}
                    </View>
                    <View style={styles.deleteItemCopy}>
                      <Text style={styles.deleteItemName}>{meal.name}</Text>
                      <Text style={styles.deleteItemSlot}>{meal.slot || 'Bữa ăn'}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <View style={styles.dialogActions}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Hủy xóa món" onPress={() => setDeleteDialogVisible(false)} style={styles.cancelButton}>
                <Text style={styles.cancelButtonText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={selectedForDeletion.length ? 'Xóa ' + selectedForDeletion.length + ' món đã chọn' : 'Xóa món đã chọn'}
                accessibilityState={{ disabled: selectedForDeletion.length === 0 }}
                disabled={selectedForDeletion.length === 0}
                onPress={confirmDelete}
                style={[styles.confirmDeleteButton, !selectedForDeletion.length && styles.actionDisabled]}
              >
                <Text style={styles.confirmDeleteText}>Xóa món{selectedForDeletion.length ? ' (' + selectedForDeletion.length + ')' : ''}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.xxl, backgroundColor: colors.surface },
  header: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerBack: { width: 34, minHeight: 44, alignItems: 'flex-start', justifyContent: 'center' },
  headerBackText: { color: colors.primary, fontSize: 34, lineHeight: 38 },
  title: { position: 'absolute', left: 0, right: 0, color: colors.primary, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  weekSelector: { flexDirection: 'row', alignItems: 'center', width: 110, padding: 2, borderRadius: radius.pill, backgroundColor: colors.softBlue },
  weekOption: { flex: 1, minHeight: 28, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, paddingHorizontal: 2 },
  weekOptionSelected: { backgroundColor: colors.surface, shadowColor: '#1D2C49', shadowOpacity: 0.1, shadowRadius: 3, elevation: 1 },
  weekOptionText: { color: colors.text, fontSize: 10, fontWeight: '600' },
  weekOptionTextSelected: { color: colors.primaryDark, fontWeight: '800' },
  weekHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.xl, marginBottom: spacing.sm },
  weekEyebrow: { color: colors.muted, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  weekRange: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  weekdays: { width: '100%', flexDirection: 'row', gap: spacing.xs, paddingBottom: spacing.md },
  dayChip: { flex: 1, minWidth: 0, minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  dayChipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayChipPast: { opacity: 0.62 },
  dayChipName: { color: colors.muted, fontSize: 10, fontWeight: '700' },
  dayChipDate: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 2 },
  dayChipTextSelected: { color: colors.surface },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.sm, marginBottom: spacing.sm },
  sectionHeadingCopy: { flex: 1, minWidth: 0 },
  sectionTitle: { color: colors.text, fontSize: 15, lineHeight: 19, fontWeight: '800' },
  selectedDate: { color: colors.muted, fontSize: 12, marginTop: 2, textTransform: 'capitalize' },
  editButton: { minHeight: 38, paddingHorizontal: spacing.sm, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.softBlue },
  editButtonText: { color: colors.primaryDark, fontSize: 11, fontWeight: '800' },
  groceryButton: { minHeight: 38, paddingHorizontal: spacing.sm, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.primary },
  groceryButtonText: { color: colors.surface, fontSize: 11, fontWeight: '800' },
  deleteButton: { minWidth: 80, minHeight: 42, paddingHorizontal: spacing.md, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: '#F2C7C4', backgroundColor: '#FFF8F7' },
  deleteButtonText: { color: colors.danger, fontSize: 12, fontWeight: '800' },
  editActions: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.md },
  confirmEditButton: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.primary },
  confirmEditText: { color: colors.surface, fontSize: 13, fontWeight: '800' },
  actionDisabled: { opacity: 0.45 },
  readOnlyNotice: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.sm, backgroundColor: colors.canvas },
  readOnlyIcon: { color: colors.muted, fontSize: 17, fontWeight: '700' },
  readOnlyText: { flex: 1, color: colors.muted, fontSize: 12, lineHeight: 17 },
  sampleBadge: { alignSelf: 'flex-start', color: colors.primaryDark, backgroundColor: colors.softBlue, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.pill, fontSize: 11, fontWeight: '700', marginBottom: spacing.xs },
  mealCarousel: { gap: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.sm },
  mealCard: { position: 'relative', width: 180, minHeight: 220, alignItems: 'center', backgroundColor: colors.surface, paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, shadowColor: '#1D2C49', shadowOpacity: 0.12, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  mealCardEditing: { borderColor: colors.primary },
  mealCardContent: { width: '100%', flex: 1, alignItems: 'center' },
  mealCheckbox: { position: 'absolute', top: 8, right: 8, width: 23, height: 23, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.muted, borderRadius: 5, backgroundColor: colors.surface },
  mealPhoto: { width: 112, height: 112, alignItems: 'center', justifyContent: 'center', borderRadius: 56, backgroundColor: colors.canvas, marginBottom: spacing.sm },
  mealPhotoGlyph: { fontSize: 57 },
  mealSlot: { color: colors.text, fontSize: 14, fontWeight: '800', textAlign: 'center' },
  mealName: { minHeight: 36, color: colors.text, fontSize: 12, lineHeight: 17, fontWeight: '600', textAlign: 'center', marginTop: 2 },
  mealFacts: { alignSelf: 'stretch', gap: 2, marginTop: spacing.xs },
  mealFact: { color: colors.muted, fontSize: 10 },
  mealFactValue: { color: colors.text, fontWeight: '700' },
  carouselTrack: { width: '72%', height: 5, alignSelf: 'center', overflow: 'hidden', borderRadius: radius.pill, backgroundColor: '#DCE2EC', marginTop: 2, marginBottom: spacing.md },
  carouselProgress: { height: '100%', borderRadius: radius.pill, backgroundColor: '#65789E' },
  trackerCard: { minHeight: 332, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, shadowColor: '#1D2C49', shadowOpacity: 0.1, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  trackerTitle: { color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: spacing.sm },
  macroTitle: { color: colors.text, fontSize: 14, fontWeight: '800', marginTop: spacing.md, marginBottom: spacing.sm },
  metricRow: { marginBottom: spacing.sm },
  metricHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.xs },
  metricLabel: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  metricValue: { color: colors.text, fontSize: 10, fontWeight: '700' },
  progressTrack: { height: 13, borderRadius: radius.pill, backgroundColor: '#D8D8D8', overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.primary },
  trackerDisclaimer: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: spacing.xs },
  emptyState: { alignItems: 'center', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.xl, paddingVertical: spacing.xxl, marginTop: spacing.md, backgroundColor: colors.surface },
  emptyIllustration: { width: 74, height: 74, alignItems: 'center', justifyContent: 'center', borderRadius: 37, backgroundColor: colors.softBlue, marginBottom: spacing.md },
  emptyGlyph: { fontSize: 36 },
  emptyHeading: { color: colors.text, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: spacing.sm },
  primaryButton: { minHeight: 46, minWidth: 180, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: spacing.xl, marginTop: spacing.lg },
  primaryButtonText: { color: colors.surface, fontSize: 14, fontWeight: '800' },
  errorCard: { borderRadius: radius.sm, backgroundColor: '#FFF8F7', padding: spacing.md, marginBottom: spacing.sm },
  error: { color: colors.danger, fontSize: 13, lineHeight: 19, marginBottom: spacing.xs },
  retryText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800', paddingVertical: spacing.xs },
  disclaimer: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: spacing.md },
  modalBackdrop: { flex: 1, justifyContent: 'center', padding: spacing.lg, backgroundColor: 'rgba(20, 30, 48, 0.38)' },
  deleteDialog: { maxHeight: '82%', padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface },
  dialogTitle: { color: colors.text, fontSize: 18, lineHeight: 24, fontWeight: '800' },
  dialogCopy: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: spacing.xs },
  selectAllButton: { alignSelf: 'flex-start', minHeight: 38, justifyContent: 'center', marginTop: spacing.sm },
  selectAllText: { color: colors.primaryDark, fontSize: 13, fontWeight: '700' },
  deleteList: { flexGrow: 0, maxHeight: 300, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border },
  deleteListContent: { paddingVertical: spacing.xs },
  deleteItem: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs },
  checkbox: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.muted, borderRadius: 5, backgroundColor: colors.surface },
  checkboxChecked: { borderColor: colors.primary, backgroundColor: colors.primary },
  checkboxCheck: { color: colors.surface, fontSize: 15, lineHeight: 18, fontWeight: '800' },
  deleteItemCopy: { flex: 1 },
  deleteItemName: { color: colors.text, fontSize: 14, fontWeight: '700' },
  deleteItemSlot: { color: colors.muted, fontSize: 11, marginTop: 2 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.md },
  cancelButton: { minWidth: 78, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.softBlue },
  cancelButtonText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  confirmDeleteButton: { minWidth: 130, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.danger },
  confirmDeleteText: { color: colors.surface, fontSize: 13, fontWeight: '800' },
  recipeScreen: { flex: 1, backgroundColor: colors.surface },
  recipeContent: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxl },
  recipeHeader: { minHeight: 48, flexDirection: 'row', alignItems: 'center' },
  recipeBack: { width: 42, minHeight: 44, alignItems: 'flex-start', justifyContent: 'center' },
  recipeBackText: { color: colors.primary, fontSize: 34, lineHeight: 38 },
  recipeHeaderTitle: { flex: 1, color: colors.primary, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  recipeHeaderBalance: { width: 42 },
  recipeHero: { width: 190, height: 190, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', borderRadius: 95, backgroundColor: colors.canvas, marginTop: spacing.xl, shadowColor: '#1D2C49', shadowOpacity: 0.16, shadowRadius: 9, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
  recipeHeroGlyph: { fontSize: 104 },
  recipeFacts: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', gap: spacing.xs, marginTop: 52, marginBottom: spacing.lg },
  recipeFact: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  recipeFactIcon: { color: '#6D8FFF', fontSize: 21, fontWeight: '800' },
  recipeFactText: { color: colors.text, fontSize: 10, fontWeight: '600' },
  recipeSectionTitle: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: spacing.md, marginBottom: spacing.md },
  recipeIngredients: { gap: spacing.md, paddingBottom: spacing.xs },
  recipeIngredient: { width: 92, minHeight: 138, alignItems: 'center', justifyContent: 'flex-start' },
  ingredientIcon: { width: 90, height: 88, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, shadowColor: '#1D2C49', shadowOpacity: 0.1, shadowRadius: 3, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  ingredientGlyph: { fontSize: 44 },
  ingredientName: { color: colors.text, fontSize: 13, lineHeight: 17, fontWeight: '700', textAlign: 'center', marginTop: spacing.sm },
  ingredientAmount: { color: colors.muted, fontSize: 12, marginTop: spacing.xs },
  recipeEmptyIngredients: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  recipeDescription: { gap: spacing.sm },
  recipeDescriptionText: { color: colors.text, fontSize: 13, lineHeight: 19 },
  recipeDisclaimer: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: spacing.md },
});
