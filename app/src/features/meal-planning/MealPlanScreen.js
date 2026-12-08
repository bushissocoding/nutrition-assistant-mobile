
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import ScreenHeader from '../../shared/components/ScreenHeader';
import FoodCircleAvatar from './FoodCircleAvatar';
import { api } from '../../services/api';
import { getDailyMealBudgetVnd } from './meal-plan-budget.cjs';
import {
  AVOIDED_INGREDIENT_BY_ID,
  SPECIAL_DIET_BY_ID,
} from '../../../../shared/domain/personalization.cjs';
import { MEAL_PLANNER_ALGORITHM_VERSION } from '../../../../shared/domain/meal-planner-version.cjs';
import { colors, radius, spacing } from '../../theme/tokens';
import {
  dateInWeek,
  getMenuItemId,
  getMealDisplayItems,
  removeMealDisplayItems,
  getMealSignatures,
  getCoreMealSignatures,
  getMealDaysAroundDate,
  getMaximumVisibleWeekOffset,
  getWeekGenerationRequestKey,
  getWeekDates,
  getRecentMealDays,
  getRecentMealSignatures,
  getAdjacentMealSignatures,
  isDateEditable,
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
const SAMPLE_FOOD_MEDIA = Object.freeze({
  'reference-breakfast': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/22/screenshot_134.webp',
    imageCrop: { width: 495, height: 366, cx: 0.3781, cy: 0.4068, diameterW: 0.6521, safe: [0.0312, 0, 0.6937, 0.8136] },
  },
  'sample-egg': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2026/02/06/screenshot_336.webp',
    imageCrop: { width: 650, height: 571, cx: 0.4406, cy: 0.3369, diameterW: 0.5464, safe: [0.15, 0.0496, 0.5812, 0.5745] },
  },
  'sample-bread': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/22/screenshot_135.webp',
    imageCrop: { width: 589, height: 402, cx: 0.4344, cy: 0.4633, diameterW: 0.6874, safe: [0.0688, 0.055, 0.7313, 0.8165] },
  },
  'sample-tomato': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/17/screenshot_20.webp',
    imageCrop: { width: 873, height: 536, cx: 0.4781, cy: 0.4082, diameterW: 0.6521, safe: [0.1313, 0.0102, 0.6937, 0.7959] },
  },
  'reference-lunch': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/19/screenshot_35.webp',
    imageCrop: { width: 783, height: 548, cx: 0.4344, cy: 0.4688, diameterW: 0.7344, safe: [0.0437, 0.0536, 0.7812, 0.8304] },
  },
});
const WEEKDAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const MACRONUTRIENTS = [
  { key: 'proteinG', label: 'Chất đạm', unit: 'g', sampleMaximum: 60 },
  { key: 'fatG', label: 'Chất béo', unit: 'g', sampleMaximum: 60 },
  { key: 'fiberG', label: 'Chất xơ', unit: 'g', sampleMaximum: 35 },
  { key: 'carbohydrateG', label: 'Tinh bột', unit: 'g', sampleMaximum: 220 },
];
function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function isDisplayablePlan(plan) {
  return plan?.status === 'feasible'
    && plan.planFeasible === true
    && Array.isArray(plan.plan)
    && plan.plan.length > 0;
}

function personalizationFingerprint({ dietaryVariety, includeSnack, specialDiets, avoidedIngredients }) {
  return JSON.stringify({
    dietaryVariety,
    includeSnack,
    specialDiets: [...specialDiets].sort(),
    avoidedIngredients: [...avoidedIngredients].sort(),
  });
}

function isCurrentAlgorithmPlan(plan, currentPersonalizationFingerprint) {
  return isDisplayablePlan(plan)
    && plan.metadata?.algorithmVersion === MEAL_PLANNER_ALGORITHM_VERSION
    && plan.metadata?.personalizationFingerprint === currentPersonalizationFingerprint;
}

function isSavedMealPlan(plan, currentPersonalizationFingerprint) {
  return isCurrentAlgorithmPlan(plan, currentPersonalizationFingerprint)
    && typeof plan.savedPlan?.id === 'string'
}

function getCompleteDaySignature(menu) {
  const meals = getCoreMealSignatures(menu);
  return meals.length === 3 && new Set(meals.map(meal => meal.slot)).size === 3 ? { meals } : null;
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

function referencePriceText(summary) {
  if (!summary || !Number.isFinite(summary.lowVnd) || !Number.isFinite(summary.highVnd)) return '';
  const low = Math.round(summary.lowVnd).toLocaleString('vi-VN');
  const high = Math.round(summary.highVnd).toLocaleString('vi-VN');
  const budgetLabel = summary.budgetEligible
    ? 'midpoint dùng để xét ngân sách prototype'
    : 'không dùng để xét ngân sách';
  return `Ước tính theo nhóm: ${low}–${high} ₫ · ${budgetLabel}, không phải báo giá cửa hàng`;
}

function mealIllustration(meal) {
  const identity = (String(meal?.name || '') + ' ' + String(meal?.slot || '')).toLocaleLowerCase('vi-VN');
  if (/salad|rau|gỏi/.test(identity)) return 'salad';
  if (/trứng|egg|sáng|breakfast/.test(identity)) return 'egg';
  if (/cơm|rice|trưa|lunch/.test(identity)) return 'wheat';
  if (/cá|fish|hải sản/.test(identity)) return 'fish';
  return 'utensils';
}

function ingredientIllustration(portion) {
  const name = String(portion?.food || portion?.name || '').toLocaleLowerCase('vi-VN');
  if (/trứng|egg/.test(name)) return 'egg';
  if (/bánh mì|bread|wheat/.test(name)) return 'wheat';
  if (/cà chua|tomato/.test(name)) return 'salad';
  if (/cơm|gạo|rice/.test(name)) return 'wheat';
  if (/cá|fish/.test(name)) return 'fish';
  return 'soup';
}

function resolveIngredientMedia(item) {
  if (typeof item?.imageUrl === 'string' && item.imageUrl) {
    return { imageUrl: item.imageUrl, imageCrop: item.imageCrop || null };
  }
  const sample = item?.foodId ? SAMPLE_FOOD_MEDIA[item.foodId] : null;
  if (sample) return sample;
  return { imageUrl: null, imageCrop: null };
}

function resolveMealMedia(meal) {
  const portions = Array.isArray(meal?.portions) ? meal.portions : [];
  if (portions.length === 1) {
    const singlePortionMedia = resolveIngredientMedia(portions[0]);
    if (singlePortionMedia.imageUrl) return singlePortionMedia;
  }
  if (typeof meal?.imageUrl === 'string' && meal.imageUrl) {
    return { imageUrl: meal.imageUrl, imageCrop: meal.imageCrop || null };
  }
  const sample = meal?.id ? SAMPLE_FOOD_MEDIA[meal.id] : null;
  if (sample) return sample;
  for (const portion of portions) {
    const portionMedia = resolveIngredientMedia(portion);
    if (portionMedia.imageUrl) return portionMedia;
  }
  return { imageUrl: null, imageCrop: null };
}

function MealCard({ meal, onPress, editing, checked, onToggleSelection }) {
  const refPrice = referencePriceText(meal.referencePriceSummary);
  const media = resolveMealMedia(meal);
  return (
    <View style={[styles.mealCard, editing && styles.mealCardEditing]}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={'Xem công thức ' + meal.name}
        style={styles.mealCardContent}
        onPress={onPress}
        activeOpacity={0.86}
      >
        <FoodCircleAvatar
          size={112}
          imageUrl={media.imageUrl}
          imageCrop={media.imageCrop}
          fallbackIcon={mealIllustration(meal)}
          iconSize={38}
          style={styles.mealPhoto}
          testID={'meal-avatar-' + (meal.id || meal.slot || 'item')}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
        <Text style={styles.mealSlot} numberOfLines={1}>{meal.slot || 'Bữa ăn'}</Text>
        <Text style={styles.mealName} numberOfLines={2}>{meal.name}</Text>
        <View style={styles.mealFacts}>
          <Text style={styles.mealFact}>Calories <Text style={styles.mealFactValue}>{meal.nutrients?.energyKcal ?? '—'} kcal</Text></Text>
          <Text style={styles.mealFact}>Time <Text style={styles.mealFactValue}>{meal.preparationTimeMinutes || meal.cookTimeMinutes || '—'} phút</Text></Text>
        </View>
        {!!refPrice && <Text style={styles.mealFact}>{refPrice}</Text>}
      </TouchableOpacity>
      {editing && (
        <TouchableOpacity
          accessibilityRole="checkbox"
          accessibilityLabel={'Chọn món ' + (meal.slot || 'Bữa ăn') + ' · ' + meal.name}
          accessibilityState={{ checked }}
          onPress={onToggleSelection}
          style={[styles.mealCheckbox, checked && styles.checkboxChecked]}
        >
          {checked && <AppIcon name="check" size={15} color={colors.surface} />}
        </TouchableOpacity>
      )}
    </View>
  );
}

function MetricBar({ label, value, unit, maximum, accessibilityLabel }) {
  const valid = Number.isFinite(value) && value >= 0;
  const hasMaximum = Number.isFinite(maximum) && maximum > 0;
  const percent = valid && hasMaximum ? Math.min(100, Math.round((value / maximum) * 100)) : 0;
  const formattedValue = valid ? value + ' ' + unit : 'Chưa có dữ liệu';
  return (
    <View style={styles.metricRow}>
      <View style={styles.metricHeader}>
        <Text style={styles.metricLabel}>{label}</Text>
        <Text style={styles.metricValue}>{formattedValue}</Text>
      </View>
      {hasMaximum ? (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={accessibilityLabel}
          accessibilityValue={valid ? { min: 0, max: maximum, now: value } : { min: 0, max: maximum }}
          style={styles.progressTrack}
        >
          <View style={[styles.progressFill, { width: percent + '%' }]} />
        </View>
      ) : null}
    </View>
  );
}

function NutritionTracker({ plan, isSample }) {
  const totals = plan.dailyTotals || {};
  const energy = { key: 'energyKcal', label: 'Năng lượng', unit: 'kcal', sampleMaximum: 1400 };
  return (
    <View style={styles.trackerCard}>
      <Text accessibilityRole="header" style={styles.trackerTitle}>Tổng quan dinh dưỡng</Text>
      <MetricBar
        label={energy.label}
        value={totals[energy.key]}
        unit={energy.unit}
        maximum={isSample ? energy.sampleMaximum : plan.goals?.[energy.key]?.max}
        accessibilityLabel={'Tổng năng lượng, ' + (isSample ? 'mốc minh họa' : 'mốc từ API')}
      />
      <Text accessibilityRole="header" style={styles.macroTitle}>Dưỡng chất chính</Text>
      {MACRONUTRIENTS.map(item => (
        <MetricBar
          key={item.key}
          label={item.label}
          value={totals[item.key]}
          unit={item.unit}
          maximum={isSample ? item.sampleMaximum : plan.goals?.[item.key]?.max}
          accessibilityLabel={item.label + ', ' + (isSample ? 'mốc minh họa' : 'mốc từ API')}
        />
      ))}
    </View>
  );
}

function WeekModeSelector({ weekOffset, maxWeekOffset, disabled, onChange }) {
  return (
    <View accessibilityLabel="Điều hướng tuần" style={styles.weekSelector}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Tuần trước"
        accessibilityState={{ disabled: disabled || weekOffset === 0 }}
        disabled={disabled || weekOffset === 0}
        onPress={() => onChange(weekOffset - 1)}
        style={[styles.weekOption, (disabled || weekOffset === 0) && styles.actionDisabled]}
      >
        <AppIcon name="chevron-left" size={18} color={colors.primaryDark} />
      </TouchableOpacity>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Tuần sau"
        accessibilityState={{ disabled: disabled || weekOffset >= maxWeekOffset }}
        disabled={disabled || weekOffset >= maxWeekOffset}
        onPress={() => onChange(weekOffset + 1)}
        style={[styles.weekOption, (disabled || weekOffset >= maxWeekOffset) && styles.actionDisabled]}
      >
        <AppIcon name="chevron-right" size={18} color={colors.primaryDark} />
      </TouchableOpacity>
    </View>
  );
}

function RecipeView({ meal, onBack, isSample }) {
  const portions = Array.isArray(meal.portions) ? meal.portions : [];
  const ingredients = portions.flatMap(portion => Array.isArray(portion.recipeIngredients)
    ? portion.recipeIngredients
    : [portion]);
  const instructions = Array.isArray(meal.instructions) ? meal.instructions : [];
  const time = meal.preparationTimeMinutes || meal.cookTimeMinutes || '—';
  const energy = meal.nutrients?.energyKcal ?? '—';
  const refPrice = referencePriceText(meal.referencePriceSummary);
  const media = resolveMealMedia(meal);
  const description = instructions.length
    ? instructions
    : [meal.explanation || (isSample
      ? 'Món và định lượng chỉ minh họa cách trình bày.'
      : 'Chưa có mô tả cho món ăn này.')];

  return (
    <ScrollView style={styles.recipeScreen} contentContainerStyle={styles.recipeContent}>
      <ScreenHeader
        title="FOOD"
        onBack={onBack}
        backAccessibilityLabel="Quay lại lịch ăn"
      />
      <FoodCircleAvatar
        size={190}
        imageUrl={media.imageUrl}
        imageCrop={media.imageCrop}
        fallbackIcon={mealIllustration(meal)}
        iconSize={78}
        style={styles.recipeHero}
        testID="recipe-hero-avatar"
        accessible
        accessibilityLabel={'Hình minh họa ' + meal.name}
      />
      <View style={styles.recipeFacts}>
        <View style={styles.recipeFact}><AppIcon name="clock" size={16} color="#6D8FFF" /><Text style={styles.recipeFactText}>{time} phút</Text></View>
        <View style={styles.recipeFact}><AppIcon name="zap" size={16} color="#6D8FFF" /><Text style={styles.recipeFactText}>{energy} kcal</Text></View>
        <View style={styles.recipeFact}><AppIcon name="user-round" size={16} color="#6D8FFF" /><Text style={styles.recipeFactText}>1 phần</Text></View>
      </View>
      {!!refPrice && !isSample && <Text style={styles.recipeDisclaimer}>{refPrice}</Text>}
      <Text accessibilityRole="header" style={styles.recipeSectionTitle}>Nguyên liệu</Text>
      {ingredients.length ? (
        <View style={styles.recipeIngredients}>
          {ingredients.map((ingredient, index) => {
            const ingredientMedia = resolveIngredientMedia(ingredient);
            return (
              <View key={String(ingredient.foodId || ingredient.food || ingredient.name || index) + ':' + index} style={styles.recipeIngredient}>
                <View style={styles.ingredientIcon}>
                  <FoodCircleAvatar
                    size={36}
                    imageUrl={ingredientMedia.imageUrl}
                    imageCrop={ingredientMedia.imageCrop}
                    fallbackIcon={ingredientIllustration(ingredient)}
                    iconSize={20}
                    testID={'ingredient-avatar-' + (ingredient.foodId || index)}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                  />
                </View>
                <View style={styles.recipeIngredientDetails}>
                  <Text style={styles.ingredientName}>{ingredient.food || ingredient.name || 'Thực phẩm'}</Text>
                  <Text style={styles.ingredientAmount}>
                    {ingredient.amount ?? ingredient.grams ?? '—'} {ingredient.unit || 'g'}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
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
  initialPlan,
  weeklyMenus: weeklyMenusFromShell = EMPTY_WEEKLY_MENUS,
  onWeeklyMenusChange,
  onOpenGrocery,
  onBack,
}) {
  const today = new Date();
  const todayKey = toDateKey(today);
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDateKey, setSelectedDateKey] = useState(todayKey);
  const [weeklyMenus, setWeeklyMenus] = useState(() => {
    const menus = { ...(weeklyMenusFromShell || {}) };
    if (!hasOwn(menus, todayKey) && isDisplayablePlan(initialPlan) && !isPlanAlreadyScheduled(menus, initialPlan)) {
      menus[todayKey] = initialPlan;
    }
    for (const date of getWeekDates(today, 'current')) {
      const dateKey = toDateKey(date);
      if (!hasOwn(menus, dateKey)) menus[dateKey] = SAMPLE_PLAN;
    }
    return menus;
  });
  const [selectedMeal, setSelectedMeal] = useState(null);
  const [editing, setEditing] = useState(false);
  const [editDraftPlan, setEditDraftPlan] = useState(null);
  const [selectedForDeletion, setSelectedForDeletion] = useState([]);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [suggestionError, setSuggestionError] = useState('');
  const [regeneratingDay, setRegeneratingDay] = useState(false);
  const [menuHistoryLoaded, setMenuHistoryLoaded] = useState(false);
  const [generatingWeek, setGeneratingWeek] = useState(false);
  const [weekGenerationError, setWeekGenerationError] = useState('');
  const [weekGenerationSuccess, setWeekGenerationSuccess] = useState('');
  const [replacementSuccess, setReplacementSuccess] = useState('');
  const [weekRetryCount, setWeekRetryCount] = useState(0);
  const [monthlyBudgetVnd, setMonthlyBudgetVnd] = useState(null);
  const [dietaryVariety, setDietaryVariety] = useState('balanced');
  const [specialDiets, setSpecialDiets] = useState([]);
  const [avoidedIngredients, setAvoidedIngredients] = useState([]);
  const [includeSnack, setIncludeSnack] = useState(false);
  const [personalizationLoaded, setPersonalizationLoaded] = useState(false);
  const [budgetLoading, setBudgetLoading] = useState(true);
  const [budgetError, setBudgetError] = useState('');
  const [carouselOffset, setCarouselOffset] = useState(0);
  const [carouselViewport, setCarouselViewport] = useState(0);
  const [carouselContent, setCarouselContent] = useState(0);
  const carouselRef = useRef(null);
  const deletePlanIntentRef = useRef(null);
  const weekGenerationKeyRef = useRef(new Set());
  const previousMenusProp = useRef(weeklyMenusFromShell);

  useEffect(() => {
    if (weeklyMenusFromShell !== previousMenusProp.current) {
      previousMenusProp.current = weeklyMenusFromShell;
      setWeeklyMenus(weeklyMenusFromShell || {});
    }
  }, [weeklyMenusFromShell]);

  useEffect(() => {
    if (!isDisplayablePlan(initialPlan)) return;
    setWeeklyMenus(current => {
      if (current[todayKey] !== SAMPLE_PLAN || isPlanAlreadyScheduled(current, initialPlan)) return current;
      return { ...current, [todayKey]: initialPlan };
    });
  }, [initialPlan, todayKey]);

  useEffect(() => {
    onWeeklyMenusChange?.(weeklyMenus);
  }, [onWeeklyMenusChange, weeklyMenus]);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => api.getMyMealPlans({ limit: 50, offset: 0 }))
      .then(data => {
        if (!active) return;
        const maximumVisibleOffset = getMaximumVisibleWeekOffset(new Date());
        const visibleDates = new Set(Array.from({ length: maximumVisibleOffset + 1 }, (_value, offset) => getWeekDates(new Date(), offset))
          .flat()
          .map(toDateKey));
        const restoredByDate = new Map();
        let legacyToday = null;
        for (const item of Array.isArray(data?.items) ? data.items : []) {
          if (!isDisplayablePlan(item?.plan)) continue;
          const restored = {
            ...item.plan,
            savedPlan: {
              id: item.id,
              createdAt: item.createdAt,
              catalogVersion: item.catalogVersion,
              profileUpdatedAt: item.profileUpdatedAt,
            },
          };
          const scheduledDate = item.plan.metadata?.scheduledDate;
          if (visibleDates.has(scheduledDate) && !restoredByDate.has(scheduledDate)) restoredByDate.set(scheduledDate, restored);
          else if (!scheduledDate && !legacyToday) legacyToday = restored;
        }
        setWeeklyMenus(current => {
          let changed = false;
          const next = { ...current };
          for (const [dateKey, restored] of restoredByDate) {
            if (!isDisplayablePlan(next[dateKey]) || next[dateKey] === SAMPLE_PLAN) {
              next[dateKey] = restored;
              changed = true;
            }
          }
          if (!initialPlan && legacyToday && next[todayKey] === SAMPLE_PLAN && !isPlanAlreadyScheduled(next, legacyToday)) {
            next[todayKey] = legacyToday;
            changed = true;
          }
          return changed ? next : current;
        });
      })
      .catch(requestError => {
        if (active) setRestoreError(requestError?.message || 'Không tải được thực đơn đã lưu.');
      })
      .finally(() => {
        if (active) setMenuHistoryLoaded(true);
      });
    return () => { active = false; };
  }, [initialPlan, todayKey]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => api.getMyPersonalization()).then(result => {
      if (!active) return;
      const preferences = result?.preferences;
      if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) {
        throw new Error('API chưa trả về lựa chọn cá nhân hóa hợp lệ.');
      }
      setMonthlyBudgetVnd(Number.isSafeInteger(preferences.monthlyBudgetVnd) ? preferences.monthlyBudgetVnd : null);
      setDietaryVariety(['simple', 'balanced', 'varied'].includes(preferences.dietaryVariety) ? preferences.dietaryVariety : 'balanced');
      setSpecialDiets(Array.isArray(preferences.specialDiets) ? preferences.specialDiets : []);
      setAvoidedIngredients(Array.isArray(preferences.avoidedIngredients) ? preferences.avoidedIngredients : []);
      setIncludeSnack(preferences.includeSnack === true);
      setPersonalizationLoaded(true);
    }).catch(error => {
      if (active) setBudgetError(error?.message || 'Không tải được ngân sách cá nhân hóa. Thực đơn chưa áp dụng ngân sách.');
    }).finally(() => {
      if (active) setBudgetLoading(false);
    });
    return () => { active = false; };
  }, []);

  const weekDates = useMemo(() => getWeekDates(new Date(), weekOffset), [weekOffset, todayKey]);
  const maxWeekOffset = useMemo(() => getMaximumVisibleWeekOffset(new Date()), [todayKey]);
  const selectedDate = weekDates.find(date => toDateKey(date) === selectedDateKey)
    || new Date(selectedDateKey + 'T00:00:00');
  const selectedIndex = weekdayIndex(selectedDate);
  const editable = isDateEditable(weekOffset, selectedDate, today);
  const currentPersonalizationFingerprint = personalizationFingerprint({
    dietaryVariety,
    includeSnack,
    specialDiets,
    avoidedIngredients,
  });
  const currentPlan = isCurrentAlgorithmPlan(weeklyMenus[selectedDateKey], currentPersonalizationFingerprint) ? weeklyMenus[selectedDateKey] : null;
  const activePlan = (editing && editDraftPlan) || currentPlan || SAMPLE_PLAN;
  const activeMeals = Array.isArray(activePlan?.plan) ? activePlan.plan : [];
  const isSample = activePlan === SAMPLE_PLAN;
  const activeMealItems = isSample
    ? activeMeals.map((meal, index) => ({ id: getMenuItemId(meal, index), meal }))
    : getMealDisplayItems(activeMeals);
  const hasMeals = activeMeals.length > 0;
  const canEdit = editable && hasMeals && !isSample && menuHistoryLoaded && personalizationLoaded && !budgetLoading && !generatingWeek;
  const carouselMax = Math.max(0, carouselContent - carouselViewport);
  const carouselProgress = carouselMax === 0 ? 1 : Math.min(1, (carouselOffset + carouselViewport) / carouselContent);
  const weekLabel = weekOffset === 0 ? 'TUẦN NÀY' : weekOffset === 1 ? 'TUẦN SAU' : `SAU ${weekOffset} TUẦN`;
  const dailyBudgetVnd = getDailyMealBudgetVnd(monthlyBudgetVnd, selectedDate);
  const generationOffsets = Array.from({ length: maxWeekOffset + 1 }, (_value, offset) => offset);
  const firstMissingWeekOffset = generationOffsets.find(offset => !getWeekDates(new Date(), offset)
    .every(date => isSavedMealPlan(weeklyMenus[toDateKey(date)], currentPersonalizationFingerprint)));
  const firstMissingWeekStart = firstMissingWeekOffset === undefined
    ? null
    : toDateKey(getWeekDates(new Date(), firstMissingWeekOffset)[0]);

  useEffect(() => {
    if (!menuHistoryLoaded || budgetLoading || !personalizationLoaded) return;
    if (firstMissingWeekOffset === undefined) return;
    if (generatingWeek || weekGenerationKeyRef.current.has(firstMissingWeekStart)) return;

    setGeneratingWeek(true);
    setWeekGenerationError('');
    setWeekGenerationSuccess('');
    const menusForGeneration = { ...weeklyMenus };
    const generateMissingWeeks = async () => {
      for (let offset = firstMissingWeekOffset; offset <= maxWeekOffset; offset += 1) {
        const dates = getWeekDates(new Date(), offset);
        if (dates.every(date => isSavedMealPlan(menusForGeneration[toDateKey(date)], currentPersonalizationFingerprint))) continue;

        const weekStart = toDateKey(dates[0]);
        if (weekGenerationKeyRef.current.has(weekStart)) break;
        weekGenerationKeyRef.current.add(weekStart);
        const dailyBudget = getDailyMealBudgetVnd(monthlyBudgetVnd, dates[0]);
        const payload = {
          contractVersion: 1,
          dietaryVariety,
          weekStart,
          recentDays: getRecentMealDays(menusForGeneration, weekStart, 13),
          ...(dailyBudget === null ? {} : { budgetVnd: dailyBudget }),
          ...(specialDiets.length ? { specialDiets } : {}),
          ...(avoidedIngredients.length ? { avoidedIngredients } : {}),
          includeSnack,
        };
        const requestKey = getWeekGenerationRequestKey(MEAL_PLANNER_ALGORITHM_VERSION, payload);
        const result = await api.createMyMealPlanWeek(payload, requestKey);
        const proposedDays = result?.status === 'feasible' ? result.days : result?.completedDays;
        const expectedDates = new Set(dates.map(toDateKey));
        const savedByDate = new Map((Array.isArray(proposedDays) ? proposedDays : [])
          .filter(day => expectedDates.has(day?.date) && isSavedMealPlan(day, currentPersonalizationFingerprint))
          .map(day => [day.date, day]));
        const savedDays = [...savedByDate.values()];
        if (savedDays.length) {
          const newDays = savedDays.filter(day => !isSavedMealPlan(menusForGeneration[day.date], currentPersonalizationFingerprint));
          Object.assign(menusForGeneration, Object.fromEntries(savedDays.map(day => [
            day.date,
            isSavedMealPlan(menusForGeneration[day.date], currentPersonalizationFingerprint) ? menusForGeneration[day.date] : day,
          ])));
          setWeeklyMenus(current => ({
            ...current,
            ...Object.fromEntries(newDays
              .filter(day => !isSavedMealPlan(current[day.date], currentPersonalizationFingerprint))
              .map(day => [day.date, day])),
          }));
        }
        if (result?.status !== 'feasible' || savedDays.length !== 7) {
          throw new Error(result?.unavailability?.message
            || result?.infeasibility?.message
            || result?.error
            || `Chưa thể tạo đủ thực đơn cho tuần bắt đầu ${weekStart}. Bạn có thể thử lại.`);
        }
      }
    };

    Promise.resolve()
      .then(generateMissingWeeks)
      .then(() => {
        setWeekGenerationSuccess('Đã tạo và lưu đề xuất cho các tuần có thể xem.');
        setWeekGenerationError('');
      })
      .catch(error => {
        setWeekGenerationError(error?.message || 'Không thể tạo đề xuất cho các tuần này. Hãy thử lại.');
      })
      .finally(() => setGeneratingWeek(false));
  }, [
    budgetLoading,
    dietaryVariety,
    specialDiets,
    avoidedIngredients,
    includeSnack,
    personalizationLoaded,
    currentPersonalizationFingerprint,
    firstMissingWeekOffset,
    firstMissingWeekStart,
    generatingWeek,
    menuHistoryLoaded,
    monthlyBudgetVnd,
    maxWeekOffset,
    weekRetryCount,
    weeklyMenus,
  ]);

  function setMenuForDate(dateKey, menu) {
    setWeeklyMenus(current => ({ ...current, [dateKey]: menu }));
  }

  function changeMode(nextWeekOffset) {
    if (nextWeekOffset < 0 || nextWeekOffset > maxWeekOffset || nextWeekOffset === weekOffset) return;
    const dayIndex = selectedIndex;
    setWeekOffset(nextWeekOffset);
    setSelectedDateKey(toDateKey(dateInWeek(new Date(), nextWeekOffset, dayIndex)));
    cancelEditing();
    setWeekGenerationError('');
    setWeekGenerationSuccess('');
    setReplacementSuccess('');
    setCarouselOffset(0);
    carouselRef.current?.scrollTo({ x: 0, animated: false });
  }

  function openDeleteDialog() {
    if (!selectedForDeletion.length) return;
    setDeleteDialogVisible(true);
  }

  function startEditing() {
    if (!canEdit) return;
    setEditDraftPlan(activePlan);
    setSuggestionError('');
    setReplacementSuccess('');
    setEditing(true);
  }

  function cancelEditing() {
    setEditing(false);
    setEditDraftPlan(null);
    setSelectedForDeletion([]);
    setDeleteDialogVisible(false);
    setSuggestionError('');
    setReplacementSuccess('');
    deletePlanIntentRef.current = null;
  }

  function confirmEditing() {
    if (!editable || !editDraftPlan) return;
    setMenuForDate(selectedDateKey, editDraftPlan);
    cancelEditing();
  }

  function toggleDeleteSelection(id) {
    setSuggestionError('');
    setReplacementSuccess('');
    deletePlanIntentRef.current = null;
    setSelectedForDeletion(current => current.includes(id)
      ? current.filter(selectedId => selectedId !== id)
      : [...current, id]);
  }

  function toggleAllDeleteSelection() {
    setSuggestionError('');
    setReplacementSuccess('');
    deletePlanIntentRef.current = null;
    const ids = getMealDisplayItems(activeMeals).map(item => item.id);
    setSelectedForDeletion(current => current.length === ids.length ? [] : ids);
  }

  async function confirmDelete() {
    if (!editable || !selectedForDeletion.length || !editDraftPlan || regeneratingDay) return;
    const selectedIds = new Set(selectedForDeletion);
    const deletedMeals = getMealDisplayItems(editDraftPlan.plan)
      .filter(item => selectedIds.has(item.id))
      .map(item => item.meal);
    const retainedMeals = removeMealDisplayItems(editDraftPlan.plan, selectedIds);
    const deletedMealSignatures = getMealSignatures({ plan: deletedMeals });
    const previouslyExcluded = Array.isArray(editDraftPlan.metadata?.excludedMealSignatures)
      ? editDraftPlan.metadata.excludedMealSignatures
      : [];
    const excludedByKey = new Map([...previouslyExcluded, ...deletedMealSignatures].map(signature => {
      const foodIds = [...new Set(signature.foodIds)].sort();
      return [`${signature.slot}:${foodIds.join(',')}`, { slot: signature.slot, foodIds }];
    }));
    const excludedMealSignatures = [...excludedByKey.values()];
    const recentDaySignatures = getMealDaysAroundDate(weeklyMenus, selectedDate, 13)
      .map(day => day.meals)
      .filter(meals => meals.length === 3 && new Set(meals.map(meal => meal.slot)).size === 3)
      .map(meals => ({ meals }));
    const sameDaySignature = getCompleteDaySignature(editDraftPlan);
    if (sameDaySignature) recentDaySignatures.push(sameDaySignature);
    const payload = {
      contractVersion: 1,
      dietaryVariety,
      scheduledDate: selectedDateKey,
      recentMealSignatures: [
        ...getAdjacentMealSignatures(weeklyMenus, selectedDate),
        ...deletedMealSignatures,
      ],
      recentDaySignatures,
      fixedMeals: retainedMeals.map(meal => ({
        slot: meal.slot,
        portions: meal.portions.map(({ foodId, grams }) => ({ foodId, grams })),
      })),
      excludedMealSignatures,
      ...(dailyBudgetVnd === null ? {} : { budgetVnd: dailyBudgetVnd }),
      ...(specialDiets.length ? { specialDiets } : {}),
      ...(avoidedIngredients.length ? { avoidedIngredients } : {}),
      includeSnack,
    };
    if (!deletePlanIntentRef.current) {
      deletePlanIntentRef.current = {
        payload,
        idempotencyKey: `meal-day-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`,
      };
    }
    const intent = deletePlanIntentRef.current;
    setRegeneratingDay(true);
    setSuggestionError('');
    try {
      const saved = await api.createMyMealPlan(intent.payload, intent.idempotencyKey);
      if (!isDisplayablePlan(saved) || typeof saved.savedPlan?.id !== 'string') {
        setSuggestionError(saved?.unavailability?.message || saved?.infeasibility?.message || saved?.error || 'Chưa tạo được thực đơn mới cho ngày này.');
        setDeleteDialogVisible(false);
        return;
      }
      setMenuForDate(selectedDateKey, saved);
      deletePlanIntentRef.current = null;
      setEditing(false);
      setEditDraftPlan(null);
      setSelectedForDeletion([]);
      setDeleteDialogVisible(false);
      setSuggestionError('');
      setReplacementSuccess(saved.metadata?.replacementMode === 'full-day-fallback'
        ? 'Không thể giữ nguyên các món còn lại nên đã lập lại cả ngày; món đã xóa vẫn được loại trừ.'
        : 'Đã thay món và giữ nguyên các món còn lại cho ngày đã chọn.');
      setCarouselOffset(0);
      carouselRef.current?.scrollTo({ x: 0, animated: false });
    } catch (error) {
      setSuggestionError(error?.message || 'Không thể lập lại thực đơn cho ngày này. Hãy thử lại.');
      setDeleteDialogVisible(false);
    } finally {
      setRegeneratingDay(false);
    }
  }

  if (selectedMeal) {
    return <RecipeView meal={selectedMeal.meal} isSample={selectedMeal.isSample} onBack={() => setSelectedMeal(null)} />;
  }

  return (
    <>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <ScreenHeader
          title="Thực Đơn"
          onBack={onBack}
          backAccessibilityLabel="Quay lại trang chủ"
          titlePointerEvents="none"
          right={<WeekModeSelector weekOffset={weekOffset} maxWeekOffset={maxWeekOffset} disabled={generatingWeek} onChange={changeMode} />}
        />

        <View style={styles.weekHeading}>
          <Text style={styles.weekEyebrow}>{weekLabel}</Text>
          <Text style={styles.weekRange}>{weekRangeLabel(weekDates)}</Text>
        </View>
        {profile?.hospitalDietCode ? <View style={styles.readOnlyNotice}><Text style={styles.readOnlyText}>Mã tham khảo hồ sơ: {profile.hospitalDietCode} · Không phải chỉ định; giới hạn cứng và điều kiện an toàn vẫn được áp dụng.</Text></View> : null}
        {specialDiets.length || avoidedIngredients.length ? (
          <View style={styles.readOnlyNotice}>
            <Text style={styles.readOnlyText}>
              Cá nhân hóa: {specialDiets.map(id => SPECIAL_DIET_BY_ID[id]?.title || id).join(', ')}
              {specialDiets.length && avoidedIngredients.length ? ' · ' : ''}
              {avoidedIngredients.length ? `Ưu tiên tránh: ${avoidedIngredients.map(id => AVOIDED_INGREDIENT_BY_ID[id]?.label || id).join(', ')}` : ''}
            </Text>
          </View>
        ) : null}
        <View
          testID="weekday-strip"
          accessibilityLabel="Chọn ngày trong tuần"
          style={styles.weekdays}
        >
          {weekDates.map((date, index) => {
            const key = toDateKey(date);
            const past = weekOffset === 0 && key < todayKey;
            return (
              <TouchableOpacity
                key={key}
                accessibilityRole="button"
                accessibilityLabel={accessibleDate(date) + (past ? ', đã qua, chỉ xem' : '')}
                accessibilityState={{ selected: key === selectedDateKey }}
                onPress={() => {
                  setSelectedDateKey(key);
                  cancelEditing();
                  setReplacementSuccess('');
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
                accessibilityState={{ disabled: !canEdit }}
                disabled={!canEdit}
                onPress={startEditing}
                style={[styles.editButton, !canEdit && styles.actionDisabled]}
              >
                <Text style={styles.editButtonText}>Chỉnh sửa</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Đi chợ"
                onPress={() => onOpenGrocery?.(activePlan?.savedPlan?.id, { openedFromPlanner: true, isSamplePlan: isSample })}
                style={styles.groceryButton}
              >
                <Text style={styles.groceryButtonText}>Đi chợ</Text>
              </TouchableOpacity>
            </>
          ) : null}
        </View>

        {!editable && <View style={styles.readOnlyNotice}><AppIcon name="calendar-clock" size={17} color={colors.muted} /><Text style={styles.readOnlyText}>Ngày đã qua — chỉ xem, không thể chỉnh sửa thực đơn.</Text></View>}
        {restoreError ? <Text accessibilityRole="alert" style={styles.error}>{restoreError}</Text> : null}
        {budgetError ? <Text accessibilityRole="alert" style={styles.error}>{budgetError}</Text> : null}
        {weekGenerationSuccess ? <Text accessibilityLiveRegion="polite" style={styles.success}>{weekGenerationSuccess}</Text> : null}
        {replacementSuccess ? <Text accessibilityLiveRegion="polite" style={styles.success}>{replacementSuccess}</Text> : null}
        {weekGenerationError ? <Text accessibilityRole="alert" style={styles.error}>{weekGenerationError}</Text> : null}
        {suggestionError ? <Text accessibilityRole="alert" style={styles.error}>{suggestionError}</Text> : null}

        {generatingWeek ? (
          <View style={styles.createPlanPanel} accessibilityLiveRegion="polite">
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.disclaimer}>Đang chuẩn bị các tuần đến hạn xem. Các giới hạn hồ sơ và ngân sách được giữ nguyên.</Text>
          </View>
        ) : null}

        {!generatingWeek && isSample ? (
          <View style={styles.createPlanPanel}>
            <Text style={styles.disclaimer}>Thực đơn đang xem chỉ là minh họa trên thiết bị; hệ thống sẽ tự tạo và lưu đề xuất khi tuần có thể xem.</Text>
            {dailyBudgetVnd !== null ? <Text style={styles.dailyBudget}>Ngân sách thực đơn mỗi ngày: ~{dailyBudgetVnd.toLocaleString('vi-VN')} đồng</Text> : null}
            <Text style={styles.disclaimer}>Dữ liệu dị ứng của bản demo là dữ liệu tổng hợp, không dựa trên nhãn hoặc kiểm nghiệm thực tế và không bảo đảm tránh nhiễm chéo. Không dùng thực đơn này để quyết định ăn uống.</Text>
          </View>
        ) : null}

        {!generatingWeek && weekGenerationError ? (
          <View style={styles.createPlanPanel}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Thử lại đề xuất các tuần còn thiếu"
              onPress={() => {
                if (firstMissingWeekStart) weekGenerationKeyRef.current.delete(firstMissingWeekStart);
                setWeekGenerationError('');
                setWeekRetryCount(count => count + 1);
              }}
              style={styles.createPlanButton}
            >
              <Text style={styles.createPlanButtonText}>Thử lại đề xuất các tuần còn thiếu</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {hasMeals ? (
          <>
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
              {activeMealItems.map(({ id, meal }) => {
                return (
                  <MealCard
                    key={id}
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
              <View testID="edit-actions" style={styles.editActions}>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Quay lại, hủy thay đổi" onPress={cancelEditing} style={styles.cancelEditButton}>
                  <Text style={styles.cancelEditText}>Quay lại</Text>
                </TouchableOpacity>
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
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Xác nhận thực đơn" onPress={confirmEditing} style={styles.confirmEditButton}>
                  <Text style={styles.confirmEditText}>Xác nhận thực đơn</Text>
                </TouchableOpacity>
              </View>
            )}
            <NutritionTracker plan={activePlan} isSample={isSample} />
            {!isSample && activePlan?.limitations?.length > 0 && (
              <Text style={styles.disclaimer}>
                {activePlan.limitations.join(' ')}
              </Text>
            )}
          </>
        ) : (
          <View style={styles.emptyState}>
            <View style={styles.emptyIllustration}><AppIcon name="utensils" size={34} color={colors.primary} /></View>
            <Text accessibilityRole="header" style={styles.emptyHeading}>Bạn chưa có món trong ngày này</Text>
            <Text style={styles.emptyText}>
              {editing ? 'Bạn đã bỏ hết món. Nhấn Xác nhận để kết thúc chỉnh sửa.' : 'Thực đơn ngày này hiện chưa có món.'}
            </Text>
            {!editable && <Text style={styles.readOnlyText}>Ngày đã qua — chế độ chỉ xem.</Text>}
            {editing && (
              <View testID="edit-actions" style={[styles.editActions, styles.emptyEditActions]}>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Quay lại, hủy thay đổi" onPress={cancelEditing} style={styles.cancelEditButton}>
                  <Text style={styles.cancelEditText}>Quay lại</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Xóa (0)" accessibilityState={{ disabled: true }} disabled style={[styles.deleteButton, styles.actionDisabled]}>
                  <Text style={styles.deleteButtonText}>Xóa (0)</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Xác nhận thực đơn" onPress={confirmEditing} style={styles.confirmEditButton}>
                  <Text style={styles.confirmEditText}>Xác nhận thực đơn</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}
      </ScrollView>

      <Modal visible={deleteDialogVisible} transparent animationType="fade" onRequestClose={() => setDeleteDialogVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View accessibilityViewIsModal style={styles.deleteDialog}>
            <Text accessibilityRole="header" style={styles.dialogTitle}>Lập lại thực đơn ngày này?</Text>
            <Text style={styles.dialogCopy}>Chọn món muốn bỏ. Sau khi xác nhận, bộ lập thực đơn sẽ tạo và lưu đề xuất mới cho ngày đang xem.</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Chọn tất cả món" onPress={toggleAllDeleteSelection} style={styles.selectAllButton}>
              <Text style={styles.selectAllText}>{selectedForDeletion.length === activeMealItems.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}</Text>
            </TouchableOpacity>
            <ScrollView style={styles.deleteList} contentContainerStyle={styles.deleteListContent}>
              {activeMealItems.map(({ id, meal }) => {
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
                      {checked && <AppIcon name="check" size={15} color={colors.surface} />}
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
                accessibilityLabel="Lập lại thực đơn ngày này"
                accessibilityState={{ disabled: selectedForDeletion.length === 0 || regeneratingDay }}
                disabled={selectedForDeletion.length === 0 || regeneratingDay}
                onPress={confirmDelete}
                style={[styles.confirmDeleteButton, (!selectedForDeletion.length || regeneratingDay) && styles.actionDisabled]}
              >
                {regeneratingDay ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.confirmDeleteText}>Lập lại ngày này</Text>}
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
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxl, backgroundColor: colors.surface },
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
  createPlanPanel: { gap: spacing.xs, marginBottom: spacing.sm },
  dailyBudget: { color: colors.primaryDark, fontSize: 12, fontWeight: '700' },
  createPlanButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: colors.softBlue },
  createPlanButtonText: { color: colors.primary, fontWeight: '700' },
  sectionHeadingCopy: { flex: 1, minWidth: 0 },
  sectionTitle: { color: colors.text, fontSize: 15, lineHeight: 19, fontWeight: '800' },
  selectedDate: { color: colors.muted, fontSize: 12, marginTop: 2, textTransform: 'capitalize' },
  editButton: { minHeight: 38, paddingHorizontal: spacing.sm, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.softBlue },
  editButtonText: { color: colors.primaryDark, fontSize: 11, fontWeight: '800' },
  groceryButton: { minHeight: 38, paddingHorizontal: spacing.sm, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.primary },
  groceryButtonText: { color: colors.surface, fontSize: 11, fontWeight: '800' },
  deleteButton: { flex: 1, minWidth: 0, minHeight: 42, paddingHorizontal: spacing.xs, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: '#F2C7C4', backgroundColor: '#FFF8F7' },
  deleteButtonText: { color: colors.danger, fontSize: 12, fontWeight: '800' },
  editActions: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.xs, marginBottom: spacing.md },
  emptyEditActions: { marginTop: spacing.md, marginBottom: 0 },
  cancelEditButton: { flex: 1, minWidth: 0, minHeight: 42, paddingHorizontal: spacing.xs, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.softBlue },
  cancelEditText: { color: colors.primaryDark, fontSize: 11, fontWeight: '800' },
  confirmEditButton: { flex: 1, minWidth: 0, minHeight: 42, paddingHorizontal: spacing.xs, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.primary },
  confirmEditText: { color: colors.surface, fontSize: 11, lineHeight: 14, fontWeight: '800', textAlign: 'center' },
  actionDisabled: { opacity: 0.45 },
  readOnlyNotice: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.sm, backgroundColor: colors.canvas },
  readOnlyText: { flex: 1, color: colors.muted, fontSize: 12, lineHeight: 17 },
  mealCarousel: { gap: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.sm },
  mealCard: { position: 'relative', width: 180, minHeight: 220, alignItems: 'center', backgroundColor: colors.surface, paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, shadowColor: '#1D2C49', shadowOpacity: 0.12, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  mealCardEditing: { borderColor: colors.primary },
  mealCardContent: { width: '100%', flex: 1, alignItems: 'center' },
  mealCheckbox: { position: 'absolute', top: 8, right: 8, width: 23, height: 23, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.muted, borderRadius: 5, backgroundColor: colors.surface },
  mealPhoto: { width: 112, height: 112, alignItems: 'center', justifyContent: 'center', borderRadius: 56, backgroundColor: colors.canvas, marginBottom: spacing.sm },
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
  emptyState: { alignItems: 'center', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.xl, paddingVertical: spacing.xxl, marginTop: spacing.md, backgroundColor: colors.surface },
  emptyIllustration: { width: 74, height: 74, alignItems: 'center', justifyContent: 'center', borderRadius: 37, backgroundColor: colors.softBlue, marginBottom: spacing.md },
  emptyHeading: { color: colors.text, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: spacing.sm },
  error: { color: colors.danger, fontSize: 13, lineHeight: 19, marginBottom: spacing.xs },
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
  recipeHeaderTitle: { flex: 1, color: colors.primary, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  recipeHeaderBalance: { width: 42 },
  recipeHero: { width: 190, height: 190, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', borderRadius: 95, backgroundColor: colors.canvas, marginTop: spacing.xl, shadowColor: '#1D2C49', shadowOpacity: 0.16, shadowRadius: 9, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
  recipeFacts: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', gap: spacing.xs, marginTop: 52, marginBottom: spacing.lg },
  recipeFact: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  recipeFactText: { color: colors.text, fontSize: 10, fontWeight: '600' },
  recipeSectionTitle: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: spacing.md, marginBottom: spacing.md },
  recipeIngredients: { gap: spacing.sm, paddingBottom: spacing.xs },
  recipeIngredient: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.sm, borderRadius: radius.sm, backgroundColor: colors.canvas },
  ingredientIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  recipeIngredientDetails: { flex: 1 },
  ingredientName: { color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  ingredientAmount: { color: colors.muted, fontSize: 12, marginTop: spacing.xs },
  recipeEmptyIngredients: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  recipeDescription: { gap: spacing.sm },
  recipeDescriptionText: { color: colors.text, fontSize: 13, lineHeight: 19 },
  recipeDisclaimer: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: spacing.md },
});
