import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import { HomeMealIcon } from '../home/HomeFeatureIcon';
import TextInput from '../../shared/components/ScalableTextInput';
import MotionPressable from '../../shared/components/MotionPressable';
import ModalTransitionView from '../../shared/components/ModalTransitionView';
import ScreenHeader from '../../shared/components/ScreenHeader';
import NutritionLabelReview from './NutritionLabelReview';
import { api } from '../../services/api';
import { recognizeNutritionLabelImage } from '../../services/nutrition-label-ocr';
import { MAX_LABEL_SOURCE_BYTES, NUTRIENT_MAX_PER_100G, parseLabelDecimalInput } from '../../services/nutrition-label-ocr.cjs';
import CroppedReferenceImage from '../../shared/components/CroppedReferenceImage';
import { suggestMealType } from './diary-meal-type.cjs';
import { MAX_FOOD_PRICE_VND, suggestObservedPriceVnd } from './diary-cost.cjs';
import { formatLocalDateKey, getMondayWeek, isFutureLocalDate } from './diary-history.cjs';
import { getDailyMealBudgetVnd } from '../meal-planning/meal-plan-budget.cjs';
import { useHospitalDietRecord } from '../profile/hospital-diet-display';
import { calculateHospitalDietReference } from '../../../../shared/domain/hospital-diet-scaling.cjs';
import { NUTRIENTS } from '../profile/profile-model.cjs';
import { colors, radius } from '../../theme/tokens';

const CHART_BLUE = '#56C1F5';
const DIET_REFERENCE_KEY_MAP = {
  energyKcal: { group: 'dynamicNutrients', key: 'energyKcal' },
  proteinG: { group: 'dynamicNutrients', key: 'protein' },
  fatG: { group: 'dynamicNutrients', key: 'fat' },
  carbohydrateG: { group: 'dynamicNutrients', key: 'carbohydrate' },
  fiberG: { group: 'fixedNutrients', key: 'fiberG' },
};
const MEAL_CARD_ACCENTS = {
  BREAKFAST: { border: '#7CCBF7', iconBg: '#E8F7FF', iconBorder: '#BCE3FA' },
  LUNCH: { border: '#FDBE0F', iconBg: '#FFF8E1', iconBorder: '#FFE082' },
  SNACK: { border: '#8EC0FA', iconBg: '#EEF2FF', iconBorder: '#CBD5FF' },
  DINNER: { border: '#9DB2FA', iconBg: '#E9F0FF', iconBorder: '#BDD2FF' },
};

const FOOD_SEARCH_REFERENCE = require('../../../../assets/design/ui-reference/UI/18. Nhật kí/18.2.png');

const MEAL_TYPES = [
  { value: 'BREAKFAST', label: 'Sáng' },
  { value: 'LUNCH', label: 'Trưa' },
  { value: 'DINNER', label: 'Tối' },
  { value: 'SNACK', label: 'Phụ' },
];
const FOOD_CATEGORIES = [
  { key: 'all', label: 'Tất cả' },
  { key: 'today', label: 'Hôm nay' },
  { key: 'grain', label: 'Cơm & Tinh bột' },
  { key: 'protein', label: 'Thịt & Hải sản' },
  { key: 'vegetable', label: 'Rau củ' },
];
const FOOD_CATEGORY_PATTERNS = {
  grain: /rice|grain|cereal|bread|oat|wheat|corn|cơm|gạo|bún|miến|phở|bánh|xôi|cháo|mỳ|ngũ cốc|yến mạch/i,
  protein: /meat|chicken|beef|pork|fish|seafood|shrimp|poultry|egg|thịt|cá|tôm|trứng|gà|bò|heo|mực|ốc|lươn|cua|đậu phụ|hải sản|món mặn/i,
  vegetable: /vegetable|fruit|lettuce|spinach|carrot|rau|củ|quả|trái|cải|salad|nộm|gỏi|bí|cà chua|dưa|táo|đào|chuối/i,
};
const QUICK_SEARCH_TERMS = ['Cơm', 'Phở', 'Bún', 'Gà', 'Cá', 'Đậu phụ', 'Rau', 'Trái cây'];
const EMPTY_TOTALS = { energyKcal: 0, proteinG: 0, carbohydrateG: 0, fatG: 0, fiberG: 0, sodiumMg: 0 };

function formatVnd(value) {
  return Number.isFinite(value) ? `${Math.round(value).toLocaleString('vi-VN')} ₫` : null;
}

function formatPriceReference(priceReference) {
  if (!priceReference) return '';
  const unit = priceReference.packageBaseUnit || 'g';
  if (priceReference.priceKind === 'category-estimate' && priceReference.priceEstimateRangeVnd) {
    const low = formatVnd(priceReference.priceEstimateRangeVnd.lowVnd);
    const high = formatVnd(priceReference.priceEstimateRangeVnd.highVnd);
    if (low && high) return `Ước tính nhóm ${priceReference.category || ''}: ${low}–${high} / 100 ${unit}`.trim();
  }
  if (Number.isFinite(priceReference.effectivePriceVnd)) {
    const per100 = Number.isFinite(priceReference.pricePer100BaseUnitsVnd)
      ? ` (${formatVnd(priceReference.pricePer100BaseUnitsVnd)} / 100 ${unit})`
      : '';
    return `Quan sát WinMart (không rõ ngày chụp): ${formatVnd(priceReference.effectivePriceVnd)}${per100}`;
  }
  return '';
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function getDeviceDateTime() {
  const now = new Date();
  return {
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
  };
}

function getDeviceTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function shiftDate(date, days) {
  const shifted = new Date(`${date}T12:00:00.000Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

function dateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dateFromKey(value) {
  return new Date(`${value}T12:00:00`);
}

function formatDiaryDate(value) {
  const [year, month, day] = value.split('-');
  const weekday = new Intl.DateTimeFormat('vi-VN', { weekday: 'long' }).format(dateFromKey(value));
  return `${weekday}, ${day}/${month}/${year}`;
}

function getCalendarDates(monthKey) {
  const month = dateFromKey(monthKey);
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1, 12);
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const firstCell = new Date(month.getFullYear(), month.getMonth(), 1 - mondayOffset, 12);
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(firstCell);
    date.setDate(firstCell.getDate() + index);
    return { key: dateKey(date), inMonth: date.getMonth() === month.getMonth() };
  });
}

function localTimestamp(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const local = new Date(`${date}T${time}:00`);
  if (!Number.isFinite(local.getTime())
    || local.getFullYear() !== Number(date.slice(0, 4))
    || local.getMonth() + 1 !== Number(date.slice(5, 7))
    || local.getDate() !== Number(date.slice(8, 10))
    || local.getHours() !== Number(time.slice(0, 2))
    || local.getMinutes() !== Number(time.slice(3, 5))) return null;

  const offsetMinutes = -local.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absoluteOffset = Math.abs(offsetMinutes);
  return `${date}T${time}:00${sign}${pad(Math.floor(absoluteOffset / 60))}:${pad(absoluteOffset % 60)}`;
}

function formatMealType(value) {
  return MEAL_TYPES.find(meal => meal.value === value)?.label || 'Bữa ăn';
}

function formatEntryTime(entry) {
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: entry.timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(entry.consumedAt));
}

function createIdempotencyKey() {
  return `diary-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function displayValue(value) {
  return Number.isFinite(value) ? value : '—';
}

function formatMoney(value) {
  return `${Number(value).toLocaleString('vi-VN')} ₫`;
}

function createEmptyNutritionLabel() {
  return {
    name: '',
    ingredients: '',
    netWeightG: '',
    basisAmountG: '100',
    nutrients: Object.fromEntries(NUTRIENTS.map(nutrient => [nutrient.key, ''])),
  };
}

function normalizeNutritionLabelDraft(draft) {
  const name = draft.name.trim();
  const ingredients = draft.ingredients.trim();
  const round3 = value => Math.round((value + Number.EPSILON) * 1000) / 1000;
  const rawNetWeightG = parseLabelDecimalInput(draft.netWeightG);
  const rawBasisAmountG = parseLabelDecimalInput(draft.basisAmountG);
  if (!name || name.length > 160) return { error: 'Hãy nhập tên món từ 1 đến 160 ký tự.' };
  if (ingredients.length > 2000) return { error: 'Thành phần không được dài quá 2000 ký tự.' };
  if (rawNetWeightG === null || rawNetWeightG < 0.001 || rawNetWeightG > 5000) return { error: 'Khối lượng tịnh cần từ 0,001 đến 5000 g.' };
  if (rawBasisAmountG === null || rawBasisAmountG < 0.001 || rawBasisAmountG > 5000) return { error: 'Cơ sở dinh dưỡng cần từ 0,001 đến 5000 g.' };
  const netWeightG = round3(rawNetWeightG);
  const basisAmountG = round3(rawBasisAmountG);
  const nutrients = {};
  for (const nutrient of NUTRIENTS) {
    const raw = draft.nutrients[nutrient.key].trim();
    const parsed = raw === '' ? null : parseLabelDecimalInput(raw);
    if (raw !== '' && parsed === null) return { error: `Giá trị ${nutrient.label} cần là số không âm.` };
    const value = parsed === null ? null : round3(parsed);
    if (value !== null) {
      const per100g = round3((value * 100) / basisAmountG);
      if (per100g > NUTRIENT_MAX_PER_100G[nutrient.key]) {
        return { error: `Giá trị ${nutrient.label} vượt giới hạn hợp lệ trên 100 g. Hãy kiểm tra lại đơn vị và cơ sở khối lượng.` };
      }
    }
    nutrients[nutrient.key] = value;
  }
  if (nutrients.energyKcal === null) return { error: 'Hãy nhập năng lượng trên nhãn theo kcal hoặc kJ đã quy đổi.' };
  return { value: { name, ingredients, netWeightG, basisAmountG, nutrients } };
}

function sourceEdition(food) {
  const edition = food.source?.edition;
  if (!edition || /not-recorded|unknown/i.test(edition)) return 'edition không ghi nhận';
  return `edition ${edition}`;
}

function sourceLine(food) {
  const source = food.source || {};
  const name = source.label || source.name || 'Nguồn chưa ghi';
  const recordId = source.recordId || source.sourceRecordId;
  return `Nguồn: ${name}${recordId ? ` · #${recordId}` : ''} · ${sourceEdition(food)}`;
}

function foodIllustration(food) {
  const name = `${food?.name || ''}`.toLocaleLowerCase('vi-VN');
  if (/trứng|egg/.test(name)) return 'egg';
  if (/cơm|gạo|rice|bún|phở|bread|bánh/.test(name)) return 'wheat';
  if (/cá|fish|seafood/.test(name)) return 'fish';
  if (/gà|chicken|thịt|beef|pork/.test(name)) return 'drumstick';
  if (/rau|cải|vegetable|spinach/.test(name)) return 'leafy-green';
  return 'soup';
}

function foodReferenceCrop(food) {
  const name = `${food?.name || ''}`.toLocaleLowerCase('vi-VN');
  if (/gạo|cơm|rice|grain/.test(name)) return { x: 16, y: 334, width: 42 };
  if (/gà|chicken|poultry/.test(name)) return { x: 16, y: 428, width: 42 };
  if (/rau|cải|canh|vegetable/.test(name)) return { x: 16, y: 520, width: 42 };
  if (/trứng|egg/.test(name)) return { x: 16, y: 612, width: 42 };
  return null;
}

function FoodThumbnail({ food, size }) {
  const crop = foodReferenceCrop(food);
  return crop
    ? <CroppedReferenceImage source={FOOD_SEARCH_REFERENCE} crop={crop} size={size} radius={size * 0.2} />
    : <AppIcon name={foodIllustration(food)} size={size * 0.56} color={colors.primary} />;
}

function resolveNutrientRange(metricKey, dietReference, profile) {
  const mapping = DIET_REFERENCE_KEY_MAP[metricKey];
  const dietItem = mapping && dietReference?.[mapping.group]
    ? dietReference[mapping.group].find(item => item.key === mapping.key)
    : null;
  const hardLimit = profile?.hardLimits?.[metricKey];
  const max = Number.isFinite(dietItem?.max) && dietItem.max > 0
    ? dietItem.max
    : (Number.isFinite(hardLimit?.max) && hardLimit.max > 0 ? hardLimit.max : null);
  const min = Number.isFinite(dietItem?.min)
    ? dietItem.min
    : (Number.isFinite(hardLimit?.min) ? hardLimit.min : undefined);
  return { min, max };
}

function computeBarProgress(value, min, max, fallbackLargest = 0) {
  const valid = Number.isFinite(value) && value >= 0;
  const hasMaximum = Number.isFinite(max) && max > 0;
  const width = !valid
    ? '0%'
    : hasMaximum
      ? (value > 0 ? `${Math.min(100, Math.round((value / max) * 90))}%` : '0%')
      : (fallbackLargest > 0 ? `${Math.max(4, Math.round((value / fallbackLargest) * 100))}%` : '0%');
  const outside = valid && value > 0 && ((min !== undefined && value < min) || (hasMaximum && value > max));
  return { width, color: outside ? colors.warningChart : CHART_BLUE };
}

function MacroSummary({ totals, dietReference, profile }) {
  const macros = [
    { key: 'proteinG', label: 'Chất đạm (Protein)' },
    { key: 'fatG', label: 'Chất béo (Lipid)' },
    { key: 'carbohydrateG', label: 'Tinh bột (Glucid)' },
    { key: 'fiberG', label: 'Chất xơ' },
  ];
  const largest = Math.max(0, ...macros.map(item => totals?.[item.key]).filter(Number.isFinite));
  return <View style={styles.macroGrid}>{macros.map(item => {
    const value = totals?.[item.key];
    const { min, max } = resolveNutrientRange(item.key, dietReference, profile);
    const { width, color } = computeBarProgress(value, min, max, largest);
    return <View key={item.key} testID={item.key === 'fiberG' ? 'diary-fiber-tile' : undefined} style={styles.macroItem}>
      <Text style={styles.macroName}>{item.label}</Text>
      <Text style={styles.macroValue}>{displayValue(value)}<Text style={styles.macroUnit}> g</Text></Text>
      <View accessibilityRole="progressbar" accessibilityLabel={`${item.label}, tỷ lệ tương đối`} style={styles.macroTrack}>
        <View testID={`diary-macro-fill-${item.key}`} style={[styles.macroFill, { width, backgroundColor: color }]} />
      </View>
    </View>;
  })}</View>;
}

function resolveInitialDiaryDate(initialDate, fallbackToday) {
  return typeof initialDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) && !isFutureLocalDate(initialDate)
    ? initialDate
    : fallbackToday;
}

function roundMacroValue(value) {
  return Number.isFinite(value) ? Math.round(value * 10) / 10 : null;
}

function mealTypeFromSlot(slot) {
  if (slot === 'Bữa sáng') return 'BREAKFAST';
  if (slot === 'Bữa trưa') return 'LUNCH';
  if (slot === 'Bữa tối') return 'DINNER';
  if (slot === 'Bữa phụ' || slot === 'Bữa phụ sáng' || slot === 'Bữa phụ chiều') return 'SNACK';
  return null;
}

function normalizePlanSlot(slot) {
  if (slot === 'Bữa phụ sáng' || slot === 'Bữa phụ chiều') return 'Bữa phụ';
  return slot || null;
}

function mealSourceFromPlan(homeCookedMeals, targetDate, slot) {
  const normalizedSlot = normalizePlanSlot(slot);
  if (!normalizedSlot) return null;
  return homeCookedMeals?.[targetDate]?.[normalizedSlot] ? 'home_cooked' : 'eat_out';
}

function extractPlannedFoodsForDate(weeklyMenus, targetDate) {
  const dayPlan = weeklyMenus?.[targetDate];
  const meals = Array.isArray(dayPlan?.plan) ? dayPlan.plan : [];
  const seenIds = new Set();
  const items = [];
  for (const meal of meals) {
    const portions = Array.isArray(meal?.portions) ? meal.portions : [];
    for (const portion of portions) {
      const foodId = typeof portion?.foodId === 'string' ? portion.foodId.trim() : '';
      const foodName = typeof portion?.food === 'string' ? portion.food.trim() : '';
      if (!foodId || !foodName || seenIds.has(foodId)) continue;
      seenIds.add(foodId);
      const amount = Number.isFinite(portion.grams) && portion.grams > 0 ? portion.grams : 100;
      items.push({
        id: foodId,
        name: foodName,
        mealSlot: meal?.slot || null,
        basis: { amount, unit: 'g' },
        nutrition: {
          values: {
            energyKcal: { value: Number.isFinite(portion.nutrients?.energyKcal) ? Math.round(portion.nutrients.energyKcal) : null },
            proteinG: { value: roundMacroValue(portion.nutrients?.proteinG) },
            carbohydrateG: { value: roundMacroValue(portion.nutrients?.carbohydrateG) },
            fatG: { value: roundMacroValue(portion.nutrients?.fatG) },
          },
        },
      });
    }
  }
  return items;
}

export default function DiaryScreen({ initialDate = null, profile = null, weeklyMenus = null, homeCookedMeals = null, onTodayDataLoaded, onDiaryMutation, onBack }) {
  const hospitalDietRecord = useHospitalDietRecord(profile);
  const dietReference = useMemo(
    () => (hospitalDietRecord ? calculateHospitalDietReference(hospitalDietRecord, profile) : null),
    [hospitalDietRecord, profile],
  );
  const [initialDateTime] = useState(getDeviceDateTime);
  const resolvedInitialDate = resolveInitialDiaryDate(initialDate, initialDateTime.date);
  const [selectedDate, setSelectedDate] = useState(resolvedInitialDate);
  const [dateDraft, setDateDraft] = useState(resolvedInitialDate);
  const [time, setTime] = useState(initialDateTime.time);
  const [timeZone] = useState(getDeviceTimeZone);
  const [monthlyBudgetVnd, setMonthlyBudgetVnd] = useState(null);
  const [entries, setEntries] = useState([]);
  const [totals, setTotals] = useState(EMPTY_TOTALS);
  const [hasEntries, setHasEntries] = useState(false);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [reloadCount, setReloadCount] = useState(0);
  const [query, setQuery] = useState('');
  const [foods, setFoods] = useState([]);
  const [catalogInfo, setCatalogInfo] = useState(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [loadedWeeklyMenus, setLoadedWeeklyMenus] = useState({});
  const [todayMenuLoading, setTodayMenuLoading] = useState(false);
  const [selectedFood, setSelectedFood] = useState(null);
  const [selectedFoods, setSelectedFoods] = useState([]);
  const [portionIndex, setPortionIndex] = useState(0);
  const [showAddFood, setShowAddFood] = useState(false);
  const [addStep, setAddStep] = useState('search');
  const [foodCategory, setFoodCategory] = useState('all');
  const [grams, setGrams] = useState('100');
  const [foodPriceVnd, setFoodPriceVnd] = useState('');
  const [mealSource, setMealSource] = useState('home_cooked');
  const [priceLookupState, setPriceLookupState] = useState('idle');
  const [priceSuggested, setPriceSuggested] = useState(false);
  const [mealType, setMealType] = useState(() => suggestMealType(Number(initialDateTime.time.slice(0, 2))));
  const [notes, setNotes] = useState('');
  const [labelDraft, setLabelDraft] = useState(null);
  const [labelImageUri, setLabelImageUri] = useState(null);
  const [labelBusy, setLabelBusy] = useState(false);
  const [labelError, setLabelError] = useState('');
  const [scanSheetVisible, setScanSheetVisible] = useState(false);
  const [openedDirectlyToLabel, setOpenedDirectlyToLabel] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [mutationLoading, setMutationLoading] = useState(false);
  const [mutationError, setMutationError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [datePickerVisible, setDatePickerVisible] = useState(false);
  const [pickerMonth, setPickerMonth] = useState(() => `${resolvedInitialDate.slice(0, 7)}-01`);
  const [weekPagerWidth, setWeekPagerWidth] = useState(0);
  const prevInitialDateRef = useRef(initialDate);
  const loadSequence = useRef(0);
  const priceLookupSequence = useRef(0);
  const priceManuallyEdited = useRef(false);
  const createIntent = useRef(null);
  const labelImageMetaRef = useRef(null);
  const weekPagerRef = useRef(null);
  const weekPagerResettingRef = useRef(false);
  const pendingWeekSnapRef = useRef(true);
  const weekDates = getMondayWeek(dateFromKey(selectedDate));
  const todayKey = formatLocalDateKey(new Date());
  const nextWeekDate = shiftDate(weekDates[0].date, 7);
  const canAdvanceWeek = nextWeekDate <= todayKey;
  const weekPages = [
    { key: 'previous', dates: getMondayWeek(dateFromKey(shiftDate(selectedDate, -7))) },
    { key: 'current', dates: weekDates },
    ...(canAdvanceWeek ? [{ key: 'next', dates: getMondayWeek(dateFromKey(nextWeekDate)) }] : []),
  ];
  const calendarDates = getCalendarDates(pickerMonth);
  const calendarMonthLabel = new Intl.DateTimeFormat('vi-VN', { month: 'long', year: 'numeric' }).format(dateFromKey(pickerMonth));
  const canAddEntry = !isFutureLocalDate(selectedDate);
  const canAdvancePickerMonth = pickerMonth.slice(0, 7) < todayKey.slice(0, 7);

  useLayoutEffect(() => {
    pendingWeekSnapRef.current = true;
    if (weekPagerWidth > 0) {
      weekPagerRef.current?.scrollTo({ x: weekPagerWidth, y: 0, animated: false });
    }
  }, [weekPagerWidth, weekDates[0].date]);

  useEffect(() => {
    if (weekPagerWidth <= 0 || typeof requestAnimationFrame !== 'function') return undefined;
    const frameId = requestAnimationFrame(() => {
      if (pendingWeekSnapRef.current && weekPagerWidth > 0) {
        weekPagerRef.current?.scrollTo({ x: weekPagerWidth, y: 0, animated: false });
      }
    });
    return () => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frameId);
    };
  }, [weekPagerWidth, weekDates[0].date]);

  function handleWeekPagerContentSizeChange(contentWidth) {
    if (weekPagerWidth > 0 && pendingWeekSnapRef.current && contentWidth >= weekPagerWidth * 2 - 1) {
      pendingWeekSnapRef.current = false;
      weekPagerRef.current?.scrollTo({ x: weekPagerWidth, y: 0, animated: false });
    }
  }

  function handleWeekPagerMomentumEnd(event) {
    if (!weekPagerWidth || weekPagerResettingRef.current) return;
    const pageIndex = Math.round(event.nativeEvent.contentOffset.x / weekPagerWidth);
    if (pageIndex === 0) {
      weekPagerResettingRef.current = true;
      setSelectedDate(shiftDate(selectedDate, -7));
      return;
    }
    if (pageIndex === 2 && canAdvanceWeek) {
      weekPagerResettingRef.current = true;
      setSelectedDate(shiftDate(selectedDate, 7));
      return;
    }
    weekPagerResettingRef.current = true;
    weekPagerRef.current?.scrollTo({ x: weekPagerWidth, y: 0, animated: false });
  }

  function handleWeekPagerDragStart() {
    pendingWeekSnapRef.current = false;
    weekPagerResettingRef.current = false;
  }

  function handleWeekPagerLayout(event) {
    const width = event.nativeEvent.layout.width;
    if (width > 0) setWeekPagerWidth(current => (current === width ? current : width));
  }

  useEffect(() => {
    if (prevInitialDateRef.current === initialDate) return;
    prevInitialDateRef.current = initialDate;
    const nextDate = resolveInitialDiaryDate(initialDate, getDeviceDateTime().date);
    setSelectedDate(nextDate);
    setDateDraft(nextDate);
    setPickerMonth(`${nextDate.slice(0, 7)}-01`);
  }, [initialDate]);

  useEffect(() => {
    if (typeof api?.getMyPersonalization !== 'function') return undefined;
    let active = true;
    Promise.resolve()
      .then(() => api.getMyPersonalization())
      .then(result => {
        if (!active) return;
        const budget = result?.preferences?.monthlyBudgetVnd;
        setMonthlyBudgetVnd(Number.isSafeInteger(budget) ? budget : null);
      })
      .catch(() => { /* Budget display remains optional when personalization is unavailable. */ });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const sequence = ++loadSequence.current;
    setListLoading(true);
    setListError('');
    api.getMyMealEntries({ date: selectedDate, timeZone })
      .then(result => {
        if (sequence !== loadSequence.current) return;
        const nextEntries = Array.isArray(result?.items) ? result.items : [];
        const nextTotals = result?.totals || EMPTY_TOTALS;
        setEntries(nextEntries);
        setTotals(nextTotals);
        const nextHasEntries = result?.hasEntries === true || nextEntries.length > 0;
        setHasEntries(nextHasEntries);
        onTodayDataLoaded?.(selectedDate, nextEntries, nextTotals, nextHasEntries);
      })
      .catch(error => {
        if (sequence === loadSequence.current) setListError(error?.message || 'Không tải được nhật ký. Hãy thử lại.');
      })
      .finally(() => {
        if (sequence === loadSequence.current) setListLoading(false);
      });
    return () => { loadSequence.current += 1; };
  }, [selectedDate, timeZone, reloadCount]);

  function applyFoodListResponse(result) {
    setFoods(Array.isArray(result?.items) ? result.items : []);
    setCatalogInfo(result?.catalogVersion ? {
      version: result.catalogVersion,
      status: result.environmentScope === 'development-and-test-only' ? 'snapshot' : 'live',
      notice: result.notice || 'Kết quả từ nguồn dữ liệu đã đăng ký.',
      limitations: result.limitations || [],
    } : null);
  }

  useEffect(() => {
    if (!selectedFood || addStep !== 'portion' || editingId) {
      setPriceLookupState('idle');
      return undefined;
    }
    const sequence = ++priceLookupSequence.current;
    setPriceLookupState('loading');
    api.searchDatasetPrices({ q: selectedFood.name, limit: 25, offset: 0 }).then(result => {
      if (sequence !== priceLookupSequence.current) return;
      const suggested = suggestObservedPriceVnd(result?.items, selectedFood.name, Number(grams));
      if (suggested !== null && !priceManuallyEdited.current) {
        setFoodPriceVnd(String(suggested));
        setPriceSuggested(true);
        setPriceLookupState('available');
      } else {
        setPriceSuggested(false);
        setPriceLookupState('missing');
      }
    }).catch(() => {
      if (sequence === priceLookupSequence.current) {
        setPriceSuggested(false);
        setPriceLookupState('error');
      }
    });
    return () => { priceLookupSequence.current += 1; };
  }, [selectedFood?.id, selectedFood?.name, grams, addStep, editingId]);

  async function searchFoods(overrideQuery) {
    const term = typeof overrideQuery === 'string' ? overrideQuery.trim() : query.trim();
    if (typeof overrideQuery === 'string') setQuery(overrideQuery);
    setSearchLoading(true);
    setSearchError('');
    setSuccessMessage('');
    try {
      const result = await api.searchSourcedFoods(term);
      applyFoodListResponse(result);
    } catch (error) {
      setSearchError(error?.message || 'Không tìm được thực phẩm. Hãy kiểm tra kết nối rồi thử lại.');
    } finally {
      setSearchLoading(false);
    }
  }

  async function loadInitialFoods() {
    if (typeof api.browseSourcedFoods !== 'function') return;
    setSearchLoading(true);
    setSearchError('');
    try {
      const result = await api.browseSourcedFoods({ page: 1 });
      applyFoodListResponse(result);
    } catch {
      /* Allow manual search retry if initial browse is unavailable. */
    } finally {
      setSearchLoading(false);
    }
  }

  function prepareAddDraftState({ clearFeedback = true } = {}) {
    setDateDraft(selectedDate);
    setFoodCategory('all');
    setSelectedFood(null);
    setSelectedFoods([]);
    setPortionIndex(0);
    setGrams('100');
    setFoodPriceVnd('');
    setMealSource('home_cooked');
    setPriceSuggested(false);
    setPriceLookupState('idle');
    priceManuallyEdited.current = false;
    setMealType(suggestMealType(Number(time.slice(0, 2))));
    setNotes('');
    setLabelDraft(null);
    setLabelImageUri(null);
    labelImageMetaRef.current = null;
    setLabelError('');
    setEditingId(null);
    if (clearFeedback) {
      setMutationError('');
      setSuccessMessage('');
    }
  }

  async function processNutritionLabelImage(uri, { preserveMeta = false, base64, mimeType } = {}) {
    setLabelError('');
    try {
      const ocrOptions = base64 || mimeType
        ? { ...(base64 ? { base64 } : {}), ...(mimeType ? { mimeType } : {}) }
        : null;
      const result = ocrOptions
        ? await recognizeNutritionLabelImage(uri, ocrOptions)
        : await recognizeNutritionLabelImage(uri);
      const netWeightG = Number.isFinite(result?.netWeightG) ? String(result.netWeightG) : '';
      setLabelDraft({
        name: typeof result?.name === 'string' ? result.name : '',
        ingredients: typeof result?.ingredients === 'string' ? result.ingredients : '',
        netWeightG,
        basisAmountG: Number.isFinite(result?.basisAmountG) ? String(result.basisAmountG) : '100',
        nutrients: Object.fromEntries(NUTRIENTS.map(nutrient => [
          nutrient.key,
          Number.isFinite(result?.nutrients?.[nutrient.key]) ? String(result.nutrients[nutrient.key]) : '',
        ])),
      });
      if (!preserveMeta) setGrams(netWeightG || '100');
      setAddStep('labelReview');
    } catch (error) {
      if (!preserveMeta) {
        setLabelDraft(createEmptyNutritionLabel());
        setGrams('100');
      } else {
        setLabelDraft(current => current || createEmptyNutritionLabel());
      }
      setLabelError(error?.message || 'Chưa nhận diện được nhãn. Bạn có thể nhập thông tin thủ công.');
      setAddStep('labelReview');
    }
  }

  async function chooseNutritionLabel(useCamera, { fromOverview = false, preserveMeta = false } = {}) {
    setScanSheetVisible(false);
    setLabelBusy(true);
    setLabelError('');
    if (fromOverview) setMutationError('');
    const reportError = message => {
      if (fromOverview && !showAddFood) setMutationError(message);
      else setLabelError(message);
    };
    try {
      let result;
      if (useCamera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          reportError('Bạn chưa cấp quyền camera. Hãy cấp quyền trong Cài đặt thiết bị hoặc chọn ảnh có sẵn.');
          return;
        }
        result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: false, exif: false, base64: true });
      } else {
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'], allowsMultipleSelection: false, quality: 0.85, exif: false, base64: true,
          preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode?.Compatible,
        });
      }
      if (result?.canceled) return;
      const asset = result?.assets?.[0];
      if (!asset?.uri) {
        reportError('Không nhận được ảnh. Hãy thử chụp hoặc chọn lại.');
        return;
      }
      if (asset.fileSize && asset.fileSize > MAX_LABEL_SOURCE_BYTES) {
        reportError('Ảnh vượt quá giới hạn 8 MB. Hãy chụp gần hơn hoặc chọn ảnh nhỏ hơn.');
        return;
      }
      if (fromOverview && !showAddFood) {
        prepareAddDraftState();
        setOpenedDirectlyToLabel(true);
        setShowAddFood(true);
      }
      setLabelImageUri(asset.uri);
      labelImageMetaRef.current = asset.base64 || asset.mimeType
        ? { base64: asset.base64 || null, mimeType: asset.mimeType || '' }
        : null;
      await processNutritionLabelImage(asset.uri, { preserveMeta, base64: asset.base64, mimeType: asset.mimeType });
    } catch (error) {
      reportError(error?.message || 'Không thể mở ảnh trên thiết bị. Hãy thử lại.');
    } finally {
      setLabelBusy(false);
    }
  }

  function enterManualNutritionLabel({ fromOverview = false } = {}) {
    setScanSheetVisible(false);
    if (fromOverview && !showAddFood) {
      prepareAddDraftState();
      setOpenedDirectlyToLabel(true);
      setShowAddFood(true);
    }
    setLabelImageUri(null);
    labelImageMetaRef.current = null;
    setLabelDraft(createEmptyNutritionLabel());
    setLabelError('');
    setGrams('100');
    setAddStep('labelReview');
  }

  function openScanSheetFromOverview() {
    if (!canAddEntry) {
      setMutationError('Không thể ghi nhật ký cho ngày chưa đến.');
      return;
    }
    setMutationError('');
    setSuccessMessage('');
    setScanSheetVisible(true);
  }

  async function retryNutritionLabelRecognition() {
    if (!labelImageUri) return;
    setLabelBusy(true);
    try {
      await processNutritionLabelImage(labelImageUri, {
        preserveMeta: Boolean(editingId),
        base64: labelImageMetaRef.current?.base64,
        mimeType: labelImageMetaRef.current?.mimeType,
      });
    }
    finally { setLabelBusy(false); }
  }

  function openAddFood() {
    if (!canAddEntry) {
      setMutationError('Không thể ghi nhật ký cho ngày chưa đến.');
      return;
    }
    prepareAddDraftState();
    setOpenedDirectlyToLabel(false);
    setShowAddFood(true);
    setAddStep('search');
    if (!foods.length && !query.trim() && typeof api.browseSourcedFoods === 'function') {
      loadInitialFoods();
    }
  }

  function resetForm() {
    prepareAddDraftState({ clearFeedback: false });
    setOpenedDirectlyToLabel(false);
    setScanSheetVisible(false);
    setShowAddFood(false);
    setAddStep('search');
  }

  function startEditing(entry) {
    const localParts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(entry.consumedAt)).map(part => [part.type, part.value]));
    const entryDate = `${localParts.year}-${localParts.month}-${localParts.day}`;
    if (isFutureLocalDate(entryDate)) return;
    if (entryDate !== selectedDate) {
      setEntries([]);
      setTotals(EMPTY_TOTALS);
    }
    setSelectedDate(entryDate);
    setDateDraft(entryDate);
    setTime(`${localParts.hour}:${localParts.minute}`);
    const labelSnapshot = entry.source?.id === 'user-entered-label' ? entry.foodSnapshot?.labelNutrition : null;
    if (labelSnapshot) {
      setSelectedFood(null);
      setLabelImageUri(null);
      labelImageMetaRef.current = null;
      setLabelError('');
      setLabelDraft({
        name: entry.foodName,
        ingredients: entry.foodSnapshot?.ingredients || '',
        netWeightG: String(entry.foodSnapshot?.netWeightG ?? entry.portion.amount),
        basisAmountG: String(labelSnapshot.basis?.amount || 100),
        nutrients: Object.fromEntries(NUTRIENTS.map(nutrient => [nutrient.key, labelSnapshot.values?.[nutrient.key]?.value == null ? '' : String(labelSnapshot.values[nutrient.key].value)])),
      });
    } else {
      setSelectedFood({
        id: entry.foodId,
        name: entry.foodName,
        category: entry.foodSnapshot?.category || null,
        source: entry.source,
        nutrition: entry.foodSnapshot?.nutrition,
        basis: entry.foodSnapshot?.basis,
        recipeDraft: entry.foodSnapshot?.recipeDraft || null,
        priceReference: entry.foodSnapshot?.priceReference || null,
      });
      setLabelDraft(null);
      setLabelImageUri(null);
      setLabelError('');
    }
    setSelectedFoods([]);
    setPortionIndex(0);
    setGrams(String(entry.portion.amount));
    setFoodPriceVnd(entry.foodPriceVnd == null ? '' : String(entry.foodPriceVnd));
    setMealSource(labelSnapshot ? 'home_cooked' : (entry.mealSource || 'home_cooked'));
    setPriceSuggested(false);
    setPriceLookupState('idle');
    priceManuallyEdited.current = true;
    setMealType(entry.mealType);
    setNotes(entry.notes || '');
    setEditingId(entry.id);
    setShowAddFood(true);
    setAddStep(labelSnapshot ? 'labelReview' : 'portion');
    setMutationError('');
    setSuccessMessage('');
  }

  async function saveEntry() {
    if (isFutureLocalDate(dateDraft)) {
      setMutationError('Không thể ghi nhật ký cho ngày chưa đến.');
      setSuccessMessage('');
      return;
    }
    const normalizedLabel = labelDraft ? normalizeNutritionLabelDraft(labelDraft) : null;
    if (normalizedLabel?.error) {
      setMutationError(normalizedLabel.error);
      setSuccessMessage('');
      return;
    }
    const nutritionLabel = normalizedLabel?.value || null;
    const amount = nutritionLabel ? parseLabelDecimalInput(grams) : Number(grams);
    const consumedAt = localTimestamp(dateDraft, time);
    if ((!selectedFood && !nutritionLabel) || !Number.isFinite(amount) || amount <= 0 || amount > 5000 || !consumedAt) {
      setMutationError(!consumedAt
        ? 'Ngày hoặc giờ không hợp lệ trong múi giờ thiết bị.'
        : 'Chọn thực phẩm và nhập khẩu phần từ lớn hơn 0 đến 5000 g.');
      setSuccessMessage('');
      return;
    }
    const normalizedPrice = foodPriceVnd.trim() === '' ? null : Number(foodPriceVnd);
    if (normalizedPrice !== null && (!/^\d{1,9}$/.test(foodPriceVnd) || !Number.isSafeInteger(normalizedPrice) || normalizedPrice < 0 || normalizedPrice > MAX_FOOD_PRICE_VND)) {
      setMutationError(`Giá món ăn cần là số đồng từ 0 đến ${MAX_FOOD_PRICE_VND.toLocaleString('vi-VN')}.`);
      setSuccessMessage('');
      return;
    }

    const payload = {
      ...(nutritionLabel ? { nutritionLabel } : { foodId: selectedFood.id }),
      portion: { amount, unit: 'g' },
      mealType,
      foodPriceVnd: normalizedPrice,
      mealSource: nutritionLabel ? null : mealSource,
      consumedAt,
      timeZone,
      notes: notes.trim() || null,
    };
    setMutationLoading(true);
    setMutationError('');
    setSuccessMessage('');
    try {
      if (editingId) {
        await api.updateMyMealEntry(editingId, payload);
      } else {
        const signature = JSON.stringify(payload);
        if (createIntent.current?.signature !== signature) {
          createIntent.current = { signature, key: createIdempotencyKey() };
        }
        await api.createMyMealEntry(payload, createIntent.current.key);
        createIntent.current = null;
      }
      onDiaryMutation?.();
      const nextFoods = editingId || nutritionLabel ? [] : selectedFoods.filter(food => food.id !== selectedFood.id);
      if (nextFoods.length) {
        const nextFood = nextFoods[0];
        setSelectedFoods(nextFoods);
        setSelectedFood(nextFood);
        setGrams(String(nextFood.grams || (nextFood.basis?.unit === 'g' ? nextFood.basis.amount : 100)));
        const nextPlannedMealType = mealTypeFromSlot(nextFood?.mealSlot);
        if (nextPlannedMealType) setMealType(nextPlannedMealType);
        const nextPlannedMealSource = mealSourceFromPlan(homeCookedMeals, todayKey, nextFood?.mealSlot);
        if (nextPlannedMealSource) setMealSource(nextPlannedMealSource);
        setFoodPriceVnd('');
        setPriceSuggested(false);
        setPriceLookupState('idle');
        priceManuallyEdited.current = false;
        setNotes('');
        setPortionIndex(value => value + 1);
        setSuccessMessage('Đã lưu món. Tiếp tục định lượng món còn lại.');
      } else {
        if (dateDraft !== selectedDate) setSelectedDate(dateDraft);
        setSuccessMessage(editingId ? 'Đã cập nhật nhật ký.' : '');
        resetForm();
      }
      setReloadCount(value => value + 1);
    } catch (error) {
      setMutationError(error?.message || 'Chưa lưu được dữ liệu lên máy chủ. Hãy thử lại.');
    } finally {
      setMutationLoading(false);
    }
  }

  function deleteEntry(entry) {
    setDeleteTarget(entry);
  }

  async function confirmDeleteEntry() {
    if (!deleteTarget || mutationLoading) return;
    const entry = deleteTarget;
    setMutationLoading(true);
    setMutationError('');
    setSuccessMessage('');
    try {
      await api.deleteMyMealEntry(entry.id);
      setDeleteTarget(null);
      onDiaryMutation?.();
      setSuccessMessage('Đã xóa bản ghi.');
      setReloadCount(value => value + 1);
    } catch (error) {
      setDeleteTarget(null);
      setMutationError(error?.message || 'Chưa xóa được bản ghi trên máy chủ. Hãy thử lại.');
    } finally {
      setMutationLoading(false);
    }
  }

  function openDatePicker() {
    const date = dateFromKey(selectedDate);
    setPickerMonth(dateKey(new Date(date.getFullYear(), date.getMonth(), 1, 12)));
    setDatePickerVisible(true);
  }

  function changePickerMonth(months) {
    const month = dateFromKey(pickerMonth);
    const nextMonth = dateKey(new Date(month.getFullYear(), month.getMonth() + months, 1, 12));
    if (nextMonth.slice(0, 7) > todayKey.slice(0, 7)) return;
    setPickerMonth(nextMonth);
  }

  function chooseCalendarDate(date) {
    selectDate(date);
    setDatePickerVisible(false);
  }

  function selectDate(date) {
    if (isFutureLocalDate(date)) return;
    setSelectedDate(date);
    clearDateFeedback();
  }

  function clearDateFeedback() {
    setEntries([]);
    setTotals(EMPTY_TOTALS);
    setHasEntries(false);
    setSuccessMessage('');
    setMutationError('');
  }

  function adjustPortion(amount) {
    setGrams(String(Math.max(1, Math.min(5000, amount))));
    setMutationError('');
  }

  const resolvedWeeklyMenus = weeklyMenus?.[todayKey]
    ? weeklyMenus
    : loadedWeeklyMenus?.[todayKey]
      ? loadedWeeklyMenus
      : (weeklyMenus && Object.keys(weeklyMenus).length > 0 ? weeklyMenus : loadedWeeklyMenus);

  useEffect(() => {
    if (!showAddFood || addStep !== 'search' || foodCategory !== 'today') return undefined;
    if (weeklyMenus?.[todayKey] || loadedWeeklyMenus?.[todayKey] || typeof api.getMyMealPlans !== 'function') return undefined;
    let active = true;
    setTodayMenuLoading(true);
    Promise.resolve()
      .then(() => api.getMyMealPlans({ limit: 50, offset: 0 }))
      .then(data => {
        if (!active) return;
        const restored = {};
        for (const item of Array.isArray(data?.items) ? data.items : []) {
          const scheduledDate = item?.plan?.metadata?.scheduledDate;
          if (scheduledDate && !restored[scheduledDate] && Array.isArray(item?.plan?.plan) && item.plan.plan.length > 0) {
            restored[scheduledDate] = item.plan;
          }
        }
        setLoadedWeeklyMenus(restored);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setTodayMenuLoading(false);
      });
    return () => { active = false; };
  }, [showAddFood, addStep, foodCategory, todayKey, weeklyMenus, loadedWeeklyMenus]);

  const todayPlannedFoods = useMemo(
    () => extractPlannedFoodsForDate(resolvedWeeklyMenus, todayKey),
    [resolvedWeeklyMenus, todayKey],
  );

  const normalizedQuery = query.trim().toLocaleLowerCase('vi-VN');
  const filteredFoods = foodCategory === 'today'
    ? (normalizedQuery
      ? todayPlannedFoods.filter(food => String(food.name || '').toLocaleLowerCase('vi-VN').includes(normalizedQuery))
      : todayPlannedFoods)
    : foodCategory === 'all'
      ? foods
      : foods.filter(food => FOOD_CATEGORY_PATTERNS[foodCategory]?.test(`${food.name || ''} ${food.category || ''}`));

  const mealGroups = MEAL_TYPES.map(meal => ({ meal, items: entries.filter(entry => entry.mealType === meal.value) })).filter(group => group.items.length > 0);

  function renderScanSheet() {
    return <Modal visible={scanSheetVisible} transparent animationType="fade" onRequestClose={() => setScanSheetVisible(false)}>
      <View style={styles.datePickerBackdrop}>
        <View style={StyleSheet.absoluteFill} />
        <ModalTransitionView visible={scanSheetVisible} variant="sheet" style={styles.datePickerSheet}>
          <View style={styles.datePickerTitleRow}>
            <Text accessibilityRole="header" style={styles.datePickerTitle}>Quét nhãn dinh dưỡng</Text>
            <MotionPressable accessibilityRole="button" accessibilityLabel="Đóng tùy chọn quét nhãn" haptic="selection" pressScale={0.92} style={styles.datePickerClose} onPress={() => setScanSheetVisible(false)}>
              <AppIcon name="x" size={17} />
            </MotionPressable>
          </View>
          <Text style={styles.small}>Ảnh chỉ dùng tức thời để nhận diện chữ trên nhãn và không được lưu trữ. Bạn luôn kiểm tra lại trước khi lưu.</Text>
          <View style={styles.scanSheetActions}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Chụp ảnh nhãn từ máy ảnh"
              style={[styles.scanSheetPrimary, labelBusy && styles.buttonDisabled]}
              disabled={labelBusy}
              onPress={() => chooseNutritionLabel(true, { fromOverview: !showAddFood })}
            >
              <AppIcon name="camera" size={18} color="white" />
              <Text style={styles.scanSheetPrimaryText}>Chụp ảnh nhãn</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Chọn ảnh nhãn từ thư viện"
              style={[styles.scanSheetSecondary, labelBusy && styles.buttonDisabled]}
              disabled={labelBusy}
              onPress={() => chooseNutritionLabel(false, { fromOverview: !showAddFood })}
            >
              <AppIcon name="image" size={18} color={colors.primary} />
              <Text style={styles.scanSheetSecondaryText}>Chọn ảnh từ thư viện</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Mở biểu mẫu nhập nhãn thủ công"
              style={styles.scanSheetTertiary}
              disabled={labelBusy}
              onPress={() => enterManualNutritionLabel({ fromOverview: !showAddFood })}
            >
              <Text style={styles.link}>Nhập nhãn thủ công</Text>
            </TouchableOpacity>
          </View>
        </ModalTransitionView>
      </View>
    </Modal>;
  }

  if (showAddFood) {
    const back = () => {
      if (addStep === 'portion' && !editingId) setAddStep('search');
      else if (addStep === 'labelReview' && !editingId && !openedDirectlyToLabel) setAddStep('search');
      else resetForm();
    };
    const sourceAmount = selectedFood?.basis?.unit === 'g' && Number.isFinite(selectedFood.basis.amount) ? selectedFood.basis.amount : 100;
    const nutrientCards = NUTRIENTS.filter(nutrient => ['energyKcal', 'proteinG', 'carbohydrateG', 'fatG'].includes(nutrient.key));
    const showStickySelectionFooter = addStep === 'search' && selectedFoods.length > 0;
    return <View style={styles.screen}>
      <ScreenHeader
        title={addStep === 'portion' ? 'Chi tiết món ăn' : addStep === 'labelReview' ? 'Xem lại nhãn dinh dưỡng' : 'Ghi nhận bữa ăn'}
        onBack={back}
        backAccessibilityLabel={addStep === 'portion' ? 'Quay lại kết quả tìm kiếm' : addStep === 'labelReview' && !editingId && !openedDirectlyToLabel ? 'Quay lại bước thêm món' : 'Quay lại nhật ký'}
        style={styles.pageHeader}
      />
      <ScrollView style={styles.screen} contentContainerStyle={[styles.content, showStickySelectionFooter && styles.contentWithStickyFooter]} keyboardShouldPersistTaps="handled">

      {addStep === 'search' && <>
        <View style={styles.searchRow}>
          <TextInput accessibilityLabel="Tên thực phẩm" value={query} onChangeText={setQuery} placeholder="Tìm món ăn, cơm, thịt, canh…" style={[styles.searchInput, { flex: 1 }]} onSubmitEditing={searchFoods} returnKeyType="search" />
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Tìm thực phẩm" style={styles.searchIconButton} onPress={searchFoods} disabled={searchLoading}><AppIcon name="search" size={20} /></TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Mở quét nhãn dinh dưỡng" style={styles.scanShortcutButton} onPress={() => setScanSheetVisible(true)} disabled={labelBusy}><AppIcon name="scan-barcode" size={20} color={colors.primary} /></TouchableOpacity>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
          {FOOD_CATEGORIES.map(category => <TouchableOpacity key={category.key} accessibilityRole="button" accessibilityState={{ selected: foodCategory === category.key }} onPress={() => setFoodCategory(category.key)} style={[styles.categoryChip, foodCategory === category.key && styles.categoryChipActive]}><Text style={[styles.categoryText, foodCategory === category.key && styles.categoryTextActive]}>{category.label}</Text></TouchableOpacity>)}
        </ScrollView>
        {query.trim() === '' && foodCategory !== 'today' && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickTermRow}>
          {QUICK_SEARCH_TERMS.map(term => <TouchableOpacity key={term} accessibilityRole="button" accessibilityLabel={`Tìm nhanh ${term}`} onPress={() => searchFoods(term)} style={styles.quickTermChip}><Text style={styles.quickTermText}>{term}</Text></TouchableOpacity>)}
        </ScrollView>}
        {!!labelError && addStep === 'search' && <Text accessibilityRole="alert" style={styles.error}>{labelError}</Text>}
        {(searchLoading || (foodCategory === 'today' && todayMenuLoading)) && <ActivityIndicator accessibilityLabel="Đang tìm thực phẩm" color={colors.primary} style={styles.spinner} />}
        {!!searchError && foodCategory !== 'today' && <View><Text accessibilityRole="alert" style={styles.error}>{searchError}</Text><TouchableOpacity onPress={searchFoods} style={styles.retryInline}><Text style={styles.link}>Thử tìm lại</Text></TouchableOpacity></View>}
        {!searchLoading && !searchError && foodCategory !== 'today' && foods.length === 0 && query.trim() !== '' && <Text style={styles.small}>Không tìm thấy thực phẩm phù hợp.</Text>}
        {foodCategory === 'today' && !todayMenuLoading && !filteredFoods.length && <Text style={styles.small}>{normalizedQuery ? 'Không tìm thấy món phù hợp trong thực đơn hôm nay.' : 'Chưa có món ăn trong thực đơn hôm nay.'}</Text>}
        {filteredFoods.map(food => {
          const selected = selectedFoods.some(item => item.id === food.id);
          const defaultGrams = food.basis?.unit === 'g' && Number.isFinite(food.basis.amount) ? food.basis.amount : 100;
          return <TouchableOpacity key={food.id} accessibilityRole="button" accessibilityLabel={`Chọn ${food.name}`} accessibilityState={{ selected }} style={styles.foodResult} onPress={() => {
            setSelectedFoods(current => selected ? current.filter(item => item.id !== food.id) : [...current, { ...food, grams: String(defaultGrams) }]);
            setMutationError('');
          }}>
            <View style={styles.foodThumb}><FoodThumbnail food={food} size={48} /></View>
            <View style={styles.foodResultCopy}>
              <Text style={styles.foodName}>{food.name}</Text>
              {(food.mealSlot || Number.isFinite(food.nutrition?.values?.energyKcal?.value)) && (
                <Text style={styles.small}>
                  {food.mealSlot ? `${food.mealSlot} · ` : ''}
                  {Number.isFinite(food.nutrition?.values?.energyKcal?.value)
                    ? `${food.nutrition.values.energyKcal.value} kcal · ${food.basis?.amount || 100} ${food.basis?.unit || 'g'}`
                    : `${food.basis?.amount || 100} ${food.basis?.unit || 'g'}`}
                </Text>
              )}
            </View>
            <View style={[styles.selectMark, selected && styles.selectMarkActive]}><AppIcon name={selected ? 'check' : 'plus'} size={16} color={selected ? 'white' : colors.primary} /></View>
          </TouchableOpacity>;
        })}
        {!searchLoading && foodCategory !== 'today' && foods.length > 0 && !filteredFoods.length && <Text style={styles.small}>Không có kết quả trong nhóm món này.</Text>}
      </>}

      {addStep === 'labelReview' && labelDraft && <NutritionLabelReview
        draft={labelDraft}
        onChange={(key, value) => { setLabelDraft(current => ({ ...current, [key]: value })); setMutationError(''); }}
        onChangeNutrient={(key, value) => { setLabelDraft(current => ({ ...current, nutrients: { ...current.nutrients, [key]: value } })); setMutationError(''); }}
        portionGrams={grams}
        onChangePortionGrams={value => { setGrams(value); setMutationError(''); }}
        mealType={mealType}
        mealTypes={MEAL_TYPES}
        onChangeMealType={setMealType}
        foodPriceVnd={foodPriceVnd}
        onChangeFoodPriceVnd={value => { setFoodPriceVnd(value); setMutationError(''); }}
        date={dateDraft}
        onChangeDate={setDateDraft}
        time={time}
        onChangeTime={setTime}
        notes={notes}
        onChangeNotes={setNotes}
        photoUri={labelImageUri}
        ocrBusy={labelBusy}
        ocrError={labelError}
        onRetryOcr={retryNutritionLabelRecognition}
        onRetakePhoto={() => chooseNutritionLabel(true, { preserveMeta: true })}
        onReselectPhoto={() => chooseNutritionLabel(false, { preserveMeta: true })}
        isEditing={Boolean(editingId)}
        onCancelEdit={resetForm}
        saveError={mutationError}
        saving={mutationLoading}
        onSave={saveEntry}
      />}

      {addStep === 'portion' && selectedFood && <>
        <View style={styles.selectedFoodCard}>
          <View style={styles.foodThumbLarge}><FoodThumbnail food={selectedFood} size={66} /></View>
          <View style={styles.selectedFoodCopy}><Text style={styles.selectedFoodTitle}>{selectedFood.name}</Text></View>
        </View>
        {portionIndex > 0 && <Text style={styles.progressCopy}>Món {portionIndex + 1} · các món trước đã được lưu thành công.</Text>}
        <View style={styles.portionCard}>
          <View style={styles.sectionRow}><View style={styles.portionHeading}><AppIcon name="scale" size={17} color={colors.text} /><Text style={styles.heading}>Định lượng khẩu phần</Text></View><View style={styles.unitBadge}><Text style={styles.unitBadgeText}>Gram (g)</Text></View></View>
          <View style={styles.portionControl}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Giảm khẩu phần" style={styles.portionAdjust} onPress={() => adjustPortion(Number(grams) - 10)}><AppIcon name="minus" size={18} /></TouchableOpacity>
            <TextInput accessibilityLabel="Khối lượng" value={grams} onChangeText={setGrams} keyboardType="decimal-pad" maxLength={7} style={styles.portionInput} placeholder="Khối lượng (g)" />
            <Text style={styles.gramsUnit}>g</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Tăng khẩu phần" style={styles.portionAdjust} onPress={() => adjustPortion(Number(grams) + 10)}><AppIcon name="plus" size={18} /></TouchableOpacity>
          </View>
          <View style={styles.presetRow}>{[100, 150, 200, sourceAmount].map((amount, index) => <TouchableOpacity key={`${amount}-${index}`} accessibilityRole="button" accessibilityState={{ selected: grams === String(amount) }} onPress={() => adjustPortion(amount)} style={[styles.presetChip, grams === String(amount) && styles.presetChipActive]}><Text style={[styles.presetText, grams === String(amount) && styles.presetTextActive]}>{index === 3 ? '1 phần' : `${amount}g`}</Text></TouchableOpacity>)}</View>
        </View>
        <View style={styles.sourceNutrientsCard}>
          <Text style={styles.heading}>Dữ liệu nguồn theo {selectedFood.basis?.amount || 100} {selectedFood.basis?.unit || 'g'}</Text>
          <Text style={styles.small}>Giá trị dưới đây lấy từ bản ghi nguồn, không phải tổng đã tính cho khẩu phần.</Text>
          <View style={styles.sourceNutrientGrid}>{nutrientCards.map(nutrient => <View key={nutrient.key} style={styles.sourceNutrientItem}><Text style={styles.sourceNutrientLabel}>{nutrient.label}</Text><Text style={styles.sourceNutrientValue}>{selectedFood.nutrition?.values?.[nutrient.key]?.value ?? '—'} <Text style={styles.sourceNutrientUnit}>{nutrient.unit}</Text></Text></View>)}</View>
        </View>
        <Text style={styles.formSectionTitle}>Phân bổ bữa ăn</Text>
        <View style={styles.mealRow}>{MEAL_TYPES.map(meal => <TouchableOpacity key={meal.value} accessibilityRole="button" accessibilityState={{ selected: mealType === meal.value }} onPress={() => setMealType(meal.value)} style={[styles.chip, mealType === meal.value && styles.chipActive]}><Text style={[styles.chipText, mealType === meal.value && styles.chipTextActive]}>{meal.label}</Text></TouchableOpacity>)}</View>
        <Text style={styles.formSectionTitle}>Chi tiêu cho món ăn</Text>
        <View style={styles.mealRow}>{[{ value: 'eat_out', label: 'Ăn ngoài' }, { value: 'home_cooked', label: 'Tự nấu' }].map(option => <TouchableOpacity key={option.value} accessibilityRole="button" accessibilityLabel={option.label} accessibilityState={{ selected: mealSource === option.value }} onPress={() => setMealSource(option.value)} style={[styles.chip, mealSource === option.value && styles.chipActive]}><Text style={[styles.chipText, mealSource === option.value && styles.chipTextActive]}>{option.label}</Text></TouchableOpacity>)}</View>
        <Text style={styles.formLabel}>Giá món ăn (đồng, tùy chọn)</Text>
        <TextInput accessibilityLabel="Giá món ăn (đồng)" value={foodPriceVnd} onChangeText={value => { priceManuallyEdited.current = true; setFoodPriceVnd(value.replace(/\D/g, '').slice(0, 9)); setPriceSuggested(false); }} keyboardType="number-pad" maxLength={9} style={styles.input} placeholder="Nhập số tiền đã chi" />
        <Text style={styles.small}>{priceLookupState === 'loading' ? 'Đang tìm giá tham khảo…' : priceLookupState === 'error' ? 'Không tải được giá tham khảo; bạn có thể nhập giá thực tế.' : priceSuggested ? 'Giá gợi ý khớp tên từ snapshot; ngày cập nhật chưa rõ. Bạn có thể sửa lại.' : 'Nếu để trống, món này không được tính vào thống kê chi tiêu.'}</Text>
        <View style={styles.formMetaRow}><View style={styles.formMetaField}><Text style={styles.formLabel}>Ngày dùng</Text><TextInput accessibilityLabel="Ngày dùng" value={dateDraft} onChangeText={setDateDraft} style={styles.input} placeholder="YYYY-MM-DD" /></View><View style={styles.formMetaField}><Text style={styles.formLabel}>Giờ dùng</Text><TextInput accessibilityLabel="Giờ dùng" value={time} onChangeText={setTime} style={styles.input} placeholder="HH:MM" /></View></View>
        <TextInput accessibilityLabel="Ghi chú" value={notes} onChangeText={setNotes} placeholder="Ghi chú (tùy chọn)" maxLength={500} style={styles.input} />
        <Text style={styles.disclaimer}>Dinh dưỡng là ước tính từ dữ liệu nguồn, không phải tư vấn y tế.</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={editingId ? 'Lưu thay đổi' : mutationError ? 'Thử lưu lại' : 'Lưu bữa ăn'} style={[styles.confirmButton, mutationLoading && styles.buttonDisabled]} onPress={saveEntry} disabled={mutationLoading}><View style={styles.confirmButtonContent}><Text style={styles.confirmButtonText}>{mutationLoading ? 'Đang lưu…' : editingId ? 'Lưu thay đổi' : mutationError ? 'Thử lưu lại' : 'Xác nhận thêm vào bữa'}</Text></View></TouchableOpacity>
        {editingId && <TouchableOpacity style={styles.cancelButton} onPress={resetForm}><Text style={styles.link}>Hủy sửa</Text></TouchableOpacity>}
      </>}
      {!!mutationError && addStep !== 'labelReview' && <Text accessibilityRole="alert" style={styles.error}>{mutationError}</Text>}
      {!!successMessage && <Text accessibilityLiveRegion="polite" style={styles.success}>{successMessage}</Text>}
      </ScrollView>
      {showStickySelectionFooter && <View testID="diary-sticky-selection-footer" style={styles.stickySelectionFooter}>
        <View style={styles.selectedCount}><Text style={styles.selectedCountTitle}>Đã chọn: {selectedFoods.length} món</Text></View>
        <TouchableOpacity accessibilityRole="button" style={styles.primaryButton} onPress={() => {
          const firstFood = selectedFoods[0];
          setSelectedFood(firstFood);
          setGrams(String(firstFood.grams || (firstFood.basis?.unit === 'g' ? firstFood.basis.amount : 100)));
          const plannedMealType = mealTypeFromSlot(firstFood?.mealSlot);
          if (plannedMealType) setMealType(plannedMealType);
          const plannedMealSource = mealSourceFromPlan(homeCookedMeals, todayKey, firstFood?.mealSlot);
          if (plannedMealSource) setMealSource(plannedMealSource);
          setFoodPriceVnd('');
          setPriceSuggested(false);
          setPriceLookupState('idle');
          priceManuallyEdited.current = false;
          setPortionIndex(0);
          setAddStep('portion');
        }} accessibilityLabel={`Xem khẩu phần (${selectedFoods.length})`}><View style={styles.primaryButtonContent}><Text style={styles.primaryButtonText}>Xem khẩu phần ({selectedFoods.length})</Text><AppIcon name="arrow-right" size={16} color="white" /></View></TouchableOpacity>
      </View>}
      {renderScanSheet()}
    </View>;
  }

  const spentVnd = entries.reduce(
    (sum, entry) => sum + (Number.isSafeInteger(entry?.foodPriceVnd) && entry.foodPriceVnd > 0 ? entry.foodPriceVnd : 0),
    0,
  );
  const dailyBudgetVnd = getDailyMealBudgetVnd(monthlyBudgetVnd, dateFromKey(selectedDate));
  const hasBudget = Number.isFinite(dailyBudgetVnd) && dailyBudgetVnd > 0;
  const budgetOver = hasBudget && spentVnd > dailyBudgetVnd;
  const energyRange = resolveNutrientRange('energyKcal', dietReference, profile);
  const energyBar = computeBarProgress(totals.energyKcal, energyRange.min, energyRange.max, 0);
  const budgetBar = computeBarProgress(spentVnd, undefined, hasBudget ? dailyBudgetVnd : null, 0);

  return <View style={styles.screen}>
    <ScreenHeader
      title="Nhật ký bữa ăn"
      onBack={onBack}
      style={styles.pageHeader}
      right={<TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Chọn ngày trên lịch"
        accessibilityHint="Mở lịch để chọn ngày bất kỳ"
        style={styles.calendarIconButton}
        onPress={openDatePicker}
      >
        <AppIcon name="calendar" size={20} color={colors.primaryDark} />
      </TouchableOpacity>}
    />
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
    <ScrollView
      ref={weekPagerRef}
      testID="diary-week-strip"
      horizontal
      pagingEnabled
      bounces={false}
      nestedScrollEnabled
      directionalLockEnabled
      decelerationRate="fast"
      showsHorizontalScrollIndicator={false}
      contentOffset={{ x: weekPagerWidth, y: 0 }}
      onLayout={handleWeekPagerLayout}
      onContentSizeChange={handleWeekPagerContentSizeChange}
      onScrollBeginDrag={handleWeekPagerDragStart}
      accessibilityRole="tablist"
      accessibilityLabel="Các ngày trong tuần"
      accessibilityHint={canAdvanceWeek
        ? 'Vuốt sang trái để xem tuần sau, vuốt sang phải để xem tuần trước'
        : 'Vuốt sang phải để xem tuần trước. Tuần sau chưa bắt đầu.'}
      onMomentumScrollEnd={handleWeekPagerMomentumEnd}
      style={styles.weekPager}
    >
      {weekPages.map(({ key, dates }) => <View
        key={key}
        testID={`diary-week-page-${key}`}
        accessibilityElementsHidden={key !== 'current'}
        importantForAccessibility={key === 'current' ? 'auto' : 'no-hide-descendants'}
        style={[styles.weekPagerPage, { width: weekPagerWidth }]}
      >
        <View style={styles.weekStrip}>
          {dates.map(({ date }) => {
            const selected = date === selectedDate;
            const futureDate = isFutureLocalDate(date);
            const parsedDate = new Date(`${date}T12:00:00`);
            return <TouchableOpacity key={date} accessibilityRole="button" accessibilityLabel={`Chọn ${new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }).format(parsedDate)}`} accessibilityState={{ selected, disabled: futureDate }} style={[styles.dateChip, selected && styles.dateChipSelected, futureDate && styles.disabledDate]} onPress={() => selectDate(date)} disabled={futureDate}>
              <Text style={[styles.dateDay, selected && styles.dateTextSelected]}>{new Intl.DateTimeFormat('vi-VN', { weekday: 'short' }).format(parsedDate)}</Text>
              <Text style={[styles.dateNumber, selected && styles.dateTextSelected]}>{parsedDate.getDate()}</Text>
            </TouchableOpacity>;
          })}
        </View>
      </View>)}
    </ScrollView>

    <View style={styles.summaryCard}>
      <View style={styles.summaryHeader}><View style={styles.summaryAccent} /><Text style={styles.summaryTitle}>Chỉ số dinh dưỡng & ngân sách</Text></View>
      <MacroSummary totals={totals} dietReference={dietReference} profile={profile} />
      <View style={styles.summaryFooter}>
        <View style={styles.summaryFooterItem}>
          <Text style={styles.summaryCaption}>Đã nạp năng lượng</Text>
          <Text style={styles.summaryValue}>{displayValue(totals.energyKcal)} kcal</Text>
          <View accessibilityRole="progressbar" accessibilityLabel="Năng lượng đã nạp" style={styles.macroTrack}>
            <View testID="diary-energy-fill" style={[styles.macroFill, { width: energyBar.width, backgroundColor: energyBar.color }]} />
          </View>
        </View>
        <View style={styles.summarySeparator} />
        <View testID="diary-budget-tile" style={styles.summaryFooterItem}>
          <Text style={styles.summaryCaption}>Ngân sách</Text>
          <Text style={[styles.summarySubValue, budgetOver && styles.summaryOverBudget]} numberOfLines={1} adjustsFontSizeToFit>
            {Math.round(spentVnd).toLocaleString('vi-VN')}
            {hasBudget ? ` / ${Math.round(dailyBudgetVnd).toLocaleString('vi-VN')}` : ''} ₫
          </Text>
          <View accessibilityRole="progressbar" accessibilityLabel="Ngân sách đã sử dụng" style={styles.macroTrack}>
            <View testID="diary-budget-fill" style={[styles.macroFill, { width: budgetBar.width, backgroundColor: budgetBar.color }]} />
          </View>
        </View>
      </View>
      <Text style={styles.disclaimer}>Dinh dưỡng là ước tính từ dữ liệu nguồn, không phải tư vấn y tế.</Text>
    </View>

    <View style={styles.timelineHeading}>
      <Text style={styles.heading}>Lịch trình bữa ăn</Text>
    </View>
    <Text style={styles.small}>Các món đã ghi ({entries.length})</Text>
    {!listLoading && !listError && canAddEntry && <View style={styles.overviewActionRow}>
      <TouchableOpacity accessibilityRole="button" style={[styles.primaryButton, styles.overviewActionPrimary]} onPress={openAddFood}><Text style={styles.primaryButtonText}>Thêm món ăn</Text></TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Quét nhãn dinh dưỡng" style={[styles.overviewScanButton, labelBusy && styles.buttonDisabled]} onPress={openScanSheetFromOverview} disabled={labelBusy}>
        <AppIcon name="scan-line" size={17} color={colors.primary} />
        <Text style={styles.overviewScanButtonText}>Quét nhãn</Text>
      </TouchableOpacity>
    </View>}
    {listLoading && <View accessibilityRole="progressbar" style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.small}>Đang tải nhật ký…</Text></View>}
    {!!listError && <View style={styles.errorCard}><Text accessibilityRole="alert" style={styles.error}>{listError}</Text><TouchableOpacity style={styles.retryButton} onPress={() => setReloadCount(value => value + 1)}><Text style={styles.buttonText}>Thử tải lại</Text></TouchableOpacity></View>}
    {!listLoading && !listError && mealGroups.map(({ meal, items }) => {
      const calories = items.reduce((sum, entry) => sum + (Number.isFinite(entry.nutrients?.energyKcal) ? entry.nutrients.energyKcal : 0), 0);
      const accent = MEAL_CARD_ACCENTS[meal.value] || MEAL_CARD_ACCENTS.DINNER;
      return <View key={meal.value} testID={`diary-meal-card-${meal.value.toLowerCase()}`} style={[styles.timelineCard, { borderLeftColor: accent.border }]}>
        <View style={styles.timelineCardHeader}>
          <View testID={`diary-meal-icon-${meal.value.toLowerCase()}`} style={[styles.timelineIcon, { backgroundColor: accent.iconBg, borderColor: accent.iconBorder }]}>
            <HomeMealIcon mealType={meal.value} size={22} />
          </View>
          <View style={styles.timelineMealCopy}><Text style={styles.timelineMealName}>Bữa {meal.label}</Text><Text style={styles.timelineTime}>{items[0] ? formatEntryTime(items[0]) : ''}</Text></View><View style={styles.timelineEnergy}><Text style={styles.timelineCalories}>{displayValue(calories)} kcal</Text><Text style={styles.small}>Tổng: {items.length} món</Text></View></View>
        {items.map(entry => <View key={entry.id} style={styles.timelineEntry}>
          <View style={styles.entryCopy}><Text style={styles.entryFoodName}>{entry.foodName}</Text><Text style={styles.entryMeta}>{entry.portion.amount} {entry.portion.unit || 'g'} · {displayValue(entry.nutrients.energyKcal)} kcal</Text>{entry.source?.id === 'user-entered-label' && <Text style={styles.entryMacros}>Nhãn do người dùng nhập · chưa xác minh</Text>}<Text style={styles.entryMacros}>Chất đạm (Protein) {displayValue(entry.nutrients.proteinG)} g · Tinh bột (Glucid) {displayValue(entry.nutrients.carbohydrateG)} g · Chất béo (Lipid) {displayValue(entry.nutrients.fatG)} g</Text>{Number.isSafeInteger(entry.foodPriceVnd) && <Text style={styles.entryMacros}>{formatMoney(entry.foodPriceVnd)}{entry.mealSource === 'eat_out' ? ' · Ăn ngoài' : entry.mealSource === 'home_cooked' ? ' · Tự nấu' : ''}</Text>}{!!entry.notes && <Text style={styles.entryMacros}>{entry.notes}</Text>}</View>
          <View style={styles.entryActions}>
            <TouchableOpacity accessibilityRole="button" style={styles.editActionPill} onPress={() => startEditing(entry)} disabled={mutationLoading}><Text style={styles.editActionText}>Sửa</Text></TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={styles.deleteActionPill} onPress={() => deleteEntry(entry)} disabled={mutationLoading}><Text style={styles.deleteActionText}>Xóa</Text></TouchableOpacity>
          </View>
        </View>)}
      </View>;
    })}
    {!listLoading && !listError && entries.length === 0 && <View style={styles.emptyDiary}>
      <Text style={styles.emptyDiaryTitle}>Chưa có món nào trong ngày này.</Text>
      <Text style={styles.small}>Tìm một thực phẩm có nguồn hoặc quét nhãn dinh dưỡng trên bao bì để ghi nhận.</Text>
    </View>}
    {!!successMessage && <Text accessibilityLiveRegion="polite" style={styles.success}>{successMessage}</Text>}
    {!!mutationError && <Text accessibilityRole="alert" style={styles.error}>{mutationError}</Text>}
    <Modal visible={datePickerVisible} transparent animationType="fade" onRequestClose={() => setDatePickerVisible(false)}>
      <View style={styles.datePickerBackdrop}>
        <View style={StyleSheet.absoluteFill} />
        <ModalTransitionView visible={datePickerVisible} variant="sheet" style={styles.datePickerSheet}>
          <View style={styles.datePickerTitleRow}>
            <Text accessibilityRole="header" style={styles.datePickerTitle}>Chọn ngày</Text>
            <MotionPressable accessibilityRole="button" accessibilityLabel="Đóng lịch chọn ngày" haptic="selection" pressScale={0.92} style={styles.datePickerClose} onPress={() => setDatePickerVisible(false)}><AppIcon name="x" size={17} /></MotionPressable>
          </View>
          <View style={styles.calendarMonthRow}>
            <MotionPressable accessibilityRole="button" accessibilityLabel="Tháng trước" haptic="selection" pressScale={0.92} style={styles.calendarMonthButton} onPress={() => changePickerMonth(-1)}><AppIcon name="chevron-left" size={17} /></MotionPressable>
            <Text accessibilityRole="header" style={styles.calendarMonthTitle}>{calendarMonthLabel}</Text>
            <MotionPressable accessibilityRole="button" accessibilityLabel="Tháng sau" accessibilityState={{ disabled: !canAdvancePickerMonth }} haptic="selection" pressScale={0.92} style={[styles.calendarMonthButton, !canAdvancePickerMonth && styles.disabledDate]} onPress={() => changePickerMonth(1)} disabled={!canAdvancePickerMonth}><AppIcon name="chevron-right" size={17} /></MotionPressable>
          </View>
          <View style={styles.calendarGrid}>
            {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(day => <Text key={day} style={styles.calendarWeekday}>{day}</Text>)}
            {calendarDates.map(({ key, inMonth }) => {
              const selected = key === selectedDate;
              const futureDate = isFutureLocalDate(key);
              return <MotionPressable key={key} accessibilityRole="button" accessibilityLabel={`Chọn ${formatDiaryDate(key)}`} accessibilityState={{ selected, disabled: futureDate }} haptic="selection" pressScale={0.92} style={[styles.calendarDay, selected && styles.calendarDaySelected, futureDate && styles.disabledDate]} onPress={() => chooseCalendarDate(key)} disabled={futureDate}>
                <Text style={[styles.calendarDayText, !inMonth && styles.calendarDayOutside, selected && styles.calendarDayTextSelected]}>{Number(key.slice(-2))}</Text>
              </MotionPressable>;
            })}
          </View>
        </ModalTransitionView>
      </View>
    </Modal>
    <Modal visible={Boolean(deleteTarget)} transparent animationType="fade" onRequestClose={() => !mutationLoading && setDeleteTarget(null)}>
      <View style={styles.deleteModalBackdrop}>
        <ModalTransitionView visible={Boolean(deleteTarget)} variant="dialog" style={styles.deleteModalCard}>
          <View style={styles.deleteModalIconWrap}>
            <AppIcon name="trash-2" size={24} color={colors.danger} />
          </View>
          <Text accessibilityRole="header" style={styles.deleteModalTitle}>Xóa món khỏi nhật ký?</Text>
          {deleteTarget && (
            <View style={styles.deleteModalFoodBox}>
              <Text style={styles.deleteModalFoodName} numberOfLines={2}>{deleteTarget.foodName}</Text>
              <Text style={styles.deleteModalFoodMeta}>
                {deleteTarget.portion?.amount} {deleteTarget.portion?.unit || 'g'} · {displayValue(deleteTarget.nutrients?.energyKcal)} kcal
              </Text>
            </View>
          )}
          <Text style={styles.deleteModalCopy}>Món ăn này sẽ được gỡ khỏi lịch trình và tổng dinh dưỡng trong ngày.</Text>
          <View style={styles.deleteModalActions}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Hủy xóa món"
              disabled={mutationLoading}
              style={styles.deleteCancelButton}
              onPress={() => setDeleteTarget(null)}
            >
              <Text style={styles.deleteCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Xác nhận xóa món"
              disabled={mutationLoading}
              style={[styles.deleteConfirmButton, mutationLoading && styles.buttonDisabled]}
              onPress={confirmDeleteEntry}
            >
              {mutationLoading ? <ActivityIndicator color="white" size="small" /> : <Text style={styles.deleteConfirmText}>Xóa món</Text>}
            </TouchableOpacity>
          </View>
        </ModalTransitionView>
      </View>
    </Modal>
    {renderScanSheet()}
  </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 134 },
  contentWithStickyFooter: { paddingBottom: 190 },
  pageHeader: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4, backgroundColor: colors.surface },
  calendarIconButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center' },
  disclaimer: { backgroundColor: 'transparent', color: colors.muted, paddingVertical: 7, fontSize: 11, lineHeight: 16, marginTop: 8 },
  catalogNotice: { backgroundColor: '#FFF7E6', padding: 11, borderRadius: radius.sm, marginTop: 10 },
  catalogNoticeTitle: { color: colors.warning, fontSize: 13, lineHeight: 18, fontWeight: '800' },
  catalogNoticeText: { color: colors.warning, fontSize: 13, lineHeight: 17, marginTop: 4 },
  catalogLimitation: { color: colors.warning, fontSize: 13, lineHeight: 17, marginTop: 4 },
  summaryCard: { backgroundColor: colors.surface, padding: 14, borderRadius: 20, marginTop: 7, marginBottom: 12, borderWidth: 1, borderColor: '#E5EDF9', shadowColor: '#153463', shadowOpacity: 0.07, shadowRadius: 9, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', minHeight: 32 },
  summaryAccent: { width: 5, height: 18, borderRadius: 4, backgroundColor: colors.primary, marginRight: 8 },
  summaryTitle: { flex: 1, color: colors.text, fontWeight: '800', fontSize: 14 },
  macroGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 13 },
  macroItem: { flexBasis: '48%', flexGrow: 1, minWidth: 0, padding: 8, borderRadius: 12, backgroundColor: '#F7F9FD' },
  macroName: { color: colors.muted, fontSize: 10 },
  macroValue: { color: colors.text, fontWeight: '800', fontSize: 13, marginTop: 4 },
  macroUnit: { color: colors.muted, fontWeight: '500', fontSize: 9 },
  macroTrack: { height: 4, backgroundColor: '#E1E8F4', borderRadius: 4, marginTop: 6, overflow: 'hidden' },
  macroFill: { height: 4, borderRadius: 4 },
  summaryFooter: { flexDirection: 'row', alignItems: 'center', marginTop: 13, padding: 10, backgroundColor: '#F7F9FD', borderRadius: 12 },
  summaryFooterItem: { flex: 1, minWidth: 0 },
  summaryCaption: { color: colors.muted, fontSize: 10 },
  summaryValue: { color: colors.primaryDark, fontWeight: '800', fontSize: 17, marginTop: 3 },
  summaryUnit: { color: colors.muted, fontSize: 10, fontWeight: '500' },
  summarySeparator: { width: 1, height: 30, backgroundColor: '#DDE4EF', marginHorizontal: 12 },
  summarySubValue: { color: colors.text, fontSize: 12, fontWeight: '700', marginTop: 5 },
  summaryOverBudget: { color: colors.danger },
  heading: { color: colors.text, fontSize: 16, fontWeight: '800' },
  small: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 4 },
  dayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, marginBottom: 5 },
  dayPickerButton: { minHeight: 44, flex: 1, alignItems: 'center', justifyContent: 'center' },
  dayHeading: { color: colors.text, fontWeight: '800', fontSize: 14, textTransform: 'capitalize', textAlign: 'center' },
  weekPager: { width: '100%', flexGrow: 0, flexShrink: 0 },
  weekPagerPage: { flexShrink: 0 },
  datePickerBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(13, 32, 64, 0.35)' },
  datePickerSheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28 },
  datePickerTitleRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  datePickerTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  datePickerClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  calendarMonthRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  calendarMonthButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  calendarMonthTitle: { color: colors.text, fontSize: 15, fontWeight: '800', textTransform: 'capitalize' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarWeekday: { width: '14.2857%', height: 36, color: colors.muted, textAlign: 'center', textAlignVertical: 'center', fontSize: 12, fontWeight: '700' },
  calendarDay: { width: '14.2857%', height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  calendarDaySelected: { backgroundColor: colors.primary },
  disabledDate: { opacity: 0.42 },
  calendarDayText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  calendarDayOutside: { color: colors.muted, opacity: 0.55 },
  calendarDayTextSelected: { color: colors.surface, fontWeight: '800' },
  weekStrip: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'space-between', gap: 5, paddingVertical: 5, paddingHorizontal: 4, paddingBottom: 11, backgroundColor: colors.surface, borderRadius: 17, borderWidth: 1, borderColor: '#E7EDF6' },
  dateChip: { width: '12%', flexGrow: 0, flexShrink: 0, minWidth: 0, minHeight: 55, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  dateChipSelected: { backgroundColor: colors.primary, shadowColor: colors.primary, shadowOpacity: 0.24, shadowRadius: 5, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
  dateDay: { color: colors.muted, fontSize: 10, textTransform: 'capitalize' },
  dateNumber: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 2 },
  dateTextSelected: { color: 'white' },
  timelineHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, marginBottom: 1 },
  addEntryButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: colors.primary },
  addEntryText: { color: 'white', fontSize: 12, fontWeight: '800' },
  timelineCard: { backgroundColor: colors.surface, borderRadius: 19, borderWidth: 1, borderColor: '#E7EDF6', borderLeftWidth: 4, padding: 11, marginTop: 11, shadowColor: '#153463', shadowOpacity: 0.04, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  timelineCardHeader: { flexDirection: 'row', alignItems: 'center', paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: '#F0F3F8' },
  timelineIcon: { width: 34, height: 34, borderRadius: 10, borderWidth: 1, backgroundColor: colors.softBlue, borderColor: colors.selectionBorder, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  timelineMealCopy: { flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 9 },
  timelineMealName: { color: colors.text, fontSize: 13, fontWeight: '800' },
  timelineTime: { color: '#7C90AE', fontSize: 10 },
  timelineEnergy: { alignItems: 'flex-end' },
  timelineCalories: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  timelineEntry: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FAFBFE', padding: 7, borderRadius: 12, marginTop: 7 },
  entryCopy: { flex: 1, minWidth: 0 },
  entryFoodName: { color: colors.text, fontSize: 12, fontWeight: '700' },
  entryMeta: { color: colors.primary, fontSize: 11, marginTop: 3 },
  entryMacros: { color: colors.muted, fontSize: 10, lineHeight: 14, marginTop: 3 },
  entryActions: { alignItems: 'flex-end', gap: 6 },
  editActionPill: { minWidth: 50, minHeight: 30, borderRadius: 9, backgroundColor: '#EEF3FF', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  editActionText: { color: colors.primary, fontWeight: '800', fontSize: 12 },
  deleteActionPill: { minWidth: 50, minHeight: 30, borderRadius: 9, backgroundColor: '#FFF0F0', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  deleteActionText: { color: colors.danger, fontWeight: '800', fontSize: 12 },
  deleteModalBackdrop: { flex: 1, backgroundColor: 'rgba(13, 32, 64, 0.45)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 },
  deleteModalCard: { width: '100%', maxWidth: 360, backgroundColor: colors.surface, borderRadius: 22, padding: 20, alignItems: 'center', shadowColor: '#0F1E3C', shadowOpacity: 0.16, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  deleteModalIconWrap: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#FEE2E2', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  deleteModalTitle: { color: colors.text, fontSize: 17, fontWeight: '800', textAlign: 'center' },
  deleteModalFoodBox: { alignSelf: 'stretch', backgroundColor: '#F7F9FD', borderRadius: 14, borderWidth: 1, borderColor: '#E5EDF8', paddingVertical: 10, paddingHorizontal: 12, marginTop: 12, alignItems: 'center' },
  deleteModalFoodName: { color: colors.text, fontSize: 14, fontWeight: '800', textAlign: 'center' },
  deleteModalFoodMeta: { color: colors.primary, fontSize: 12, fontWeight: '700', marginTop: 3 },
  deleteModalCopy: { color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 10 },
  deleteModalActions: { flexDirection: 'row', gap: 10, marginTop: 18, alignSelf: 'stretch' },
  deleteCancelButton: { flex: 1, minHeight: 46, borderRadius: radius.pill, backgroundColor: '#EEF3FA', alignItems: 'center', justifyContent: 'center' },
  deleteCancelText: { color: colors.text, fontSize: 14, fontWeight: '800' },
  deleteConfirmButton: { flex: 1, minHeight: 46, borderRadius: radius.pill, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' },
  deleteConfirmText: { color: 'white', fontSize: 14, fontWeight: '800' },
  textButton: { minWidth: 42, minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  link: { color: colors.primary, fontWeight: '800', fontSize: 12 },
  deleteText: { color: colors.danger, fontWeight: '700', fontSize: 11 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18, marginTop: 8 },
  success: { color: colors.success, fontWeight: '700', fontSize: 13, marginTop: 8, paddingVertical: 7 },
  errorCard: { backgroundColor: '#FFF1F0', padding: 12, borderRadius: radius.md, marginVertical: 8 },
  retryButton: { minHeight: 44, alignSelf: 'flex-start', backgroundColor: colors.primary, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, marginTop: 8 },
  emptyDiary: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: 18, padding: 18, marginTop: 12, borderWidth: 1, borderColor: colors.border },
  emptyDiaryTitle: { color: colors.text, fontSize: 14, fontWeight: '800', marginTop: 9 },
  overviewActionRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 12 },
  emptyActionRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 12, alignSelf: 'stretch' },
  overviewActionPrimary: { flex: 1, marginTop: 0 },
  overviewScanButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: colors.softBlue, borderRadius: radius.pill, paddingHorizontal: 15, borderWidth: 1, borderColor: '#CFE0FF' },
  overviewScanButtonText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  primaryButton: { minHeight: 48, backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', marginTop: 12, shadowColor: colors.primary, shadowOpacity: 0.2, shadowRadius: 5, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
  primaryButtonContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  primaryButtonText: { color: 'white', fontSize: 13, fontWeight: '800' },
  addHeader: { minHeight: 53, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backButton: { width: 42, height: 44, justifyContent: 'center' },
  addTitle: { flex: 1, color: colors.text, fontSize: 17, fontWeight: '800' },
  mealContext: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 12, backgroundColor: colors.surface, borderRadius: 17, marginTop: 5, marginBottom: 10, borderWidth: 1, borderColor: '#EEF1F6' },
  contextIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center' },
  contextCopy: { flex: 1 },
  contextTitle: { color: colors.text, fontSize: 13, fontWeight: '800' },
  contextTime: { color: colors.muted, fontWeight: '500' },
  contextDate: { color: colors.muted, fontSize: 10, marginTop: 4 },
  searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 2 },
  searchInput: { minHeight: 50, borderRadius: radius.pill, paddingHorizontal: 15, backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border, color: colors.text, fontSize: 13 },
  searchIconButton: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#EEF1F6' },
  scanShortcutButton: { width: 48, height: 48, borderRadius: 16, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#CFE0FF' },
  scanSheetActions: { gap: 9, marginTop: 14 },
  scanSheetPrimary: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: 16 },
  scanSheetPrimaryText: { color: 'white', fontSize: 13, fontWeight: '800' },
  scanSheetSecondary: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.softBlue, borderRadius: radius.pill, paddingHorizontal: 16 },
  scanSheetSecondaryText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  scanSheetTertiary: { minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  labelScanCard: { backgroundColor: colors.surface, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: '#E7EDF6', marginBottom: 8 },
  scanCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  scanCardIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center' },
  scanActions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  scanPrimaryButton: { flex: 1, minHeight: 43, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: 12 },
  scanPrimaryText: { color: 'white', fontSize: 11, fontWeight: '800' },
  scanSecondaryButton: { flex: 1, minHeight: 43, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: colors.softBlue, borderRadius: radius.pill, paddingHorizontal: 12 },
  scanSecondaryText: { color: colors.primaryDark, fontSize: 11, fontWeight: '800' },
  manualLabelButton: { alignSelf: 'center', minHeight: 37, justifyContent: 'center', paddingHorizontal: 8 },
  categoryRow: { gap: 8, paddingVertical: 11 },
  categoryChip: { minHeight: 38, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: '#EEF1F6', backgroundColor: colors.surface },
  categoryChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  categoryText: { color: colors.text, fontSize: 12 },
  categoryTextActive: { color: 'white', fontWeight: '700' },
  quickTermRow: { gap: 6, paddingBottom: 8 },
  quickTermChip: { minHeight: 32, paddingHorizontal: 11, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: '#EEF3FF' },
  quickTermText: { color: colors.primaryDark, fontSize: 11, fontWeight: '700' },
  foodResult: { minHeight: 78, flexDirection: 'row', alignItems: 'center', gap: 9, padding: 8, backgroundColor: colors.surface, borderRadius: 15, borderWidth: 1, borderColor: '#EEF1F6', marginTop: 7 },
  foodThumb: { width: 48, height: 48, borderRadius: 11, backgroundColor: '#F7EDE5', alignItems: 'center', justifyContent: 'center' },
  foodResultCopy: { flex: 1, minWidth: 0 },
  foodName: { color: colors.text, fontWeight: '800', fontSize: 13 },
  sourceText: { color: colors.muted, fontSize: 9, lineHeight: 13, marginTop: 3 },
  selectMark: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center' },
  selectMarkActive: { backgroundColor: colors.primary },
  selectCheckActive: { color: 'white', fontSize: 17, fontWeight: '800' },
  selectionFooter: { marginTop: 12, padding: 11, backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: '#E7EDF6' },
  stickySelectionFooter: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 14,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: '#E2E9F5',
    shadowColor: '#153463',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: -2 },
    elevation: 6,
  },
  selectedCount: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, alignItems: 'center' },
  selectedCountTitle: { color: colors.text, fontSize: 12, fontWeight: '800' },
  selectedCountSub: { flex: 1, color: colors.muted, fontSize: 10, textAlign: 'right' },
  selectedFoodCard: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surface, padding: 12, borderRadius: 16, marginTop: 7, borderWidth: 1, borderColor: '#EEF1F6' },
  progressCopy: { color: colors.success, fontSize: 11, lineHeight: 16, marginTop: 7, marginLeft: 2 },
  foodThumbLarge: { width: 66, height: 66, borderRadius: 13, backgroundColor: '#F7EDE5', alignItems: 'center', justifyContent: 'center' },
  selectedFoodCopy: { flex: 1, minWidth: 0 },
  tagRow: { flexDirection: 'row', gap: 6, marginBottom: 4 },
  sourceTag: { color: colors.primaryDark, backgroundColor: '#DCEAFF', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, fontSize: 9, fontWeight: '800' },
  sourceTagMuted: { color: '#177A63', backgroundColor: '#D7F8EA', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, fontSize: 9, fontWeight: '700' },
  selectedFoodTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  portionCard: { backgroundColor: colors.surface, padding: 13, borderRadius: 17, marginTop: 10, borderWidth: 1, borderColor: '#EEF1F6' },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  unitBadge: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 9, paddingVertical: 6, backgroundColor: colors.softBlue, borderRadius: radius.pill },
  portionHeading: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  unitBadgeText: { color: colors.primaryDark, fontSize: 10, fontWeight: '700' },
  portionControl: { minHeight: 57, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 9, backgroundColor: '#EDF3FF', borderRadius: 14, marginTop: 10 },
  portionAdjust: { width: 39, height: 39, borderRadius: 11, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  portionInput: { width: 80, color: colors.text, fontSize: 22, fontWeight: '800', textAlign: 'right', padding: 0 },
  gramsUnit: { color: colors.muted, fontSize: 11, marginLeft: -24 },
  presetRow: { flexDirection: 'row', gap: 6, marginTop: 8 },
  presetChip: { flex: 1, minHeight: 34, borderRadius: 10, backgroundColor: '#EFF3FB', alignItems: 'center', justifyContent: 'center' },
  presetChipActive: { backgroundColor: colors.primary },
  presetText: { color: colors.text, fontSize: 10, fontWeight: '700' },
  presetTextActive: { color: 'white' },
  sourceNutrientsCard: { backgroundColor: colors.surface, padding: 13, borderRadius: 16, marginTop: 9, borderWidth: 1, borderColor: '#EEF1F6' },
  sourceNutrientGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 9 },
  sourceNutrientItem: { width: '48%', minHeight: 53, padding: 9, backgroundColor: '#F7F9FD', borderRadius: 12 },
  sourceNutrientLabel: { color: colors.muted, fontSize: 10 },
  sourceNutrientValue: { color: colors.primaryDark, fontSize: 14, fontWeight: '800', marginTop: 3 },
  sourceNutrientUnit: { color: colors.muted, fontSize: 9, fontWeight: '500' },
  formSectionTitle: { color: colors.text, fontSize: 14, fontWeight: '800', marginTop: 15, marginBottom: 4 },
  mealRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 5, marginBottom: 4 },
  chip: { flex: 1, minWidth: 65, paddingHorizontal: 9, minHeight: 39, borderRadius: radius.pill, backgroundColor: '#EFF3FB', alignItems: 'center', justifyContent: 'center' },
  chipActive: { backgroundColor: colors.primary },
  chipText: { color: colors.primaryDark, fontWeight: '700', fontSize: 11 },
  chipTextActive: { color: 'white' },
  formMetaRow: { flexDirection: 'row', gap: 9 },
  formMetaField: { flex: 1 },
  formLabel: { color: colors.muted, fontSize: 10, marginTop: 8 },
  input: { minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 8, backgroundColor: colors.surface, marginTop: 5, color: colors.text, fontSize: 13 },
  confirmButton: { minHeight: 50, backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', marginTop: 11, shadowColor: colors.primary, shadowOpacity: 0.2, shadowRadius: 5, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
  confirmButtonContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  confirmButtonText: { color: 'white', fontWeight: '800', fontSize: 13 },
  buttonDisabled: { opacity: 0.6 },
  cancelButton: { minHeight: 44, paddingHorizontal: 9, paddingVertical: 10, alignSelf: 'center', justifyContent: 'center' },
  retryInline: { minHeight: 40, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 8 },
  buttonText: { color: 'white', fontWeight: '800', fontSize: 13 },
  spinner: { marginTop: 12 },
});
