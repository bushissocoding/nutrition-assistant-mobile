
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import AccordionSection from '../../shared/components/AccordionSection';
import AppIcon from '../../shared/components/AppIcon';
import ScreenHeader from '../../shared/components/ScreenHeader';
import FoodCircleAvatar from './FoodCircleAvatar';
import { api } from '../../services/api';
import { getDailyMealBudgetVnd } from './meal-plan-budget.cjs';
import { formatIngredientAmount } from './meal-display.cjs';
import { normalizeProfile } from '../profile/profile-model.cjs';
import { useHospitalDietRecord } from '../profile/hospital-diet-display';
import { calculateHospitalDietReference } from '../../../../shared/domain/hospital-diet-scaling.cjs';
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
const MACRONUTRIENTS = [
  { key: 'proteinG', label: 'Chất đạm', unit: 'g', sampleMaximum: 60 },
  { key: 'fatG', label: 'Chất béo', unit: 'g', sampleMaximum: 60 },
  { key: 'fiberG', label: 'Chất xơ', unit: 'g', sampleMaximum: 35 },
  { key: 'carbohydrateG', label: 'Tinh bột', unit: 'g', sampleMaximum: 220 },
];
const DIET_REFERENCE_KEY_MAP = {
  energyKcal: { group: 'dynamicNutrients', key: 'energyKcal' },
  proteinG: { group: 'dynamicNutrients', key: 'protein' },
  fatG: { group: 'dynamicNutrients', key: 'fat' },
  carbohydrateG: { group: 'dynamicNutrients', key: 'carbohydrate' },
  fiberG: { group: 'fixedNutrients', key: 'fiberG' },
};

function resolveMetricMaximum(metricKey, plan, dietReference, isSample, sampleMaximum) {
  if (isSample) return sampleMaximum;
  const mapping = DIET_REFERENCE_KEY_MAP[metricKey];
  const dietItem = mapping && dietReference?.[mapping.group]
    ? dietReference[mapping.group].find(item => item.key === mapping.key)
    : null;
  if (Number.isFinite(dietItem?.max) && dietItem.max > 0) return dietItem.max;
  if (Number.isFinite(plan?.hardLimits?.[metricKey]?.max) && plan.hardLimits[metricKey].max > 0) {
    return plan.hardLimits[metricKey].max;
  }
  return plan?.goals?.[metricKey]?.max;
}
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

function formatMealPlanDate(date) {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  const weekday = new Intl.DateTimeFormat('vi-VN', { weekday: 'long' }).format(date);
  return `${weekday}, ${day}/${month}/${year}`;
}

function weekRangeLabel(days) {
  return formatDayMonth(days[0]) + ' – ' + formatDayMonth(days[6]);
}

function visiblePlanWarnings(plan) {
  const warnings = Array.isArray(plan?.warnings) ? plan.warnings : [];
  const hasRelaxedPreferenceNotice = warnings.some(warning => warning?.code === 'SOFT_PREFERENCES_RELAXED');
  const visibleCodes = new Set([
    'SOFT_PREFERENCES_RELAXED',
    'SPECIAL_DIET_UNMET',
    'AVOIDED_INGREDIENT_UNMET',
    'ALLERGEN_EVIDENCE_SYNTHETIC',
  ]);
  const seenMessages = new Set();
  return warnings.filter(warning => {
    if (!visibleCodes.has(warning?.code) || typeof warning.message !== 'string' || !warning.message.trim()) return false;
    if (hasRelaxedPreferenceNotice && ['SPECIAL_DIET_UNMET', 'AVOIDED_INGREDIENT_UNMET'].includes(warning.code)) return false;
    if (seenMessages.has(warning.message)) return false;
    seenMessages.add(warning.message);
    return true;
  });
}

function referencePriceText(summary) {
  const midpoint = Number.isFinite(summary?.midpointVnd)
    ? summary.midpointVnd
    : Number.isFinite(summary?.lowVnd) && Number.isFinite(summary?.highVnd)
      ? (summary.lowVnd + summary.highVnd) / 2
      : null;
  if (midpoint === null) return '';
  return `Giá tham khảo ~${(Math.round(midpoint / 1000) * 1000).toLocaleString('vi-VN')} ₫`;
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

function normalizeMealSlot(slot) {
  if (slot === 'Bữa phụ sáng' || slot === 'Bữa phụ chiều') return 'Bữa phụ';
  return slot || 'Bữa ăn';
}

function combineReferencePriceSummary(meals) {
  let lowVnd = 0;
  let highVnd = 0;
  let midpointVnd = 0;
  let hasPrice = false;
  for (const meal of Array.isArray(meals) ? meals : []) {
    const summary = meal?.referencePriceSummary;
    if (!summary) continue;
    const mid = Number.isFinite(summary.midpointVnd)
      ? summary.midpointVnd
      : Number.isFinite(summary.lowVnd) && Number.isFinite(summary.highVnd)
        ? (summary.lowVnd + summary.highVnd) / 2
        : null;
    if (mid === null) continue;
    hasPrice = true;
    midpointVnd += mid;
    if (Number.isFinite(summary.lowVnd)) lowVnd += summary.lowVnd;
    if (Number.isFinite(summary.highVnd)) highVnd += summary.highVnd;
  }
  return hasPrice ? referencePriceText({ lowVnd, highVnd, midpointVnd }) : '';
}

function MealCard({ meal, onPress, editing, items, selectedForDeletion, onToggleSelection }) {
  const media = resolveMealMedia(meal);
  const portions = Array.isArray(meal.portions) ? meal.portions : [];
  const totalGrams = portions.reduce((total, portion) => total + (Number.isFinite(portion.grams) ? portion.grams : 0), 0);
  const fixedServing = portions.some(portion => portion.portionMode === 'fixed');
  const massLabel = !fixedServing
    ? 'Khẩu phần'
    : portions.length === 1 ? 'Khẩu phần gốc' : 'Có món giữ khẩu phần gốc';
  return (
    <View testID="meal-card" style={[styles.mealCard, editing && styles.mealCardEditing]}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={'Xem công thức ' + meal.name}
        style={styles.mealCardContent}
        onPress={onPress}
        activeOpacity={0.86}
      >
        <FoodCircleAvatar
          size={58}
          imageUrl={media.imageUrl}
          imageCrop={media.imageCrop}
          fallbackIcon={mealIllustration(meal)}
          iconSize={27}
          style={styles.mealPhoto}
          testID={'meal-avatar-' + (meal.id || meal.slot || 'item')}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
        <View style={styles.mealCardDetails}>
          <Text style={styles.mealName}>{meal.name}</Text>
          {totalGrams > 0 && (
            <View style={styles.mealFacts}>
              <Text style={styles.mealFact}>{massLabel} <Text style={styles.mealFactValue}>{Math.round(totalGrams)} g</Text></Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
      {editing && (
        <View style={styles.mealEditItems}>
          {items.map(item => {
            const checked = selectedForDeletion.includes(item.id);
            const name = item.portion?.food || item.meal?.name || meal.name;
            return (
              <TouchableOpacity
                key={item.id}
                accessibilityRole="checkbox"
                accessibilityLabel={'Chọn món ' + (meal.slot || 'Bữa ăn') + ' · ' + name}
                accessibilityState={{ checked }}
                onPress={() => onToggleSelection(item.id)}
                style={styles.mealEditItem}
              >
                <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
                  {checked && <AppIcon name="check" size={15} color={colors.surface} />}
                </View>
                <Text style={styles.mealEditItemText} numberOfLines={1}>{name}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
}

function MetricBar({ metricKey, label, value, unit, maximum, accessibilityLabel }) {
  const valid = Number.isFinite(value) && value >= 0;
  const hasMaximum = Number.isFinite(maximum) && maximum > 0;
  const percent = valid && hasMaximum ? Math.min(100, Math.round((value / maximum) * 90)) : 0;
  const formattedValue = valid ? Math.round(value) + ' ' + unit : 'Chưa có dữ liệu';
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
          <View testID={metricKey ? `metric-fill-${metricKey}` : undefined} style={[styles.progressFill, { width: percent + '%' }]} />
        </View>
      ) : null}
    </View>
  );
}

function NutritionTracker({ plan, dietReference, isSample }) {
  const totals = plan.dailyTotals || {};
  const energy = { key: 'energyKcal', label: 'Năng lượng', unit: 'kcal', sampleMaximum: 1400 };
  const referenceCost = Number.isFinite(plan.estimatedCostVnd)
    ? (Math.round(plan.estimatedCostVnd / 1000) * 1000).toLocaleString('vi-VN')
    : null;
  return (
    <View testID="nutrition-tracker" style={styles.trackerCard}>
      <Text accessibilityRole="header" style={styles.trackerTitle}>Tổng trong ngày (ước tính)</Text>
      {referenceCost ? <Text style={styles.referenceCost}>Chi phí trong ngày (tham khảo): ~{referenceCost} ₫</Text> : null}
      <MetricBar
        metricKey={energy.key}
        label={energy.label}
        value={totals[energy.key]}
        unit={energy.unit}
        maximum={resolveMetricMaximum(energy.key, plan, dietReference, isSample, energy.sampleMaximum)}
        accessibilityLabel={'Tổng năng lượng, ' + (isSample ? 'mốc minh họa' : 'mốc chung, không phải mục tiêu cá nhân')}
      />
      <Text accessibilityRole="header" style={styles.macroTitle}>Dưỡng chất chính</Text>
      {MACRONUTRIENTS.map(item => (
        <MetricBar
          key={item.key}
          metricKey={item.key}
          label={item.label}
          value={totals[item.key]}
          unit={item.unit}
          maximum={resolveMetricMaximum(item.key, plan, dietReference, isSample, item.sampleMaximum)}
          accessibilityLabel={item.label + ', ' + (isSample ? 'mốc minh họa' : 'mốc chung, không phải mục tiêu cá nhân')}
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

function stripEstimateText(text) {
  return String(text || '').replace(/\s*\(?\s*ước tính\s*\)?/gi, '').trim();
}

function cleanInstructionLine(line, mealName) {
  let text = String(line || '').trim();
  text = text.replace(/^\d+[.)]\s*/, '').trim();
  text = text.replace(/^Gợi ý tham khảo\s*:\s*/i, '').trim();
  if (mealName) {
    const escaped = String(mealName).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (escaped) {
      text = text.replace(new RegExp(`^${escaped}\\s*:\\s*`, 'i'), '').trim();
    }
  }
  text = text.replace(/^\d+[.)]\s*/, '').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

function RecipeView({ meal, onBack, isSample }) {
  const portions = Array.isArray(meal.portions) ? meal.portions : [];
  const totalGrams = portions.reduce((total, portion) => total + (Number.isFinite(portion.grams) ? portion.grams : 0), 0);
  const ingredients = portions.flatMap(portion => Array.isArray(portion.recipeIngredients)
    ? portion.recipeIngredients
    : [portion]);
  const instructions = Array.isArray(meal.instructions) ? meal.instructions : [];
  const instructionsAreReference = meal.cookingInstructionBasis === 'generated-reference';
  const preparedServing = meal.cookingInstructionBasis === 'prepared-serving'
    || (portions.length > 0 && portions.every(portion => portion.portionMode === 'fixed'));
  const rawTime = Number.isFinite(meal.preparationTimeMinutes) ? meal.preparationTimeMinutes : meal.cookTimeMinutes;
  const estimatedTime = meal.preparationTimeEstimate?.status === 'estimated' || instructionsAreReference;
  const time = Number.isFinite(rawTime) && rawTime > 0 ? `${estimatedTime ? '~' : ''}${rawTime}` : null;
  const energy = meal.nutrients?.energyKcal ?? '—';
  const refPrice = referencePriceText(meal.referencePriceSummary);
  const media = resolveMealMedia(meal);
  const instructionsVerified = isSample || meal.cookingInstructionsVerified === true;
  const canShowInstructions = instructions.length > 0 && (instructionsVerified || instructionsAreReference);
  const description = canShowInstructions
    ? instructions.map(line => cleanInstructionLine(line, meal.name)).filter(Boolean)
    : [preparedServing
      ? 'Món này thường đã được chế biến sẵn. Dùng theo khẩu phần gốc đã ghi; không chia nhỏ.'
      : instructionsVerified
      ? (meal.explanation || 'Chưa có hướng dẫn nấu cho món ăn này.')
      : 'Chưa có bước nấu đã được xác minh; dữ liệu nguyên liệu hiện chưa đủ để đưa ra cách làm đáng tin cậy.'];

  return (
    <ScrollView style={styles.recipeScreen} contentContainerStyle={styles.recipeContent}>
      <ScreenHeader
        title="Chi tiết món ăn"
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
      {!!meal.name && <Text style={styles.recipeDishName}>{meal.name}</Text>}
      <View style={styles.recipeFacts}>
        {totalGrams > 0 && <View style={styles.recipeFact}><AppIcon name="package" size={16} color="#6D8FFF" /><Text style={styles.recipeFactText}>Khẩu phần {Math.round(totalGrams)} g</Text></View>}
        {time && <View style={styles.recipeFact}><AppIcon name="clock" size={16} color="#6D8FFF" /><Text style={styles.recipeFactText}>Thời gian {time} phút</Text></View>}
        <View style={styles.recipeFact}><AppIcon name="zap" size={16} color="#6D8FFF" /><Text style={styles.recipeFactText}>Năng lượng {Math.round(energy) || '—'} kcal</Text></View>
        {!!refPrice && <View style={styles.recipeFact}><AppIcon name="tag" size={16} color="#6D8FFF" /><Text style={styles.recipeFactText}>{refPrice}</Text></View>}
      </View>
      <Text accessibilityRole="header" style={styles.recipeSectionTitle}>Nguyên liệu</Text>
      {ingredients.length ? (
        <View style={styles.recipeIngredients}>
          {ingredients.map((ingredient, index) => {
            const rawName = ingredient.food || ingredient.name || 'Thực phẩm';
            const cleanName = stripEstimateText(rawName) || 'Thực phẩm';
            return (
              <View key={String(ingredient.foodId || rawName || index) + ':' + index} style={styles.recipeIngredient}>
                <View style={styles.recipeIngredientDetails}>
                  <Text style={styles.ingredientName}>{cleanName}</Text>
                  <Text style={styles.ingredientAmount}>
                    {formatIngredientAmount(ingredient.amount ?? ingredient.grams, ingredient.unit || 'g')}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      ) : (
        <Text style={styles.recipeEmptyIngredients}>Chưa có dữ liệu nguyên liệu cho món này.</Text>
      )}
      <Text accessibilityRole="header" style={styles.recipeSectionTitle}>{preparedServing ? 'Cách dùng khẩu phần' : instructionsAreReference ? 'Cách làm tham khảo' : 'Hướng dẫn nấu'}</Text>
      <View style={styles.recipeDescription}>
        {description.map((line, index) => (
          <Text key={'recipe-description-' + index} style={styles.recipeDescriptionText}>
            {line}
          </Text>
        ))}
      </View>
    </ScrollView>
  );
}

export default function MealPlanScreen({
  profile,
  initialPlan,
  weeklyMenus: weeklyMenusFromShell = EMPTY_WEEKLY_MENUS,
  onWeeklyMenusChange,
  homeCookedMeals: homeCookedMealsProp = null,
  onHomeCookedMealsChange,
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
  const [hasDraftChanges, setHasDraftChanges] = useState(false);
  const [selectedForDeletion, setSelectedForDeletion] = useState([]);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [suggestionError, setSuggestionError] = useState('');
  const [regeneratingDay, setRegeneratingDay] = useState(false);
  const [savingEditedPlan, setSavingEditedPlan] = useState(false);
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
  const [localHomeCookedMeals, setLocalHomeCookedMeals] = useState({});
  const [expandedMealSections, setExpandedMealSections] = useState({});
  const resolvedHomeCookedMeals = homeCookedMealsProp ?? localHomeCookedMeals;
  const deletePlanIntentRef = useRef(null);
  const savePlanIntentRef = useRef(null);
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
            const existing = next[dateKey];
            const isSameSavedPlanUpdated = existing?.savedPlan?.id
              && existing.savedPlan.id === restored.savedPlan?.id
              && JSON.stringify(existing.plan) !== JSON.stringify(restored.plan);
            if (!isDisplayablePlan(existing) || existing === SAMPLE_PLAN || isSameSavedPlanUpdated) {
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
  const activeDisplayItems = getMealDisplayItems(activeMeals);
  const showSnackSection = includeSnack || activeMeals.some(meal => normalizeMealSlot(meal?.slot) === 'Bữa phụ');
  const mealSlotOrder = showSnackSection
    ? ['Bữa sáng', 'Bữa trưa', 'Bữa tối', 'Bữa phụ']
    : ['Bữa sáng', 'Bữa trưa', 'Bữa tối'];
  const mealSections = mealSlotOrder.map(slot => {
    const mealsInSlot = activeMeals.filter(meal => normalizeMealSlot(meal?.slot) === slot);
    const itemsInSlot = activeDisplayItems.filter(item => normalizeMealSlot(item.meal?.slot) === slot);
    const hasEnergy = mealsInSlot.some(meal => Number.isFinite(meal?.nutrients?.energyKcal));
    const totalEnergy = mealsInSlot.reduce(
      (sum, meal) => sum + (Number.isFinite(meal?.nutrients?.energyKcal) ? meal.nutrients.energyKcal : 0),
      0,
    );
    const prepMinutes = mealsInSlot.reduce((sum, meal) => {
      const minutes = Number.isFinite(meal?.preparationTimeMinutes) ? meal.preparationTimeMinutes : meal?.cookTimeMinutes;
      return sum + (Number.isFinite(minutes) && minutes > 0 ? minutes : 0);
    }, 0);
    const isEstimatedTime = mealsInSlot.some(
      meal => meal?.preparationTimeEstimate?.status === 'estimated' || meal?.cookingInstructionBasis === 'generated-reference',
    );
    const refPrice = combineReferencePriceSummary(mealsInSlot);
    return {
      slot,
      meals: mealsInSlot,
      items: itemsInSlot,
      hasEnergy,
      totalEnergy,
      prepMinutes,
      isEstimatedTime,
      refPrice,
    };
  });
  const hasMeals = activeMeals.length > 0;
  const activePlanWarnings = visiblePlanWarnings(activePlan);
  const canEdit = editable && hasMeals && !isSample && menuHistoryLoaded && personalizationLoaded && !budgetLoading && !generatingWeek;
  const weekLabel = weekOffset === 0 ? 'TUẦN NÀY' : 'TUẦN SAU';
  const dailyBudgetVnd = getDailyMealBudgetVnd(monthlyBudgetVnd, selectedDate);
  const normalizedProfile = useMemo(() => normalizeProfile(profile), [profile]);
  const hospitalDietRecord = useHospitalDietRecord(normalizedProfile);
  const dietReference = useMemo(
    () => (hospitalDietRecord ? calculateHospitalDietReference(hospitalDietRecord, normalizedProfile) : null),
    [hospitalDietRecord, normalizedProfile],
  );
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

  function toggleMealSection(slot) {
    setExpandedMealSections(current => ({ ...current, [slot]: !current[slot] }));
  }

  function setMealCookingMode(slot, isHomeCooked) {
    const updater = current => ({
      ...(current || {}),
      [selectedDateKey]: {
        ...(current?.[selectedDateKey] || {}),
        [slot]: isHomeCooked,
      },
    });
    if (onHomeCookedMealsChange) {
      onHomeCookedMealsChange(updater(resolvedHomeCookedMeals));
    } else {
      setLocalHomeCookedMeals(updater);
    }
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
  }

  function openDeleteDialog() {
    if (!selectedForDeletion.length || regeneratingDay || savingEditedPlan) return;
    setDeleteDialogVisible(true);
  }

  function startEditing() {
    if (!canEdit) return;
    setEditDraftPlan(activePlan);
    setHasDraftChanges(false);
    setSuggestionError('');
    setReplacementSuccess('');
    deletePlanIntentRef.current = null;
    savePlanIntentRef.current = null;
    setEditing(true);
  }

  function cancelEditing() {
    setEditing(false);
    setEditDraftPlan(null);
    setHasDraftChanges(false);
    setSelectedForDeletion([]);
    setDeleteDialogVisible(false);
    setSuggestionError('');
    setReplacementSuccess('');
    deletePlanIntentRef.current = null;
    savePlanIntentRef.current = null;
  }

  function buildDayReplanContextPayload(planForDaySignature) {
    const recentDaySignatures = getMealDaysAroundDate(weeklyMenus, selectedDate, 13)
      .map(day => day.meals)
      .filter(meals => meals.filter(meal => ['Bữa sáng', 'Bữa trưa', 'Bữa tối'].includes(meal.slot)).length === 3)
      .map(meals => ({ meals }));
    const sameDaySignature = getCompleteDaySignature(planForDaySignature);
    if (sameDaySignature) recentDaySignatures.push(sameDaySignature);
    return {
      contractVersion: 1,
      dietaryVariety,
      scheduledDate: selectedDateKey,
      recentMealSignatures: getAdjacentMealSignatures(weeklyMenus, selectedDate),
      recentDaySignatures,
      ...(dailyBudgetVnd === null ? {} : { budgetVnd: dailyBudgetVnd }),
      ...(specialDiets.length ? { specialDiets } : {}),
      ...(avoidedIngredients.length ? { avoidedIngredients } : {}),
      includeSnack,
    };
  }

  async function confirmEditing() {
    if (!editable || !editDraftPlan || savingEditedPlan || regeneratingDay) return;
    if (!hasDraftChanges) {
      cancelEditing();
      return;
    }
    const fixedMeals = (Array.isArray(editDraftPlan.plan) ? editDraftPlan.plan : []).map(meal => ({
      slot: meal.slot,
      portions: (Array.isArray(meal.portions) ? meal.portions : []).map(({ foodId, grams }) => ({ foodId, grams })),
    }));
    const excludedMealSignatures = Array.isArray(editDraftPlan.metadata?.excludedMealSignatures)
      ? editDraftPlan.metadata.excludedMealSignatures
      : [];
    const basePayload = buildDayReplanContextPayload(null);
    const savedOriginSignature = getCompleteDaySignature(weeklyMenus[selectedDateKey]);
    const draftSignature = getCompleteDaySignature(editDraftPlan);
    if (savedOriginSignature && JSON.stringify(savedOriginSignature) !== JSON.stringify(draftSignature)) {
      basePayload.recentDaySignatures.push(savedOriginSignature);
    }
    const payload = {
      ...basePayload,
      fixedMeals,
      ...(excludedMealSignatures.length ? { excludedMealSignatures } : {}),
    };
    if (!savePlanIntentRef.current) {
      savePlanIntentRef.current = {
        payload,
        idempotencyKey: `meal-day-save-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`,
      };
    }
    const intent = savePlanIntentRef.current;
    setSavingEditedPlan(true);
    setSuggestionError('');
    try {
      const saved = await api.createMyMealPlan(intent.payload, intent.idempotencyKey);
      if (!isDisplayablePlan(saved) || typeof saved.savedPlan?.id !== 'string') {
        setSuggestionError(saved?.unavailability?.message || saved?.infeasibility?.message || saved?.error || 'Chưa lưu được thực đơn mới cho ngày này.');
        return;
      }
      setMenuForDate(selectedDateKey, saved);
      cancelEditing();
      setReplacementSuccess('Đã lưu thực đơn mới cho ngày đã chọn.');
    } catch (error) {
      setSuggestionError(error?.message || 'Không thể lưu thực đơn mới cho ngày này. Hãy thử lại.');
    } finally {
      setSavingEditedPlan(false);
    }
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
    if (!editable || !selectedForDeletion.length || !editDraftPlan || regeneratingDay || savingEditedPlan) return;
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
    const basePayload = buildDayReplanContextPayload(editDraftPlan);
    const payload = {
      ...basePayload,
      previewOnly: true,
      recentMealSignatures: [
        ...basePayload.recentMealSignatures,
        ...deletedMealSignatures,
      ],
      fixedMeals: retainedMeals.map(meal => ({
        slot: meal.slot,
        portions: meal.portions.map(({ foodId, grams }) => ({ foodId, grams })),
      })),
      excludedMealSignatures,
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
      const preview = await api.createMyMealPlan(intent.payload, intent.idempotencyKey);
      if (!isDisplayablePlan(preview)) {
        setSuggestionError(preview?.unavailability?.message || preview?.infeasibility?.message || preview?.error || 'Chưa tạo được thực đơn dự kiến mới cho ngày này.');
        setDeleteDialogVisible(false);
        return;
      }
      const nextDraft = {
        ...preview,
        metadata: {
          ...preview.metadata,
          excludedMealSignatures,
        },
      };
      deletePlanIntentRef.current = null;
      savePlanIntentRef.current = null;
      setEditDraftPlan(nextDraft);
      setHasDraftChanges(true);
      setSelectedForDeletion([]);
      setDeleteDialogVisible(false);
      setSuggestionError('');
      setReplacementSuccess(preview.metadata?.replacementMode === 'full-day-fallback'
        ? 'Thực đơn dự kiến (chưa lưu): không thể giữ nguyên các món còn lại nên đã gợi ý lại cả ngày; món đã chọn vẫn được loại trừ. Tiếp tục xóa thêm món hoặc nhấn Xác nhận thực đơn để lưu.'
        : 'Thực đơn dự kiến (chưa lưu): đã thay món và giữ các món còn lại. Bạn có thể tiếp tục xóa thêm món hoặc nhấn Xác nhận thực đơn để lưu.');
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
          sideWidth={110}
          right={<WeekModeSelector weekOffset={weekOffset} maxWeekOffset={maxWeekOffset} disabled={generatingWeek} onChange={changeMode} />}
        />

        <View style={styles.weekHeading}>
          <Text style={styles.weekEyebrow}>{weekLabel}</Text>
          <Text style={styles.weekRange}>{weekRangeLabel(weekDates)}</Text>
        </View>
        {specialDiets.length || avoidedIngredients.length ? (
          <View style={styles.readOnlyNotice}>
            <Text style={styles.readOnlyText}>
              Cá nhân hóa: {specialDiets.map(id => SPECIAL_DIET_BY_ID[id]?.title || id).join(', ')}
              {specialDiets.length && avoidedIngredients.length ? ' · ' : ''}
              {avoidedIngredients.length ? `Ưu tiên tránh: ${avoidedIngredients.map(id => AVOIDED_INGREDIENT_BY_ID[id]?.label || id).join(', ')}` : ''}
            </Text>
          </View>
        ) : null}
        {avoidedIngredients.includes('fish') ? (
          <View style={styles.readOnlyNotice}>
            <Text style={styles.readOnlyText}>
              Lọc “Cá” chỉ áp dụng nhóm cá trong danh mục; tôm/cua là giáp xác, ốc/hến/ngao là nhuyễn thể. Chọn thêm Giáp xác, Nhuyễn thể hoặc Hải sản nếu muốn tránh các nhóm đó. Bộ lọc prototype không xác nhận an toàn dị ứng.
            </Text>
          </View>
        ) : null}
        {activePlanWarnings.map(warning => (
          <View key={warning.code + warning.message} accessibilityRole="alert" style={styles.planWarning}>
            <AppIcon name="triangle-alert" size={17} color={colors.warning} />
            <Text style={styles.planWarningText}>{warning.message}</Text>
          </View>
        ))}
        <View style={styles.dayRow}>
          <Text style={styles.dayHeading}>{formatMealPlanDate(selectedDate)}</Text>
        </View>
        <View
          testID="weekday-strip"
          accessibilityLabel="Chọn ngày trong tuần"
          style={styles.weekdays}
        >
          {weekDates.map(date => {
            const key = toDateKey(date);
            const past = weekOffset === 0 && key < todayKey;
            const selected = key === selectedDateKey;
            return (
              <TouchableOpacity
                key={key}
                accessibilityRole="button"
                accessibilityLabel={accessibleDate(date) + (past ? ', đã qua, chỉ xem' : '')}
                accessibilityState={{ selected }}
                onPress={() => {
                  setSelectedDateKey(key);
                  cancelEditing();
                  setReplacementSuccess('');
                }}
                style={[styles.dayChip, selected && styles.dayChipSelected, past && styles.dayChipPast]}
              >
                <Text style={[styles.dayChipName, selected && styles.dayChipTextSelected]}>
                  {new Intl.DateTimeFormat('vi-VN', { weekday: 'short' }).format(date)}
                </Text>
                <Text style={[styles.dayChipDate, selected && styles.dayChipTextSelected]}>{date.getDate()}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.sectionHeading}>
          <View style={styles.sectionHeadingCopy}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Thực đơn trong ngày</Text>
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
            <View testID="meal-list" accessibilityLabel="Danh sách món ăn" style={styles.mealList}>
              {mealSections.map(section => {
                const isHomeCooked = Boolean(resolvedHomeCookedMeals?.[selectedDateKey]?.[section.slot]);
                const expanded = Boolean(expandedMealSections[section.slot]);
                return (
                  <AccordionSection
                    key={section.slot}
                    sectionKey={section.slot}
                    title={section.slot}
                    expanded={expanded}
                    onToggle={() => toggleMealSection(section.slot)}
                  >
                    <View style={styles.mealSectionMeta}>
                      <View style={styles.mealSectionFacts}>
                        <Text style={styles.mealFact}>
                          Năng lượng <Text style={styles.mealFactValue}>{section.hasEnergy ? Math.round(section.totalEnergy) : '—'} kcal</Text>
                        </Text>
                        {section.prepMinutes > 0 ? (
                          <Text style={styles.mealFact}>
                            Thời gian <Text style={styles.mealFactValue}>{section.isEstimatedTime ? '~' : ''}{section.prepMinutes} phút</Text>
                          </Text>
                        ) : null}
                        {!!section.refPrice && <Text style={styles.mealFact}>{section.refPrice}</Text>}
                      </View>
                      <View style={styles.cookingModeRow}>
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={`Ăn ngoài ${section.slot}`}
                          accessibilityState={{ selected: !isHomeCooked }}
                          onPress={() => setMealCookingMode(section.slot, false)}
                          style={[styles.cookingModePill, !isHomeCooked && styles.cookingModePillActive]}
                        >
                          <Text style={[styles.cookingModeText, !isHomeCooked && styles.cookingModeTextActive]}>Ăn ngoài</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={`Tự nấu ${section.slot}`}
                          accessibilityState={{ selected: isHomeCooked }}
                          onPress={() => setMealCookingMode(section.slot, true)}
                          style={[styles.cookingModePill, isHomeCooked && styles.cookingModePillActive]}
                        >
                          <Text style={[styles.cookingModeText, isHomeCooked && styles.cookingModeTextActive]}>Tự nấu</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                    {section.items.length > 0 ? (
                      <View style={styles.sectionDishes}>
                        {section.items.map(displayItem => (
                          <MealCard
                            key={displayItem.id}
                            meal={displayItem.meal}
                            editing={editing}
                            items={[displayItem]}
                            selectedForDeletion={selectedForDeletion}
                            onToggleSelection={toggleDeleteSelection}
                            onPress={() => setSelectedMeal({ meal: displayItem.meal, isSample })}
                          />
                        ))}
                      </View>
                    ) : (
                      <Text style={styles.sectionEmptyText}>Chưa có món cho bữa này.</Text>
                    )}
                  </AccordionSection>
                );
              })}
            </View>
            {editing && (
              <View testID="edit-actions" style={styles.editActions}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Hủy thay đổi"
                  accessibilityState={{ disabled: regeneratingDay || savingEditedPlan }}
                  disabled={regeneratingDay || savingEditedPlan}
                  onPress={cancelEditing}
                  style={[styles.cancelEditButton, (regeneratingDay || savingEditedPlan) && styles.actionDisabled]}
                >
                  <Text style={styles.cancelEditText}>Hủy thay đổi</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={'Xóa (' + selectedForDeletion.length + ')'}
                  accessibilityState={{ disabled: selectedForDeletion.length === 0 || regeneratingDay || savingEditedPlan }}
                  disabled={selectedForDeletion.length === 0 || regeneratingDay || savingEditedPlan}
                  onPress={openDeleteDialog}
                  style={[styles.deleteButton, (!selectedForDeletion.length || regeneratingDay || savingEditedPlan) && styles.actionDisabled]}
                >
                  <Text style={styles.deleteButtonText}>Xóa ({selectedForDeletion.length})</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Xác nhận thực đơn"
                  accessibilityState={{ disabled: regeneratingDay || savingEditedPlan }}
                  disabled={regeneratingDay || savingEditedPlan}
                  onPress={confirmEditing}
                  style={[styles.confirmEditButton, (regeneratingDay || savingEditedPlan) && styles.actionDisabled]}
                >
                  {savingEditedPlan ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.confirmEditText}>Xác nhận thực đơn</Text>}
                </TouchableOpacity>
              </View>
            )}
            <NutritionTracker plan={activePlan} dietReference={dietReference} isSample={isSample} />
            {!isSample && activePlan?.limitations?.length > 0 && (
              <Text style={styles.disclaimer}>
                Số liệu dinh dưỡng và giá trong thực đơn chỉ mang tính tham khảo; thành phần, khẩu phần và giá thực tế có thể khác.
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
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Hủy thay đổi"
                  accessibilityState={{ disabled: regeneratingDay || savingEditedPlan }}
                  disabled={regeneratingDay || savingEditedPlan}
                  onPress={cancelEditing}
                  style={[styles.cancelEditButton, (regeneratingDay || savingEditedPlan) && styles.actionDisabled]}
                >
                  <Text style={styles.cancelEditText}>Hủy thay đổi</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Xóa (0)" accessibilityState={{ disabled: true }} disabled style={[styles.deleteButton, styles.actionDisabled]}>
                  <Text style={styles.deleteButtonText}>Xóa (0)</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Xác nhận thực đơn"
                  accessibilityState={{ disabled: regeneratingDay || savingEditedPlan }}
                  disabled={regeneratingDay || savingEditedPlan}
                  onPress={confirmEditing}
                  style={[styles.confirmEditButton, (regeneratingDay || savingEditedPlan) && styles.actionDisabled]}
                >
                  {savingEditedPlan ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.confirmEditText}>Xác nhận thực đơn</Text>}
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
            <Text style={styles.dialogCopy}>Chọn món muốn bỏ. Hệ thống sẽ tạo thực đơn dự kiến mới để bạn xem trước; chỉ khi bấm Xác nhận thực đơn mới lưu thay đổi.</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Chọn tất cả món" onPress={toggleAllDeleteSelection} style={styles.selectAllButton}>
              <Text style={styles.selectAllText}>{selectedForDeletion.length === activeDisplayItems.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}</Text>
            </TouchableOpacity>
            <ScrollView style={styles.deleteList} contentContainerStyle={styles.deleteListContent}>
              {activeDisplayItems.map(({ id, meal, portion }) => {
                const checked = selectedForDeletion.includes(id);
                const name = portion?.food || meal.name;
                return (
                  <TouchableOpacity
                    key={id}
                    accessibilityRole="checkbox"
                    accessibilityLabel={(meal.slot || 'Bữa ăn') + ' · ' + name}
                    accessibilityState={{ checked }}
                    onPress={() => toggleDeleteSelection(id)}
                    style={styles.deleteItem}
                  >
                    <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
                      {checked && <AppIcon name="check" size={15} color={colors.surface} />}
                    </View>
                    <View style={styles.deleteItemCopy}>
                      <Text style={styles.deleteItemName}>{name}</Text>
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
  weekHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.xl, marginBottom: spacing.xs },
  weekEyebrow: { color: colors.muted, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  weekRange: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  dayRow: { alignItems: 'center', justifyContent: 'center', marginTop: 4, marginBottom: 6 },
  dayHeading: { color: colors.text, fontWeight: '800', fontSize: 14, textTransform: 'capitalize', textAlign: 'center' },
  weekdays: { width: '100%', flexDirection: 'row', justifyContent: 'space-between', gap: 5, paddingVertical: 5, paddingHorizontal: 4, paddingBottom: 11, marginBottom: spacing.sm, backgroundColor: colors.surface, borderRadius: 17, borderWidth: 1, borderColor: '#E7EDF6' },
  dayChip: { flex: 1, minWidth: 0, minHeight: 55, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  dayChipSelected: { backgroundColor: colors.primary, shadowColor: colors.primary, shadowOpacity: 0.24, shadowRadius: 5, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
  dayChipPast: { opacity: 0.62 },
  dayChipName: { color: colors.muted, fontSize: 10, textTransform: 'capitalize' },
  dayChipDate: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 2 },
  dayChipTextSelected: { color: 'white' },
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
  cancelEditText: { color: colors.primaryDark, fontSize: 11, lineHeight: 14, fontWeight: '800', textAlign: 'center' },
  confirmEditButton: { flex: 1, minWidth: 0, minHeight: 42, paddingHorizontal: spacing.xs, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.primary },
  confirmEditText: { color: colors.surface, fontSize: 11, lineHeight: 14, fontWeight: '800', textAlign: 'center' },
  actionDisabled: { opacity: 0.45 },
  readOnlyNotice: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.sm, backgroundColor: colors.canvas },
  readOnlyText: { flex: 1, color: colors.muted, fontSize: 12, lineHeight: 17 },
  planWarning: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginBottom: spacing.sm, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.sm, backgroundColor: colors.warningSoft },
  planWarningText: { flex: 1, color: colors.warning, fontSize: 12, lineHeight: 17 },
  mealList: { gap: spacing.xs, paddingTop: spacing.xs, paddingBottom: spacing.sm },
  mealSectionMeta: { gap: spacing.xs, marginTop: spacing.xs },
  mealSectionFacts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  cookingModeRow: { flexDirection: 'row', gap: spacing.xs, marginTop: 2 },
  cookingModePill: {
    minHeight: 32,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cookingModePillActive: {
    borderColor: colors.primary,
    backgroundColor: colors.softBlue,
  },
  cookingModeText: { color: colors.muted, fontSize: 11, fontWeight: '700' },
  cookingModeTextActive: { color: colors.primaryDark, fontWeight: '800' },
  sectionDishes: { gap: spacing.sm },
  sectionEmptyText: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  mealCard: { width: '100%', minHeight: 74, backgroundColor: colors.canvas, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: '#E5ECF8' },
  mealCardEditing: { borderColor: colors.primary },
  mealCardContent: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  mealCardDetails: { flex: 1, minWidth: 0 },
  mealPhoto: { width: 58, height: 58, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 29, backgroundColor: colors.canvas },
  mealSlot: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  mealName: { color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 2 },
  mealFacts: { alignSelf: 'stretch', gap: 2, marginTop: spacing.xs },
  mealFact: { color: colors.muted, fontSize: 11, lineHeight: 15 },
  mealFactValue: { color: colors.text, fontWeight: '700' },
  mealEditItems: { gap: spacing.xs, marginTop: spacing.sm },
  mealEditItem: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xs, borderRadius: radius.sm, backgroundColor: colors.canvas },
  mealEditItemText: { flex: 1, color: colors.text, fontSize: 12, fontWeight: '600' },
  trackerCard: { minHeight: 280, marginTop: spacing.sm, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, shadowColor: '#1D2C49', shadowOpacity: 0.1, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  trackerTitle: { color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: spacing.sm },
  trackerNote: { color: colors.muted, fontSize: 11, lineHeight: 15, marginBottom: spacing.xs },
  referenceCost: { color: colors.primaryDark, fontSize: 13, lineHeight: 18, fontWeight: '800', marginBottom: spacing.xs },
  macroTitle: { color: colors.text, fontSize: 14, fontWeight: '800', marginTop: spacing.md, marginBottom: spacing.sm },
  metricRow: { marginBottom: spacing.sm },
  metricHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.xs },
  metricLabel: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  metricValue: { color: colors.text, fontSize: 10, fontWeight: '700' },
  metricStatus: { color: colors.muted, fontSize: 10, lineHeight: 14 },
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
  recipeFacts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-start', gap: spacing.sm, marginTop: spacing.md, marginBottom: spacing.md },
  recipeFact: { minWidth: '45%', flexDirection: 'row', alignItems: 'center', gap: 5 },
  recipeFactText: { color: colors.text, fontSize: 11, fontWeight: '600', flexShrink: 1 },
  recipeDishName: { color: colors.ink, fontSize: 18, fontWeight: '800', textAlign: 'center', marginTop: spacing.lg },
  recipeSectionTitle: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: spacing.md, marginBottom: spacing.sm },
  recipeIngredients: { gap: spacing.xs, paddingBottom: spacing.xs },
  recipeIngredient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  recipeIngredientDetails: { flex: 1 },
  ingredientName: { color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  ingredientAmount: { color: colors.muted, fontSize: 12, marginTop: spacing.xs },
  recipeEmptyIngredients: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  recipeDescription: { gap: spacing.sm },
  recipeDescriptionText: { color: colors.text, fontSize: 13, lineHeight: 19 },
  recipeDisclaimer: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: spacing.md },
});
