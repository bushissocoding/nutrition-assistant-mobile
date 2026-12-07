
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import ScreenHeader from '../../shared/components/ScreenHeader';
import FoodCircleAvatar from './FoodCircleAvatar';
import { api } from '../../services/api';
import { getDailyMealBudgetVnd } from './meal-plan-budget.cjs';
import { colors, radius, spacing } from '../../theme/tokens';
import {
  dateInWeek,
  getMenuItemId,
  getWeekDates,
  isDateEditable,
  replaceMenuItemsWithSuggestions,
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

const SUGGESTED_MEALS_BY_SLOT = {
  'Bữa sáng': [
    {
      id: 'suggestion-breakfast-oatmeal',
      slot: 'Bữa sáng',
      name: 'Yến mạch chuối',
      preparationTimeMinutes: 10,
      instructions: ['Nấu yến mạch mềm rồi dùng cùng chuối cắt lát.'],
      portions: [
        { foodId: 'sample-oats', food: 'Yến mạch', grams: 40 },
        { foodId: 'sample-banana', food: 'Chuối', grams: 60 },
      ],
      nutrients: { energyKcal: 320, proteinG: 8, carbohydrateG: 55, fatG: 7, fiberG: 6 },
    },
    {
      id: 'suggestion-breakfast-yogurt',
      slot: 'Bữa sáng',
      name: 'Sữa chua trái cây',
      preparationTimeMinutes: 5,
      instructions: ['Dùng sữa chua cùng phần trái cây đã chuẩn bị.'],
      portions: [
        { foodId: 'sample-yogurt', food: 'Sữa chua', grams: 100 },
        { foodId: 'sample-fruit', food: 'Trái cây', grams: 80 },
      ],
      nutrients: { energyKcal: 280, proteinG: 10, carbohydrateG: 38, fatG: 8, fiberG: 4 },
    },
  ],
  'Bữa trưa': [
    {
      id: 'suggestion-lunch-tofu',
      slot: 'Bữa trưa',
      name: 'Đậu phụ rau củ',
      preparationTimeMinutes: 20,
      instructions: ['Nấu đậu phụ cùng rau củ đã sơ chế.'],
      portions: [
        { foodId: 'sample-tofu', food: 'Đậu phụ', grams: 100 },
        { foodId: 'sample-vegetables', food: 'Rau củ', grams: 120 },
      ],
      nutrients: { energyKcal: 360, proteinG: 20, carbohydrateG: 36, fatG: 14, fiberG: 8 },
    },
    {
      id: 'suggestion-lunch-fish',
      slot: 'Bữa trưa',
      name: 'Cơm cá và rau xanh',
      preparationTimeMinutes: 25,
      instructions: ['Dùng cá và rau xanh cùng cơm đã nấu chín.'],
      portions: [
        { foodId: 'sample-fish', food: 'Cá', grams: 90 },
        { foodId: 'sample-rice', food: 'Cơm trắng', grams: 100 },
        { foodId: 'sample-greens', food: 'Rau xanh', grams: 80 },
      ],
      nutrients: { energyKcal: 410, proteinG: 27, carbohydrateG: 48, fatG: 11, fiberG: 5 },
    },
  ],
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
  'suggestion-breakfast-oatmeal': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/21/screenshot_64.webp',
    imageCrop: { width: 838, height: 557, cx: 0.4688, cy: 0.4764, diameterW: 0.705, safe: [0.0938, 0.066, 0.75, 0.8208] },
  },
  'sample-oats': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/21/screenshot_64.webp',
    imageCrop: { width: 838, height: 557, cx: 0.4688, cy: 0.4764, diameterW: 0.705, safe: [0.0938, 0.066, 0.75, 0.8208] },
  },
  'sample-banana': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2026/02/06/screenshot_312.webp',
    imageCrop: { width: 640, height: 508, cx: 0.4844, cy: 0.3504, diameterW: 0.6051, safe: [0.1625, 0.0236, 0.6438, 0.6535] },
  },
  'suggestion-breakfast-yogurt': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2026/02/06/screenshot_327.webp',
    imageCrop: { width: 657, height: 507, cx: 0.5188, cy: 0.3496, diameterW: 0.564, safe: [0.2188, 0.0488, 0.6, 0.6016] },
  },
  'sample-yogurt': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2026/02/06/screenshot_327.webp',
    imageCrop: { width: 657, height: 507, cx: 0.5188, cy: 0.3496, diameterW: 0.564, safe: [0.2188, 0.0488, 0.6, 0.6016] },
  },
  'sample-fruit': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2026/02/06/screenshot_290.webp',
    imageCrop: { width: 684, height: 511, cx: 0.4562, cy: 0.35, diameterW: 0.6697, safe: [0.1, 0.0417, 0.7125, 0.6167] },
  },
  'suggestion-lunch-tofu': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/11/screenshot_162.webp',
    imageCrop: { width: 703, height: 634, cx: 0.4875, cy: 0.3785, diameterW: 0.705, safe: [0.1125, 0.1042, 0.75, 0.5486] },
  },
  'sample-tofu': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/11/screenshot_162.webp',
    imageCrop: { width: 703, height: 634, cx: 0.4875, cy: 0.3785, diameterW: 0.705, safe: [0.1125, 0.1042, 0.75, 0.5486] },
  },
  'sample-vegetables': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/12/screenshot_289.webp',
    imageCrop: { width: 658, height: 567, cx: 0.5969, cy: 0.3406, diameterW: 0.6991, safe: [0.225, 0.0435, 0.7438, 0.5942] },
  },
  'suggestion-lunch-fish': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/11/screenshot_159.webp',
    imageCrop: { width: 670, height: 606, cx: 0.5031, cy: 0.3, diameterW: 0.6521, safe: [0.1562, 0.0552, 0.6937, 0.4897] },
  },
  'sample-fish': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/11/screenshot_159.webp',
    imageCrop: { width: 670, height: 606, cx: 0.5031, cy: 0.3, diameterW: 0.6521, safe: [0.1562, 0.0552, 0.6937, 0.4897] },
  },
  'sample-rice': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/11/screenshot_127.webp',
    imageCrop: { width: 736, height: 653, cx: 0.4937, cy: 0.331, diameterW: 0.564, safe: [0.1938, 0.0352, 0.6, 0.5915] },
  },
  'sample-greens': {
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/11/screenshot_200.webp',
    imageCrop: { width: 603, height: 500, cx: 0.5125, cy: 0.3647, diameterW: 0.566, safe: [0.2375, 0.0301, 0.55, 0.6692] },
  },
});
const WEEKDAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const MACRONUTRIENTS = [
  { key: 'proteinG', label: 'Protein', unit: 'g', displayMaximum: 60 },
  { key: 'fatG', label: 'Lipid', unit: 'g', displayMaximum: 60 },
  { key: 'fiberG', label: 'Chất xơ', unit: 'g', displayMaximum: 35 },
  { key: 'carbohydrateG', label: 'Glucid', unit: 'g', displayMaximum: 220 },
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
  return `Ước tính tham khảo: ${low}–${high} ₫ · không phải báo giá, không tính ngân sách`;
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
  const name = String(portion?.food || '').toLocaleLowerCase('vi-VN');
  if (/trứng|egg/.test(name)) return 'egg';
  if (/bánh mì|bread|wheat/.test(name)) return 'wheat';
  if (/cà chua|tomato/.test(name)) return 'salad';
  if (/cơm|gạo|rice/.test(name)) return 'wheat';
  if (/cá|fish/.test(name)) return 'fish';
  return 'soup';
}

function resolvePortionMedia(portion) {
  if (typeof portion?.imageUrl === 'string' && portion.imageUrl) {
    return { imageUrl: portion.imageUrl, imageCrop: portion.imageCrop || null };
  }
  const fallback = portion?.foodId ? SAMPLE_FOOD_MEDIA[portion.foodId] : null;
  return fallback || { imageUrl: null, imageCrop: null };
}

function resolveMealMedia(meal) {
  if (typeof meal?.imageUrl === 'string' && meal.imageUrl) {
    return { imageUrl: meal.imageUrl, imageCrop: meal.imageCrop || null };
  }
  const sampleFallback = meal?.id ? SAMPLE_FOOD_MEDIA[meal.id] : null;
  if (sampleFallback) return sampleFallback;
  const portions = Array.isArray(meal?.portions) ? meal.portions : [];
  for (const portion of portions) {
    const portionMedia = resolvePortionMedia(portion);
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
  const refPrice = referencePriceText(meal.referencePriceSummary);
  const heroMedia = resolveMealMedia(meal);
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
        imageUrl={heroMedia.imageUrl}
        imageCrop={heroMedia.imageCrop}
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
      {portions.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.recipeIngredients}>
          {portions.map((portion, index) => {
            const portionMedia = resolvePortionMedia(portion);
            return (
              <View key={String(portion.foodId || portion.food || index) + ':' + index} style={styles.recipeIngredient}>
                <View style={styles.ingredientIcon}>
                  <FoodCircleAvatar
                    size={68}
                    imageUrl={portionMedia.imageUrl}
                    imageCrop={portionMedia.imageCrop}
                    fallbackIcon={ingredientIllustration(portion)}
                    iconSize={34}
                    testID={'ingredient-avatar-' + (portion.foodId || index)}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                  />
                </View>
                <Text style={styles.ingredientName} numberOfLines={2}>{portion.food || 'Thực phẩm'}</Text>
                <Text style={styles.ingredientAmount}>{portion.grams ?? '—'} grams</Text>
              </View>
            );
          })}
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
    for (const date of [...getWeekDates(today, 'current'), ...getWeekDates(today, 'next')]) {
      const dateKey = toDateKey(date);
      if (!hasOwn(menus, dateKey)) menus[dateKey] = SAMPLE_PLAN;
    }
    return menus;
  });
  const [selectedMeal, setSelectedMeal] = useState(null);
  const [editing, setEditing] = useState(false);
  const [editDraftPlan, setEditDraftPlan] = useState(null);
  const [excludedMeals, setExcludedMeals] = useState([]);
  const [selectedForDeletion, setSelectedForDeletion] = useState([]);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [createPlanError, setCreatePlanError] = useState('');
  const [createPlanSuccess, setCreatePlanSuccess] = useState('');
  const [creatingPlan, setCreatingPlan] = useState(false);
  const [suggestionError, setSuggestionError] = useState('');
  const [monthlyBudgetVnd, setMonthlyBudgetVnd] = useState(null);
  const [budgetLoading, setBudgetLoading] = useState(true);
  const [budgetError, setBudgetError] = useState('');
  const [carouselOffset, setCarouselOffset] = useState(0);
  const [carouselViewport, setCarouselViewport] = useState(0);
  const [carouselContent, setCarouselContent] = useState(0);
  const carouselRef = useRef(null);
  const createPlanIntentRef = useRef(null);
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
    const currentShellMenu = weeklyMenusFromShell?.[todayKey];
    if (isDisplayablePlan(initialPlan)
      || (currentShellMenu !== SAMPLE_PLAN && isDisplayablePlan(currentShellMenu))) return undefined;
    let active = true;
    Promise.resolve()
      .then(() => api.getMyMealPlans({ limit: 20, offset: 0 }))
      .then(data => {
        if (!active) return;
        const saved = (Array.isArray(data?.items) ? data.items : []).find(item => isDisplayablePlan(item?.plan));
        if (!saved) return;
        const restored = {
          ...saved.plan,
          savedPlan: {
            id: saved.id,
            createdAt: saved.createdAt,
            catalogVersion: saved.catalogVersion,
            profileUpdatedAt: saved.profileUpdatedAt,
          },
        };
        setWeeklyMenus(current => {
          if (hasOwn(current, todayKey) && current[todayKey] !== SAMPLE_PLAN) return current;
          if (isPlanAlreadyScheduled(current, restored)) return current;
          return { ...current, [todayKey]: restored };
        });
      })
      .catch(requestError => {
        if (active) setRestoreError(requestError?.message || 'Không tải được thực đơn đã lưu.');
      });
    return () => { active = false; };
  }, [initialPlan, todayKey]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => api.getMyPersonalization()).then(result => {
      if (active) setMonthlyBudgetVnd(Number.isSafeInteger(result?.preferences?.monthlyBudgetVnd) ? result.preferences.monthlyBudgetVnd : null);
    }).catch(error => {
      if (active) setBudgetError(error?.message || 'Không tải được ngân sách cá nhân hóa. Thực đơn chưa áp dụng ngân sách.');
    }).finally(() => {
      if (active) setBudgetLoading(false);
    });
    return () => { active = false; };
  }, []);

  const weekDates = useMemo(() => getWeekDates(new Date(), mode), [mode, todayKey]);
  const selectedDate = weekDates.find(date => toDateKey(date) === selectedDateKey)
    || new Date(selectedDateKey + 'T00:00:00');
  const selectedIndex = weekdayIndex(selectedDate);
  const editable = isDateEditable(mode, selectedDate, today);
  const activePlan = (editing && editDraftPlan) || weeklyMenus[selectedDateKey] || SAMPLE_PLAN;
  const activeMeals = Array.isArray(activePlan?.plan) ? activePlan.plan : [];
  const hasMeals = activeMeals.length > 0;
  const isSample = activePlan === SAMPLE_PLAN;
  const carouselMax = Math.max(0, carouselContent - carouselViewport);
  const carouselProgress = carouselMax === 0 ? 1 : Math.min(1, (carouselOffset + carouselViewport) / carouselContent);
  const weekLabel = mode === 'current' ? 'TUẦN NÀY' : 'TUẦN SAU';
  const dailyBudgetVnd = getDailyMealBudgetVnd(monthlyBudgetVnd, selectedDate);

  function setMenuForDate(dateKey, menu) {
    setWeeklyMenus(current => ({ ...current, [dateKey]: menu }));
  }

  function changeMode(nextMode) {
    if (nextMode === mode) return;
    const dayIndex = selectedIndex;
    setMode(nextMode);
    setSelectedDateKey(toDateKey(dateInWeek(new Date(), nextMode, dayIndex)));
    cancelEditing();
    setCarouselOffset(0);
    carouselRef.current?.scrollTo({ x: 0, animated: false });
  }

  function openDeleteDialog() {
    if (!selectedForDeletion.length) return;
    setDeleteDialogVisible(true);
  }

  function startEditing() {
    setEditDraftPlan(activePlan);
    setExcludedMeals([]);
    setSuggestionError('');
    setEditing(true);
  }

  function cancelEditing() {
    setEditing(false);
    setEditDraftPlan(null);
    setExcludedMeals([]);
    setSelectedForDeletion([]);
    setDeleteDialogVisible(false);
    setSuggestionError('');
  }

  function confirmEditing() {
    if (!editable || !editDraftPlan) return;
    setMenuForDate(selectedDateKey, editDraftPlan);
    cancelEditing();
  }

  async function createAndSavePlan() {
    if (!editable || creatingPlan || budgetLoading) return;
    const targetDateKey = selectedDateKey;
    const payload = { contractVersion: 1, dietaryVariety: 'balanced', ...(dailyBudgetVnd === null ? {} : { budgetVnd: dailyBudgetVnd }) };
    if (!createPlanIntentRef.current) {
      createPlanIntentRef.current = {
        payload,
        idempotencyKey: `meal-plan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`,
      };
    }
    const intent = createPlanIntentRef.current;
    setCreatingPlan(true);
    setCreatePlanError('');
    setCreatePlanSuccess('');
    try {
      const saved = await api.createMyMealPlan(intent.payload, intent.idempotencyKey);
      if (!isDisplayablePlan(saved) || typeof saved.savedPlan?.id !== 'string') {
        setCreatePlanError(saved?.unavailability?.message || saved?.error || 'Máy chủ chưa tạo và lưu được thực đơn.');
        return;
      }
      setWeeklyMenus(current => ({ ...current, [targetDateKey]: saved }));
      createPlanIntentRef.current = null;
      setCreatePlanSuccess('Thực đơn đã được lưu trên máy chủ.');
    } catch (error) {
      setCreatePlanError(error?.message || 'Không tạo được thực đơn. Hãy thử lại.');
    } finally {
      setCreatingPlan(false);
    }
  }

  function toggleDeleteSelection(id) {
    setSuggestionError('');
    setSelectedForDeletion(current => current.includes(id)
      ? current.filter(selectedId => selectedId !== id)
      : [...current, id]);
  }

  function toggleAllDeleteSelection() {
    setSuggestionError('');
    const ids = activeMeals.map((meal, index) => getMenuItemId(meal, index));
    setSelectedForDeletion(current => current.length === ids.length ? [] : ids);
  }

  function confirmDelete() {
    if (!editable || !selectedForDeletion.length || !editDraftPlan) return;
    const hasUnsupportedProfileConstraints = profile?.mode === 'patient'
      || Object.keys(profile?.hardLimits || {}).length > 0
      || (profile?.allergies?.length || 0) > 0;
    const result = hasUnsupportedProfileConstraints
      ? null
      : replaceMenuItemsWithSuggestions(editDraftPlan, selectedForDeletion, excludedMeals, SUGGESTED_MEALS_BY_SLOT);
    if (!result) {
      setSuggestionError('Không có thực đơn phù hợp để thay thế món đã chọn. Thực đơn chưa thay đổi.');
      setDeleteDialogVisible(false);
      return;
    }
    setEditDraftPlan(result.plan);
    setExcludedMeals(result.excludedMeals);
    setSelectedForDeletion([]);
    setDeleteDialogVisible(false);
    setSuggestionError('');
    setCarouselOffset(0);
    carouselRef.current?.scrollTo({ x: 0, animated: false });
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
          right={<WeekModeSelector mode={mode} onChange={changeMode} />}
        />

        <View style={styles.weekHeading}>
          <Text style={styles.weekEyebrow}>{weekLabel}</Text>
          <Text style={styles.weekRange}>{weekRangeLabel(weekDates)}</Text>
        </View>
        {profile?.hospitalDietCode ? <View style={styles.readOnlyNotice}><Text style={styles.readOnlyText}>Mã tham khảo hồ sơ: {profile.hospitalDietCode} · Không phải chỉ định; giới hạn cứng và điều kiện an toàn vẫn được áp dụng.</Text></View> : null}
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
                  cancelEditing();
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
                onPress={startEditing}
                style={[styles.editButton, (!editable || !hasMeals) && styles.actionDisabled]}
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
        {createPlanError ? <Text accessibilityRole="alert" style={styles.error}>{createPlanError}</Text> : null}
        {createPlanSuccess ? <Text accessibilityLiveRegion="polite" style={styles.success}>{createPlanSuccess}</Text> : null}
        {suggestionError ? <Text accessibilityRole="alert" style={styles.error}>{suggestionError}</Text> : null}

        {isSample || !hasMeals ? (
          <View style={styles.createPlanPanel}>
            {isSample && <Text style={styles.disclaimer}>Thực đơn đang xem chỉ là minh họa trên thiết bị; chưa được tạo hoặc lưu trên máy chủ.</Text>}
            {budgetLoading ? <Text style={styles.disclaimer}>Đang tải ngân sách cá nhân hóa…</Text> : dailyBudgetVnd !== null ? <Text style={styles.dailyBudget}>Ngân sách thực đơn mỗi ngày: ~{dailyBudgetVnd.toLocaleString('vi-VN')} đồng</Text> : null}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Tạo và lưu thực đơn"
              accessibilityState={{ disabled: !editable || creatingPlan || budgetLoading }}
              disabled={!editable || creatingPlan || budgetLoading}
              onPress={createAndSavePlan}
              style={[styles.createPlanButton, (!editable || creatingPlan || budgetLoading) && styles.actionDisabled]}
            >
              {creatingPlan || budgetLoading ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.createPlanButtonText}>Tạo và lưu thực đơn</Text>}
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
            <NutritionTracker plan={activePlan} />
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
  recipeIngredients: { gap: spacing.md, paddingBottom: spacing.xs },
  recipeIngredient: { width: 92, minHeight: 138, alignItems: 'center', justifyContent: 'flex-start' },
  ingredientIcon: { width: 90, height: 88, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, shadowColor: '#1D2C49', shadowOpacity: 0.1, shadowRadius: 3, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  ingredientName: { color: colors.text, fontSize: 13, lineHeight: 17, fontWeight: '700', textAlign: 'center', marginTop: spacing.sm },
  ingredientAmount: { color: colors.muted, fontSize: 12, marginTop: spacing.xs },
  recipeEmptyIngredients: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  recipeDescription: { gap: spacing.sm },
  recipeDescriptionText: { color: colors.text, fontSize: 13, lineHeight: 19 },
  recipeDisclaimer: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: spacing.md },
});
