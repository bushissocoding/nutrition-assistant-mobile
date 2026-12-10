import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  SectionList,
  StyleSheet,
  View,
} from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import MotionPressable from '../../shared/components/MotionPressable';
import ProgressBar from '../../shared/components/ProgressBar';
import ScreenHeader from '../../shared/components/ScreenHeader';
import TextInput from '../../shared/components/ScalableTextInput';
import { api } from '../../services/api';
import { colors, radius, spacing } from '../../theme/tokens';
import { motionOffsets } from '../../theme/motion';
import CatalogPickerSheet, { UnitChips } from './CatalogPickerSheet';
import {
  clampGroceryDateRange,
  convertAmountBetweenUnits,
  extractSelfCookedIngredients,
  filterShoppingItems,
  formatDisplayDate,
  formatGroceryAmount,
  formatGroceryUnit,
  formatLocalDateKey,
  getAllowedUnitOptions,
  getDefaultAmountForUnit,
  getFoodMeasurement,
  getMaxMenuDateKey,
  groupShoppingItemsByCategory,
  roundGroceryAmount,
  shiftDateKey,
} from './grocery-model';

const SEARCH_DEBOUNCE_MS = 300;
const EMPTY_SECTIONS = Object.freeze([]);

function createIntentKey() {
  return `grocery-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function readListResponse(result) {
  if (!result || !Object.prototype.hasOwnProperty.call(result, 'list')) {
    throw new Error('Máy chủ trả về danh sách không đúng định dạng. Hãy tải lại.');
  }
  if (result.list === null) return null;
  if (!result.list || typeof result.list.id !== 'string' || !Array.isArray(result.list.items)
    || !result.list.items.every(item => item && typeof item.id === 'string' && typeof item.name === 'string'
      && Number.isFinite(item.amount) && typeof item.unit === 'string' && typeof item.purchased === 'boolean')) {
    throw new Error('Máy chủ trả về danh sách không đúng định dạng. Hãy tải lại.');
  }
  return result.list;
}

function readItemResponse(result, expectedId) {
  const item = result?.item;
  if (!item || typeof item.id !== 'string' || item.id !== expectedId || typeof item.name !== 'string'
    || !Number.isFinite(item.amount) || typeof item.unit !== 'string' || typeof item.purchased !== 'boolean') {
    throw new Error('Máy chủ trả về mục chưa lưu đúng định dạng. Hãy thử lại.');
  }
  return item;
}

function formatVnd(value) {
  return Number.isFinite(value) ? `${Math.round(value).toLocaleString('vi-VN')} ₫` : null;
}

function formatReferencePrice(priceReference, amount, unit) {
  if (!priceReference) return '';
  const baseUnit = priceReference.packageBaseUnit || 'g';
  const scalable = unit === 'g' && baseUnit === 'g' && Number.isFinite(amount) && amount > 0;
  if (priceReference.priceKind === 'category-estimate' && priceReference.priceEstimateRangeVnd) {
    const { lowVnd, highVnd } = priceReference.priceEstimateRangeVnd;
    if (Number.isFinite(lowVnd) && Number.isFinite(highVnd)) {
      if (scalable) return `Tham khảo (không phải báo giá): ${formatVnd((lowVnd * amount) / 100)}–${formatVnd((highVnd * amount) / 100)} · ${formatVnd(lowVnd)}–${formatVnd(highVnd)} / 100 g`;
      return `Tham khảo (không phải báo giá): ${formatVnd(lowVnd)}–${formatVnd(highVnd)} / 100 ${baseUnit}`;
    }
  }
  if (Number.isFinite(priceReference.effectivePriceVnd)) {
    if (scalable && Number.isFinite(priceReference.pricePer100BaseUnitsVnd)) {
      return `Quan sát WinMart chưa rõ ngày chụp: khoảng ${formatVnd((priceReference.pricePer100BaseUnitsVnd * amount) / 100)} (${formatVnd(priceReference.effectivePriceVnd)} / gói)`;
    }
    return `Quan sát WinMart chưa rõ ngày chụp: ${formatVnd(priceReference.effectivePriceVnd)}`;
  }
  return '';
}

function computeReferenceListRange(items) {
  if (!Array.isArray(items) || !items.length) return null;
  let lowVnd = 0;
  let highVnd = 0;
  let pricedCount = 0;
  for (const item of items) {
    const reference = item?.priceReference;
    if (!reference || item.unit !== 'g' || reference.packageBaseUnit !== 'g' || !Number.isFinite(item.amount) || item.amount <= 0) continue;
    const range = reference.priceEstimateRangeVnd;
    if (range && Number.isFinite(range.lowVnd) && Number.isFinite(range.highVnd)) {
      lowVnd += (range.lowVnd * item.amount) / 100;
      highVnd += (range.highVnd * item.amount) / 100;
      pricedCount += 1;
    } else if (Number.isFinite(reference.pricePer100BaseUnitsVnd)) {
      const estimate = (reference.pricePer100BaseUnitsVnd * item.amount) / 100;
      lowVnd += estimate;
      highVnd += estimate;
      pricedCount += 1;
    }
  }
  return pricedCount ? { lowVnd: Math.round(lowVnd), highVnd: Math.round(highVnd), pricedCount, totalCount: items.length } : null;
}

const ShoppingRow = memo(function ShoppingRow({
  item,
  draft,
  isExpanded,
  isPending,
  creating,
  showCategory = true,
  onTogglePurchased,
  onToggleExpand,
  onUpdateDraft,
  onSaveDraft,
  onConfirmDelete,
}) {
  const locked = isPending || creating;
  const measurement = getFoodMeasurement(item);
  const unitOptions = getAllowedUnitOptions(item);
  const referencePrice = formatReferencePrice(item.priceReference, item.amount, item.unit);

  return (
    <View style={[styles.shoppingRow, item.purchased && styles.shoppingRowPurchased]}>
      <View style={styles.shoppingTopRow}>
        <MotionPressable
          accessibilityRole="checkbox"
          accessibilityLabel={`${item.purchased ? 'Đánh dấu chưa mua' : 'Đánh dấu đã mua'} ${item.name}`}
          accessibilityState={{ checked: item.purchased, disabled: locked }}
          haptic="selection"
          style={[styles.check, item.purchased && styles.checked]}
          disabled={locked}
          onPress={() => onTogglePurchased(item)}
        >
          {item.purchased ? <AppIcon name="check" size={15} color={colors.surface} /> : null}
        </MotionPressable>

        <Pressable style={styles.shoppingMainCopy} onPress={() => onToggleExpand(item.id)}>
          <Text style={[styles.name, item.purchased && styles.strike]}>{item.name}</Text>
          <Text accessibilityLabel={`${item.name}, ${item.amount} ${item.unit}`} style={styles.savedAmount}>
            {formatGroceryAmount(item.amount)} {formatGroceryUnit(item.unit)}{showCategory ? ` · ${measurement.categoryLabel}` : ''}
          </Text>
          {!!referencePrice && <Text style={styles.coverageHint}>{referencePrice}</Text>}
        </Pressable>

        <View style={styles.shoppingRightControls}>
          <View style={styles.shoppingIconPair}>
            <MotionPressable
              accessibilityRole="button"
              accessibilityLabel={`Chỉnh sửa ${item.name}`}
              haptic="selection"
              disabled={locked}
              style={styles.rowIconButton}
              onPress={() => onToggleExpand(item.id)}
            >
              <Text style={styles.rowEditText}>{isExpanded ? 'Đóng' : 'Sửa'}</Text>
            </MotionPressable>
            <MotionPressable
              accessibilityRole="button"
              accessibilityLabel={`Xóa ${item.name}`}
              haptic="light"
              disabled={locked}
              style={styles.rowDeleteIconButton}
              onPress={() => onConfirmDelete(item)}
            >
              <AppIcon name="trash-2" size={15} color={colors.danger} />
            </MotionPressable>
          </View>
        </View>
      </View>

      {isExpanded ? (
        <View style={styles.editDrawer}>
          <View style={styles.editRow}>
            <TextInput
              accessibilityLabel={`Số lượng ${item.name}`}
              placeholder={`Số lượng ${item.name}`}
              placeholderTextColor={colors.muted}
              value={draft.amount}
              onChangeText={value => onUpdateDraft(item, 'amount', value)}
              onEndEditing={() => {
                const rounded = roundGroceryAmount(draft.amount);
                if (rounded !== null && String(rounded) !== String(draft.amount)) {
                  onUpdateDraft(item, 'amount', String(rounded));
                }
              }}
              keyboardType="decimal-pad"
              style={styles.inputAmount}
              editable={!locked}
            />
            <View style={styles.unitTagBox}>
              <Text style={styles.unitTagText}>{formatGroceryUnit(draft.unit)}</Text>
            </View>
          </View>
          <UnitChips
            testPrefix={`edit-unit-${item.id}`}
            options={unitOptions}
            selectedUnit={draft.unit}
            disabled={locked}
            onSelect={unit => onUpdateDraft(item, 'unit', unit)}
          />
          <View style={styles.drawerActions}>
            <MotionPressable
              accessibilityRole="button"
              haptic="light"
              style={styles.drawerSaveButton}
              disabled={locked}
              onPress={() => onSaveDraft(item)}
            >
              {isPending
                ? <ActivityIndicator color={colors.surface} />
                : <Text accessibilityLabel={`Lưu thay đổi ${item.name}`} style={styles.drawerSaveText}>Lưu thay đổi</Text>}
            </MotionPressable>
          </View>
        </View>
      ) : null}
    </View>
  );
});

export default function GroceryScreen({
  savedPlanId = null,
  openedFromPlanner = false,
  isSamplePlanContext = false,
  weeklyMenus = null,
  homeCookedMeals = null,
  syncedGrocerySignature = '',
  onSyncedGrocerySignatureChange,
  syncedDateRange = null,
  onSyncedDateRangeChange,
  onBack,
}) {
  const todayKey = useMemo(() => formatLocalDateKey(new Date()), []);
  const initialDateRange = clampGroceryDateRange({
    startDate: syncedDateRange?.startDate,
    endDate: syncedDateRange?.endDate,
    todayKey,
  });
  const [startDate, setStartDate] = useState(initialDateRange.startDate);
  const [endDate, setEndDate] = useState(initialDateRange.endDate);
  const hasEditedDatesRef = useRef(false);
  const [localSyncedSignature, setLocalSyncedSignature] = useState(syncedGrocerySignature);
  const [updatingFromMenu, setUpdatingFromMenu] = useState(false);
  const [loadedWeeklyMenus, setLoadedWeeklyMenus] = useState({});
  const [shopFilter, setShopFilter] = useState('all');
  const [groupByCategory, setGroupByCategory] = useState(true);

  const [catalogSheetVisible, setCatalogSheetVisible] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogCategory, setCatalogCategory] = useState('');
  const [catalogCategories, setCatalogCategories] = useState([]);
  const [catalogItems, setCatalogItems] = useState([]);
  const [catalogCount, setCatalogCount] = useState(0);
  const [catalogTotalCount, setCatalogTotalCount] = useState(0);
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogLoadingMore, setCatalogLoadingMore] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [catalogNotice, setCatalogNotice] = useState('');
  const [selectedFood, setSelectedFood] = useState(null);
  const [addAmount, setAddAmount] = useState('100');
  const [addUnit, setAddUnit] = useState('g');
  const [submittingTarget, setSubmittingTarget] = useState('');
  const [sheetError, setSheetError] = useState('');

  const [list, setList] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [loadVersion, setLoadVersion] = useState(0);
  const [creating, setCreating] = useState(false);
  const [pendingIds, setPendingIds] = useState(() => ({}));
  const [expandedItemId, setExpandedItemId] = useState('');
  const [drafts, setDrafts] = useState({});
  const [mutationError, setMutationError] = useState('');
  const [retryAction, setRetryAction] = useState(null);
  const [successMessage, setSuccessMessage] = useState('');
  const [addConflict, setAddConflict] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null);

  const createIntent = useRef(null);
  const catalogRequestId = useRef(0);
  const searchDebounceRef = useRef(null);
  const lastCatalogParamsRef = useRef(null);

  const setItemPending = useCallback((id, pending) => {
    setPendingIds(current => {
      if (pending) return { ...current, [id]: true };
      if (!current[id]) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  }, []);

  const hasAnyPending = Object.keys(pendingIds).length > 0;
  const itemCount = list?.items?.length || 0;
  const referenceListRange = useMemo(() => computeReferenceListRange(list?.items), [list?.items]);
  const purchasedCount = useMemo(() => (list?.items || []).filter(item => item.purchased).length, [list]);
  const remainingCount = itemCount - purchasedCount;
  const purchaseProgress = itemCount ? purchasedCount / itemCount * 100 : 0;
  const visibleShoppingItems = useMemo(
    () => filterShoppingItems(list?.items, shopFilter),
    [list, shopFilter],
  );
  const shoppingSections = useMemo(() => {
    if (!visibleShoppingItems.length) return EMPTY_SECTIONS;
    if (!groupByCategory) return [{ key: 'all', title: 'Danh sách hiện tại', data: visibleShoppingItems }];
    return groupShoppingItemsByCategory(visibleShoppingItems);
  }, [groupByCategory, visibleShoppingItems]);

  const activeSyncedSignature = syncedGrocerySignature || localSyncedSignature;
  const resolvedWeeklyMenus = useMemo(() => (
    weeklyMenus && Object.keys(weeklyMenus).length > 0 ? weeklyMenus : loadedWeeklyMenus
  ), [loadedWeeklyMenus, weeklyMenus]);
  const maxMenuDate = useMemo(() => getMaxMenuDateKey(resolvedWeeklyMenus), [resolvedWeeklyMenus]);
  useEffect(() => {
    if (!syncedDateRange || hasEditedDatesRef.current) return;
    const clamped = clampGroceryDateRange({
      startDate: syncedDateRange.startDate,
      endDate: syncedDateRange.endDate,
      todayKey,
      maxMenuDate,
    });
    setStartDate(clamped.startDate);
    setEndDate(clamped.endDate);
  }, [maxMenuDate, syncedDateRange, todayKey]);
  useEffect(() => {
    if (!maxMenuDate) return;
    setEndDate(current => (current > maxMenuDate ? maxMenuDate : current));
    setStartDate(current => (current > maxMenuDate ? maxMenuDate : current));
  }, [maxMenuDate]);
  const selfCookedPlan = useMemo(() => extractSelfCookedIngredients({
    weeklyMenus: resolvedWeeklyMenus,
    homeCookedMeals: homeCookedMeals || {},
    startDate,
    endDate,
  }), [endDate, homeCookedMeals, resolvedWeeklyMenus, startDate]);
  const hasPendingMenuUpdates = Boolean(
    selfCookedPlan.items.length > 0
    && selfCookedPlan.signature
    && selfCookedPlan.signature !== activeSyncedSignature,
  );

  const clearMutationFeedback = useCallback(() => {
    setMutationError('');
    setSuccessMessage('');
    setRetryAction(null);
    setAddConflict(null);
  }, []);

  const ensureCurrentShoppingList = useCallback(async () => {
    if (list) return list;
    const intentKey = createIntentKey();
    const created = await api.createMyShoppingList(null, intentKey);
    const nextList = readListResponse(created);
    if (!nextList) throw new Error('Không khởi tạo được danh sách đi chợ.');
    setList(nextList);
    return nextList;
  }, [list]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    Promise.resolve()
      .then(() => api.getMyShoppingList())
      .then(result => {
        if (!active) return;
        setList(readListResponse(result));
      })
      .catch(error => {
        if (!active) return;
        setLoadError(error?.message || 'Không tải được danh sách đi chợ.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [loadVersion]);

  useEffect(() => {
    if ((weeklyMenus && Object.keys(weeklyMenus).length > 0) || typeof api.getMyMealPlans !== 'function') return undefined;
    let active = true;
    Promise.resolve()
      .then(() => api.getMyMealPlans({ limit: 50, offset: 0 }))
      .then(data => {
        if (!active) return;
        const byDate = {};
        for (const entry of Array.isArray(data?.items) ? data.items : []) {
          const scheduledDate = entry?.plan?.metadata?.scheduledDate;
          if (scheduledDate && !byDate[scheduledDate]) byDate[scheduledDate] = entry.plan;
        }
        if (Object.keys(byDate).length > 0) setLoadedWeeklyMenus(byDate);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [weeklyMenus]);

  const loadCatalog = useCallback(async ({ query = '', category = '', page = 1, append = false } = {}) => {
    const requestSeq = ++catalogRequestId.current;
    if (append) setCatalogLoadingMore(true);
    else setCatalogLoading(true);
    setCatalogError('');
    try {
      const result = typeof api.browseIngredientCatalog === 'function'
        ? await api.browseIngredientCatalog({ query: query.trim(), category, page, pageSize: 20 })
        : typeof api.browseFoodCatalog === 'function'
        ? await api.browseFoodCatalog({ query: query.trim(), category, page, pageSize: 20 })
        : await api.searchSourcedFoods(query.trim(), { page });
      if (catalogRequestId.current !== requestSeq) return;
      const items = Array.isArray(result?.items) ? result.items : [];
      setCatalogItems(current => append ? [...current, ...items] : items);
      setCatalogPage(page);
      setCatalogCount(Number.isSafeInteger(result?.count) ? result.count : items.length);
      if (Number.isSafeInteger(result?.totalCatalogCount)) setCatalogTotalCount(result.totalCatalogCount);
      setCatalogNotice(typeof result?.sourceNotice === 'string' ? result.sourceNotice : '');
      if (Array.isArray(result?.categories) && result.categories.length) {
        setCatalogCategories(result.categories);
      }
      if (!append) {
        const first = items[0] || null;
        setSelectedFood(current => (current && items.some(entry => entry.id === current.id)) ? current : first);
      }
    } catch (error) {
      if (catalogRequestId.current !== requestSeq) return;
      if (!append) setCatalogItems([]);
      setCatalogError(error?.message || 'Danh sách thực phẩm hiện chưa khả dụng.');
    } finally {
      if (catalogRequestId.current === requestSeq) {
        setCatalogLoading(false);
        setCatalogLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!catalogSheetVisible) {
      lastCatalogParamsRef.current = null;
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
      return undefined;
    }

    const previous = lastCatalogParamsRef.current;
    lastCatalogParamsRef.current = { query: catalogQuery, category: catalogCategory };

    if (!previous || previous.category !== catalogCategory) {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
      loadCatalog({ query: catalogQuery, category: catalogCategory, page: 1, append: false });
      return undefined;
    }

    if (previous.query !== catalogQuery) {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = setTimeout(() => {
        loadCatalog({ query: catalogQuery, category: catalogCategory, page: 1, append: false });
      }, SEARCH_DEBOUNCE_MS);
    }

    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, [catalogCategory, catalogQuery, catalogSheetVisible, loadCatalog]);

  useEffect(() => {
    if (!selectedFood) return;
    const measurement = getFoodMeasurement(selectedFood);
    setAddUnit(measurement.defaultUnit);
    setAddAmount(getDefaultAmountForUnit(measurement.defaultUnit));
    setSheetError('');
  }, [selectedFood?.id]);

  const openCatalogSheet = useCallback(() => {
    setSheetError('');
    setCatalogError('');
    setCatalogSheetVisible(true);
  }, []);

  const closeCatalogSheet = useCallback(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    setCatalogSheetVisible(false);
    setSheetError('');
  }, []);

  const submitCatalogSearchNow = useCallback(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    loadCatalog({ query: catalogQuery, category: catalogCategory, page: 1, append: false });
  }, [catalogCategory, catalogQuery, loadCatalog]);

  const handleSelectFood = useCallback(food => {
    setSelectedFood(food);
    setSheetError('');
  }, []);

  const handleSelectAddUnit = useCallback(unit => {
    setAddUnit(unit);
    setSheetError('');
    setAddAmount(current => {
      const converted = convertAmountBetweenUnits(current, addUnit, unit);
      if (converted !== null) return converted;
      const numeric = Number(current);
      if (!Number.isFinite(numeric) || numeric <= 0 || current === '100' || current === '1') {
        return getDefaultAmountForUnit(unit);
      }
      return current;
    });
  }, [addUnit]);

  const validateSheetSelection = useCallback(() => {
    if (!selectedFood) {
      setSheetError('Hãy chọn một món trong danh sách để tiếp tục.');
      return null;
    }
    const measurement = getFoodMeasurement(selectedFood);
    if (!measurement.allowedUnits.includes(addUnit)) {
      setSheetError(`Món "${selectedFood.name}" không phù hợp với đơn vị đã chọn.`);
      return null;
    }
    const amount = Number(addAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
      setSheetError('Nhập số lượng hợp lệ từ 0,001 đến 1.000.000.');
      return null;
    }
    return { food: selectedFood, amount: Number(amount.toFixed(3)), unit: addUnit };
  }, [addAmount, addUnit, selectedFood]);

  const upsertShoppingBatch = useCallback(async (items, { replaceIncompatible = false } = {}) => {
    await ensureCurrentShoppingList();
    if (typeof api.batchAddMyShoppingListItems === 'function') {
      const result = await api.batchAddMyShoppingListItems({
        items,
        mergeExisting: true,
        replaceIncompatible,
      });
      if (result?.list) setList(readListResponse({ list: result.list }));
      const conflicts = Array.isArray(result?.conflicts) ? result.conflicts : [];
      if (conflicts.length > 0) {
        setAddConflict({ items, conflicts });
      } else {
        setAddConflict(null);
      }
      return result;
    }

    const first = items[0];
    const created = await api.createMyShoppingListItem(first);
    if (!created?.item?.id) throw new Error('Máy chủ chưa xác nhận món đã thêm vào giỏ.');
    setList(current => current && ({ ...current, items: [...current.items.filter(row => row.id !== created.item.id), created.item] }));
    return { items: [created.item], conflicts: [] };
  }, [ensureCurrentShoppingList]);

  const addSelectedToShoppingList = useCallback(async () => {
    const valid = validateSheetSelection();
    if (!valid) return;
    setSubmittingTarget('shopping');
    setSheetError('');
    clearMutationFeedback();
    try {
      const result = await upsertShoppingBatch(
        [{ foodId: valid.food.id, amount: valid.amount, unit: valid.unit }],
      );
      if (result?.conflicts?.length) {
        const conflict = result.conflicts[0];
        setSheetError(
          `Món "${conflict.name}" đã có trong giỏ (${formatGroceryAmount(conflict.existingAmount)} ${formatGroceryUnit(conflict.existingUnit)}). Hãy đổi sang đơn vị tương thích hoặc thay thế trực tiếp trong giỏ.`,
        );
      }
    } catch (error) {
      setSheetError(error?.message || 'Không thêm được món vào danh sách đi chợ.');
    } finally {
      setSubmittingTarget('');
    }
  }, [clearMutationFeedback, upsertShoppingBatch, validateSheetSelection]);

  const handleShiftStartDate = useCallback(deltaDays => {
    hasEditedDatesRef.current = true;
    setStartDate(current => {
      const shifted = shiftDateKey(current, deltaDays);
      const clampedLow = shifted < todayKey ? todayKey : shifted;
      const next = maxMenuDate && maxMenuDate >= todayKey && clampedLow > maxMenuDate ? maxMenuDate : clampedLow;
      setEndDate(currentEnd => {
        const synced = next > currentEnd ? next : currentEnd;
        return maxMenuDate && maxMenuDate >= next && synced > maxMenuDate ? maxMenuDate : synced;
      });
      return next;
    });
  }, [maxMenuDate, todayKey]);

  const handleShiftEndDate = useCallback(deltaDays => {
    hasEditedDatesRef.current = true;
    setEndDate(current => {
      const next = shiftDateKey(current, deltaDays);
      const clampedLow = next < startDate ? startDate : next;
      return maxMenuDate && clampedLow > maxMenuDate ? maxMenuDate : clampedLow;
    });
  }, [maxMenuDate, startDate]);

  const syncSelfCookedMealsToList = useCallback(async () => {
    if (!selfCookedPlan.items.length || updatingFromMenu || creating) return;
    setUpdatingFromMenu(true);
    clearMutationFeedback();
    try {
      for (let index = 0; index < selfCookedPlan.items.length; index += 50) {
        const chunk = selfCookedPlan.items.slice(index, index + 50);
        await upsertShoppingBatch(chunk);
      }
      setLocalSyncedSignature(selfCookedPlan.signature);
      onSyncedGrocerySignatureChange?.(selfCookedPlan.signature);
      onSyncedDateRangeChange?.({ startDate, endDate });
      setSuccessMessage('Đã cập nhật nguyên liệu từ các bữa tự nấu trong thực đơn.');
    } catch (error) {
      setMutationError(error?.message || 'Không cập nhật được nguyên liệu từ thực đơn.');
      setRetryAction(() => () => syncSelfCookedMealsToList());
    } finally {
      setUpdatingFromMenu(false);
    }
  }, [
    clearMutationFeedback,
    creating,
    onSyncedGrocerySignatureChange,
    selfCookedPlan.items,
    selfCookedPlan.signature,
    updatingFromMenu,
    upsertShoppingBatch,
  ]);

  const resolveAddConflictReplace = useCallback(async () => {
    if (!addConflict?.items?.length || creating) return;
    setCreating(true);
    clearMutationFeedback();
    try {
      await upsertShoppingBatch(addConflict.items, { replaceIncompatible: true });
    } catch (error) {
      setMutationError(error?.message || 'Không cập nhật được món trùng đơn vị.');
    } finally {
      setCreating(false);
    }
  }, [addConflict, clearMutationFeedback, creating, upsertShoppingBatch]);

  async function runCreate(planId, intentKey, seedItems = [], seedSignature = '') {
    setCreating(true);
    clearMutationFeedback();
    try {
      const result = await api.createMyShoppingList(planId, intentKey);
      let nextList = readListResponse(result);
      if (!nextList) throw new Error('Máy chủ chưa trả về danh sách đi chợ.');
      if (seedItems.length > 0 && typeof api.batchAddMyShoppingListItems === 'function') {
        for (let index = 0; index < seedItems.length; index += 50) {
          const chunk = seedItems.slice(index, index + 50);
          const batchResult = await api.batchAddMyShoppingListItems({
            items: chunk,
            mergeExisting: true,
            replaceIncompatible: false,
          });
          if (batchResult?.list) {
            nextList = readListResponse({ list: batchResult.list }) || nextList;
          }
        }
        if (seedSignature) {
          setLocalSyncedSignature(seedSignature);
          onSyncedGrocerySignatureChange?.(seedSignature);
        }
        onSyncedDateRangeChange?.({ startDate, endDate });
        setSuccessMessage('Đã tạo danh sách đi chợ từ các bữa tự nấu trong thực đơn.');
      }
      createIntent.current = null;
      setList(nextList);
      setExpandedItemId('');
      setDrafts({});
    } catch (error) {
      setMutationError(error?.message || 'Không tạo được danh sách đi chợ.');
      setRetryAction(() => () => runCreate(planId, intentKey, seedItems, seedSignature));
    } finally {
      setCreating(false);
    }
  }

  function createManualList() {
    const intent = { planId: null, key: createIntentKey() };
    createIntent.current = intent;
    runCreate(null, intent.key, selfCookedPlan.items, selfCookedPlan.signature);
  }

  function createFromPlan() {
    if (!savedPlanId) return;
    const intent = createIntent.current?.planId === savedPlanId ? createIntent.current : { planId: savedPlanId, key: createIntentKey() };
    createIntent.current = intent;
    if (list) {
      Alert.alert('Thay danh sách hiện tại?', 'Danh sách đi chợ mới từ thực đơn đã lưu sẽ thay thế danh sách hiện tại.', [
        { text: 'Hủy', style: 'cancel' },
        { text: 'Thay thế', style: 'destructive', onPress: () => runCreate(intent.planId, intent.key) },
      ]);
      return;
    }
    runCreate(intent.planId, intent.key);
  }

  const mutateShoppingItem = useCallback(async (targetItem, patch) => {
    setItemPending(targetItem.id, true);
    clearMutationFeedback();
    try {
      const updated = readItemResponse(await api.updateMyShoppingListItem(targetItem.id, patch), targetItem.id);
      setList(current => current && ({ ...current, items: current.items.map(row => row.id === updated.id ? updated : row) }));
      setExpandedItemId('');
    } catch (error) {
      setMutationError(error?.message || 'Không cập nhật được nguyên liệu.');
      setRetryAction(() => () => mutateShoppingItem(targetItem, patch));
    } finally {
      setItemPending(targetItem.id, false);
    }
  }, [clearMutationFeedback, setItemPending]);

  const togglePurchased = useCallback(async targetItem => {
    const nextPurchased = !targetItem.purchased;
    setList(current => current && ({
      ...current,
      items: current.items.map(row => row.id === targetItem.id ? { ...row, purchased: nextPurchased } : row),
    }));
    setItemPending(targetItem.id, true);
    clearMutationFeedback();
    try {
      const updated = readItemResponse(
        await api.updateMyShoppingListItem(targetItem.id, { purchased: nextPurchased }),
        targetItem.id,
      );
      setList(current => current && ({
        ...current,
        items: current.items.map(row => row.id === updated.id ? updated : row),
      }));
      setExpandedItemId(current => current === targetItem.id ? '' : current);
    } catch (error) {
      setList(current => current && ({
        ...current,
        items: current.items.map(row => row.id === targetItem.id ? { ...row, purchased: targetItem.purchased } : row),
      }));
      setMutationError(error?.message || 'Không cập nhật được nguyên liệu.');
      setRetryAction(() => () => togglePurchased(targetItem));
    } finally {
      setItemPending(targetItem.id, false);
    }
  }, [clearMutationFeedback, setItemPending]);

  const toggleExpandItem = useCallback(itemId => {
    setExpandedItemId(current => (current === itemId ? '' : itemId));
    setDrafts(current => {
      if (!Object.prototype.hasOwnProperty.call(current, itemId)) return current;
      const next = { ...current };
      delete next[itemId];
      return next;
    });
  }, []);

  const updateDraft = useCallback((targetItem, field, value) => {
    setDrafts(current => {
      const initialAmount = roundGroceryAmount(targetItem.amount);
      const draft = { amount: initialAmount !== null ? String(initialAmount) : '', unit: targetItem.unit, ...current[targetItem.id] };
      if (field === 'unit') {
        const converted = convertAmountBetweenUnits(draft.amount, draft.unit, value);
        const roundedConverted = roundGroceryAmount(converted);
        return { ...current, [targetItem.id]: { amount: roundedConverted !== null ? String(roundedConverted) : '', unit: value } };
      }
      return { ...current, [targetItem.id]: { ...draft, [field]: value } };
    });
  }, []);

  const saveDraft = useCallback(targetItem => {
    const initialAmount = roundGroceryAmount(targetItem.amount);
    const draft = drafts[targetItem.id] || { amount: initialAmount !== null ? String(initialAmount) : '', unit: targetItem.unit };
    const rawAmount = Number(String(draft.amount ?? '').replace(',', '.'));
    const allowedUnits = getAllowedUnitOptions(targetItem).map(option => option.key);
    const unit = String(draft.unit || '').trim();
    if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 1_000_000) {
      setMutationError('Số lượng cần nằm trong khoảng từ 0,001 đến 1.000.000.');
      setRetryAction(null);
      return;
    }
    if (!allowedUnits.includes(unit)) {
      setMutationError(`Đơn vị không phù hợp với "${targetItem.name}".`);
      setRetryAction(null);
      return;
    }
    const amount = roundGroceryAmount(rawAmount) ?? 1;
    mutateShoppingItem(targetItem, { amount, unit });
  }, [drafts, mutateShoppingItem]);

  const deleteShoppingItem = useCallback(async (targetItem, isRetry = false) => {
    setItemPending(targetItem.id, true);
    clearMutationFeedback();
    try {
      if (isRetry) {
        try {
          const latest = readListResponse(await api.getMyShoppingList());
          if (!latest || !latest.items.some(row => row.id === targetItem.id)) {
            setList(latest);
            return;
          }
        } catch { /* Proceed to delete below. */ }
      }
      await api.deleteMyShoppingListItem(targetItem.id);
      setList(current => current && ({ ...current, items: current.items.filter(row => row.id !== targetItem.id) }));
    } catch (error) {
      setMutationError(error?.message || 'Không xóa được nguyên liệu.');
      setRetryAction(() => () => deleteShoppingItem(targetItem, true));
    } finally {
      setItemPending(targetItem.id, false);
    }
  }, [clearMutationFeedback, setItemPending]);

  const confirmDeleteShoppingItem = useCallback(targetItem => {
    setConfirmDialog({
      title: 'Xóa nguyên liệu?',
      message: `Xóa ${targetItem.name} khỏi danh sách đi chợ?`,
      confirmLabel: 'Xóa',
      onConfirm: () => deleteShoppingItem(targetItem),
    });
  }, [deleteShoppingItem]);

  async function clearShoppingList() {
    if (!list) return;
    setCreating(true);
    clearMutationFeedback();
    try {
      await api.clearMyShoppingList();
      setList(null);
      setExpandedItemId('');
      setDrafts({});
      setLocalSyncedSignature('');
      onSyncedGrocerySignatureChange?.('');
    } catch (error) {
      setMutationError(error?.message || 'Không xóa được danh sách đi chợ.');
      setRetryAction(() => () => clearShoppingList());
    } finally {
      setCreating(false);
    }
  }

  function confirmClearList() {
    if (!list) return;
    setConfirmDialog({
      title: 'Xóa danh sách đi chợ?',
      message: 'Toàn bộ món trong danh sách đi chợ hiện tại sẽ bị xóa.',
      confirmLabel: 'Xóa hết',
      onConfirm: clearShoppingList,
    });
  }

  const markAllRemainingPurchased = useCallback(async () => {
    const pending = (list?.items || []).filter(item => !item.purchased);
    if (!pending.length || creating) return;
    setCreating(true);
    clearMutationFeedback();
    try {
      if (typeof api.markAllMyShoppingListItems === 'function') {
        const result = await api.markAllMyShoppingListItems(true);
        if (result?.list) setList(readListResponse({ list: result.list }));
        return;
      }
      const updatedMap = new Map();
      for (const item of pending) {
        const result = await api.updateMyShoppingListItem(item.id, { purchased: true });
        updatedMap.set(item.id, readItemResponse(result, item.id));
      }
      setList(current => current && ({
        ...current,
        items: current.items.map(item => updatedMap.get(item.id) || item),
      }));
    } catch (error) {
      setMutationError(error?.message || 'Không cập nhật được tất cả món còn lại.');
      setRetryAction(() => () => markAllRemainingPurchased());
    } finally {
      setCreating(false);
    }
  }, [clearMutationFeedback, creating, list?.items]);

  const renderShoppingItem = useCallback(({ item }) => {
    const initialAmount = roundGroceryAmount(item.amount);
    return (
      <ShoppingRow
        item={item}
        draft={drafts[item.id] || { amount: initialAmount !== null ? String(initialAmount) : '', unit: item.unit }}
        isExpanded={expandedItemId === item.id}
      isPending={Boolean(pendingIds[item.id])}
      creating={creating}
      showCategory={!groupByCategory}
      onTogglePurchased={togglePurchased}
      onToggleExpand={toggleExpandItem}
      onUpdateDraft={updateDraft}
        onSaveDraft={saveDraft}
        onConfirmDelete={confirmDeleteShoppingItem}
      />
    );
  }, [
    confirmDeleteShoppingItem,
    creating,
    drafts,
    expandedItemId,
    groupByCategory,
    pendingIds,
    saveDraft,
    toggleExpandItem,
    togglePurchased,
    updateDraft,
  ]);

  const keyExtractor = useCallback(item => item.id, []);

  const shopListHeader = (
    <View style={styles.listHeaderGap}>
      {openedFromPlanner && isSamplePlanContext && !savedPlanId ? (
        <View style={styles.noticeBanner}>
          <AppIcon name="info" size={16} color={colors.warning} />
          <Text style={styles.noticeBannerText}>
            Thực đơn đang xem là mẫu minh họa chưa lưu trên tài khoản. Bạn có thể tự chọn món bên dưới hoặc tạo thực đơn đã lưu trước.
          </Text>
        </View>
      ) : null}

      {savedPlanId ? (
        <MotionPressable
          accessibilityRole="button"
          haptic="light"
          style={styles.primaryButton}
          disabled={creating || hasAnyPending}
          onPress={createFromPlan}
        >
          {creating
            ? <ActivityIndicator color={colors.surface} />
            : <Text style={styles.primaryText}>Tạo danh sách từ thực đơn đã lưu</Text>}
        </MotionPressable>
      ) : null}

      <View style={styles.dateRangeCard}>
        <Text style={styles.dateRangeTitle}>Khoảng ngày đi chợ</Text>
        <View style={styles.dateRangeRow}>
          <View style={styles.datePickerCol}>
            <Text style={styles.datePickerLabel}>Ngày bắt đầu</Text>
            <View style={styles.dateStepper}>
              <MotionPressable
                accessibilityRole="button"
                accessibilityLabel="Lùi ngày bắt đầu"
                haptic="selection"
                disabled={startDate <= todayKey}
                style={[styles.dateStepButton, startDate <= todayKey && styles.disabledControl]}
                onPress={() => handleShiftStartDate(-1)}
              >
                <AppIcon name="chevron-left" size={16} color={colors.primaryDark} />
              </MotionPressable>
              <Text testID="grocery-start-date" style={styles.dateValue}>{formatDisplayDate(startDate)}</Text>
              <MotionPressable
                accessibilityRole="button"
                accessibilityLabel="Tăng ngày bắt đầu"
                haptic="selection"
                disabled={Boolean(maxMenuDate && startDate >= maxMenuDate)}
                style={[styles.dateStepButton, maxMenuDate && startDate >= maxMenuDate && styles.disabledControl]}
                onPress={() => handleShiftStartDate(1)}
              >
                <AppIcon name="chevron-right" size={16} color={colors.primaryDark} />
              </MotionPressable>
            </View>
          </View>
          <View style={styles.datePickerCol}>
            <Text style={styles.datePickerLabel}>Ngày kết thúc</Text>
            <View style={styles.dateStepper}>
              <MotionPressable
                accessibilityRole="button"
                accessibilityLabel="Lùi ngày kết thúc"
                haptic="selection"
                disabled={endDate <= startDate}
                style={[styles.dateStepButton, endDate <= startDate && styles.disabledControl]}
                onPress={() => handleShiftEndDate(-1)}
              >
                <AppIcon name="chevron-left" size={16} color={colors.primaryDark} />
              </MotionPressable>
              <Text testID="grocery-end-date" style={styles.dateValue}>{formatDisplayDate(endDate)}</Text>
              <MotionPressable
                accessibilityRole="button"
                accessibilityLabel="Tăng ngày kết thúc"
                haptic="selection"
                disabled={Boolean(maxMenuDate && endDate >= maxMenuDate)}
                style={[styles.dateStepButton, maxMenuDate && endDate >= maxMenuDate && styles.disabledControl]}
                onPress={() => handleShiftEndDate(1)}
              >
                <AppIcon name="chevron-right" size={16} color={colors.primaryDark} />
              </MotionPressable>
            </View>
          </View>
        </View>
        <Text style={styles.dateRangeHint}>
          {selfCookedPlan.cookedMealCount > 0
            ? `Có ${selfCookedPlan.cookedMealCount} bữa tự nấu trong khoảng ngày đã chọn.`
            : 'Chưa có bữa tự nấu nào trong khoảng ngày đã chọn.'}
        </Text>
      </View>

      {loading ? (
        <View style={styles.stateBox}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.stateText}>Đang tải danh sách đi chợ…</Text>
        </View>
      ) : loadError ? (
        <View style={styles.stateBox}>
          <Text accessibilityRole="alert" style={styles.error}>{loadError}</Text>
          <MotionPressable
            accessibilityRole="button"
            haptic="selection"
            style={styles.primaryButton}
            onPress={() => setLoadVersion(value => value + 1)}
          >
            <Text style={styles.primaryText}>Thử tải lại</Text>
          </MotionPressable>
        </View>
      ) : (
        <>
          <View style={styles.summary}>
            <View style={styles.summaryHeader}>
              <View style={styles.summaryTitleBox}>
                <Text style={styles.heading}>Tiến độ đi chợ</Text>
                <Text style={styles.small}>{purchasedCount} / {itemCount} món đã mua</Text>
              </View>
              <View style={styles.countBadge}>
                <Text style={styles.countText}>{remainingCount} còn lại</Text>
              </View>
            </View>
            <ProgressBar value={purchaseProgress} label="Tiến độ đi chợ" />
            {referenceListRange ? <Text style={styles.small}>Giá tham khảo theo nhóm cho {referenceListRange.pricedCount}/{referenceListRange.totalCount} món: {formatVnd(referenceListRange.lowVnd)}–{formatVnd(referenceListRange.highVnd)} · không phải báo giá, không tính ngân sách.</Text> : null}

            <View style={styles.filterRow}>
              {[
                ['all', `Tất cả (${itemCount})`],
                ['pending', `Cần mua (${remainingCount})`],
                ['purchased', `Đã mua (${purchasedCount})`],
              ].map(([key, label]) => {
                const active = shopFilter === key;
                return (
                  <MotionPressable
                    key={key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    haptic="selection"
                    style={[styles.filterPill, active && styles.filterPillActive]}
                    onPress={() => setShopFilter(key)}
                  >
                    <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>{label}</Text>
                  </MotionPressable>
                );
              })}
            </View>

            <View style={styles.groupRow}>
              <MotionPressable
                accessibilityRole="button"
                accessibilityState={{ selected: groupByCategory }}
                haptic="selection"
                style={[styles.groupTogglePill, groupByCategory && styles.groupTogglePillActive]}
                onPress={() => setGroupByCategory(value => !value)}
              >
                <Text style={[styles.groupToggleText, groupByCategory && styles.groupToggleTextActive]}>
                  {groupByCategory ? 'Theo nhóm quầy' : 'Danh sách phẳng'}
                </Text>
              </MotionPressable>
              {list ? (
                <MotionPressable
                  accessibilityRole="button"
                  haptic="light"
                  style={styles.headerPill}
                  disabled={creating}
                  onPress={confirmClearList}
                >
                  <Text style={styles.headerPillDanger}>Xóa tất cả</Text>
                </MotionPressable>
              ) : null}
            </View>
          </View>

          {!list ? (
            <View style={styles.empty}>
              <Text style={styles.heading}>Chưa có danh sách đi chợ đã lưu.</Text>
              <Text style={styles.small}>
                {selfCookedPlan.items.length > 0
                  ? 'Tạo danh sách đi chợ tự động từ các bữa tự nấu trong khoảng ngày đã chọn.'
                  : savedPlanId
                    ? 'Tạo danh sách từ thực đơn đã lưu trong tài khoản hoặc lập danh sách thủ công.'
                    : 'Tạo danh sách mới để chọn món ăn cần mua từ danh sách dữ liệu.'}
              </Text>
              <MotionPressable
                accessibilityRole="button"
                haptic="light"
                style={styles.primaryButton}
                disabled={creating || hasAnyPending}
                onPress={createManualList}
              >
                {creating
                  ? <ActivityIndicator color={colors.surface} />
                  : <Text style={styles.primaryText}>Tạo danh sách đi chợ</Text>}
              </MotionPressable>
            </View>
          ) : visibleShoppingItems.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.heading}>
                {list.items.length === 0
                  ? 'Danh sách hiện tại chưa có nguyên liệu.'
                  : 'Không có món nào trong mục lọc này.'}
              </Text>
            </View>
          ) : null}
        </>
      )}
    </View>
  );

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Đi Chợ"
        onBack={onBack}
        style={styles.header}
        right={
          hasPendingMenuUpdates ? (
            <MotionPressable
              accessibilityRole="button"
              accessibilityLabel="Cập nhật nguyên liệu từ thực đơn"
              haptic="light"
              style={styles.headerUpdatePill}
              disabled={updatingFromMenu || creating}
              onPress={syncSelfCookedMealsToList}
            >
              {updatingFromMenu
                ? <ActivityIndicator color={colors.surface} size="small" />
                : <Text style={styles.headerUpdateText}>Cập nhật</Text>}
            </MotionPressable>
          ) : null
        }
      />

      {(mutationError || successMessage || addConflict) ? (
        <View style={styles.feedbackStack}>
          {mutationError ? (
            <View style={styles.errorBanner}>
              <Text accessibilityRole="alert" style={styles.errorBannerText}>{mutationError}</Text>
              <View style={styles.bannerActions}>
                {retryAction ? (
                  <MotionPressable
                    accessibilityRole="button"
                    haptic="selection"
                    disabled={creating || hasAnyPending}
                    style={styles.bannerActionButton}
                    onPress={() => retryAction()}
                  >
                    <Text style={styles.bannerActionText}>Thử thao tác lại</Text>
                  </MotionPressable>
                ) : null}
                {addConflict ? (
                  <MotionPressable
                    accessibilityRole="button"
                    haptic="light"
                    disabled={creating}
                    style={styles.bannerActionButton}
                    onPress={resolveAddConflictReplace}
                  >
                    <Text style={styles.bannerActionText}>Thay đơn vị mới</Text>
                  </MotionPressable>
                ) : null}
              </View>
            </View>
          ) : null}

          {successMessage ? (
            <View style={styles.successBanner}>
              <Text accessibilityLiveRegion="polite" style={styles.successText}>{successMessage}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Ẩn thông báo" onPress={() => setSuccessMessage('')}>
                <AppIcon name="x" size={14} color={colors.success} />
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      <SectionList
        sections={!loading && !loadError && list ? shoppingSections : EMPTY_SECTIONS}
        keyExtractor={keyExtractor}
        renderItem={renderShoppingItem}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text accessibilityRole="header" style={styles.section}>{section.title}</Text>
          </View>
        )}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={shopListHeader}
        ListFooterComponent={(
          <Text style={styles.disclaimer}>Giá trị dinh dưỡng trong thực đơn chỉ là ước tính, không phải tư vấn y tế.</Text>
        )}
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
      />

      <View style={styles.bottomBar}>
        <MotionPressable
          accessibilityRole="button"
          haptic="selection"
          style={styles.bottomSecondary}
          onPress={() => openCatalogSheet()}
        >
          <Text style={styles.bottomSecondaryText}>Thêm nguyên liệu</Text>
        </MotionPressable>
        {remainingCount > 0 ? (
          <MotionPressable
            accessibilityRole="button"
            haptic="light"
            style={styles.bottomPrimary}
            disabled={creating}
            onPress={markAllRemainingPurchased}
          >
            {creating
              ? <ActivityIndicator color={colors.surface} />
              : <Text style={styles.bottomPrimaryText}>Mua xong {remainingCount} món</Text>}
          </MotionPressable>
        ) : null}
      </View>

      <CatalogPickerSheet
        visible={catalogSheetVisible}
        catalogQuery={catalogQuery}
        onChangeQuery={setCatalogQuery}
        catalogCategory={catalogCategory}
        onSelectCategory={setCatalogCategory}
        catalogCategories={catalogCategories}
        catalogItems={catalogItems}
        catalogCount={catalogCount}
        catalogTotalCount={catalogTotalCount}
        catalogLoading={catalogLoading}
        catalogLoadingMore={catalogLoadingMore}
        catalogError={catalogError}
        catalogNotice={catalogNotice}
        selectedFood={selectedFood}
        onSelectFood={handleSelectFood}
        amount={addAmount}
        onChangeAmount={value => { setAddAmount(value); setSheetError(''); }}
        unit={addUnit}
        onSelectUnit={handleSelectAddUnit}
        submittingTarget={submittingTarget}
        sheetError={sheetError}
        onSubmitSearch={submitCatalogSearchNow}
        onRetryCatalog={submitCatalogSearchNow}
        onLoadMore={() => loadCatalog({ query: catalogQuery, category: catalogCategory, page: catalogPage + 1, append: true })}
        onAddToShopping={addSelectedToShoppingList}
        onClose={closeCatalogSheet}
      />

      <Modal
        visible={Boolean(confirmDialog)}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmDialog(null)}
      >
        <View testID="grocery-confirm-overlay" style={styles.confirmOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đóng hộp thoại xác nhận"
            style={styles.confirmBackdrop}
            onPress={() => setConfirmDialog(null)}
          />
          <View testID="grocery-confirm-modal" accessibilityViewIsModal style={styles.confirmModal}>
            <View style={styles.confirmIconBadge}>
              <AppIcon name="trash-2" size={22} color={colors.danger} />
            </View>
            <Text accessibilityRole="header" style={styles.confirmTitle}>{confirmDialog?.title}</Text>
            <Text style={styles.confirmMessage}>{confirmDialog?.message}</Text>
            <View style={styles.confirmActions}>
              <MotionPressable
                accessibilityRole="button"
                haptic="selection"
                style={styles.confirmCancelButton}
                onPress={() => setConfirmDialog(null)}
              >
                <Text style={styles.confirmCancelText}>Hủy</Text>
              </MotionPressable>
              <MotionPressable
                accessibilityRole="button"
                haptic="light"
                style={styles.confirmDeleteButton}
                onPress={() => {
                  const action = confirmDialog?.onConfirm;
                  setConfirmDialog(null);
                  action?.();
                }}
              >
                <Text style={styles.confirmDeleteText}>{confirmDialog?.confirmLabel || 'Xóa'}</Text>
              </MotionPressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  headerPill: {
    minHeight: 36,
    minWidth: 76,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.softBlue,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerPillText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  headerPillDanger: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  headerSpacer: { minWidth: 76, minHeight: 36 },
  tabBar: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    padding: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.softBlue,
  },
  tabPill: {
    flex: 1,
    minHeight: 38,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabPillActive: { backgroundColor: colors.primary },
  tabText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  tabTextActive: { color: colors.surface },
  feedbackStack: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xs },
  errorBanner: {
    padding: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.xs,
  },
  errorBannerText: { color: colors.danger, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.warningSoft,
  },
  noticeBannerTitle: { color: colors.warning, fontSize: 13, fontWeight: '800' },
  noticeBannerText: { flex: 1, color: colors.warning, fontSize: 12, lineHeight: 17 },
  conflictCopy: { flex: 1, gap: spacing.xs },
  bannerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  bannerActionButton: {
    minHeight: 34,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bannerActionText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  bannerDismissButton: {
    minHeight: 34,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bannerDismissText: { color: colors.warning, fontSize: 12, fontWeight: '700' },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.successSoft,
  },
  successText: { flex: 1, color: colors.success, fontSize: 13, fontWeight: '700' },
  listScroll: { flex: 1 },
  listContent: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm },
  listHeaderGap: { gap: spacing.md },
  listFooterGap: { gap: spacing.sm, marginTop: spacing.sm },
  disclaimer: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  summary: {
    backgroundColor: colors.surface,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pantrySummary: {
    backgroundColor: colors.surface,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  summaryTitleBox: { flex: 1, minWidth: 0 },
  pantrySummaryTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  pantrySummaryCopy: { color: colors.muted, fontSize: 12, marginTop: spacing.xs, fontVariant: ['tabular-nums'] },
  heading: { color: colors.text, fontSize: 16, fontWeight: '800' },
  small: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: spacing.xs, fontVariant: ['tabular-nums'] },
  countBadge: {
    minHeight: 30,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.softBlue,
    justifyContent: 'center',
    alignItems: 'center',
  },
  countText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md },
  filterPill: {
    flex: 1,
    minHeight: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.softBlue,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  filterPillActive: { backgroundColor: colors.primary },
  filterPillText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  filterPillTextActive: { color: colors.surface },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
  },
  groupTogglePill: {
    minHeight: 32,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
  },
  groupTogglePillActive: {
    backgroundColor: colors.selectionTint,
    borderColor: colors.selectionBorder,
  },
  groupToggleText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  groupToggleTextActive: { color: colors.primaryDark },
  lowStockNudge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.warningSoft,
  },
  lowStockCopy: { flex: 1, minWidth: 0 },
  lowStockTitle: { color: colors.warning, fontSize: 13, fontWeight: '800' },
  lowStockSubtitle: { color: colors.warning, fontSize: 12, lineHeight: 16, marginTop: 2 },
  lowStockAction: {
    minHeight: 38,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  lowStockActionText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
  },
  section: { fontWeight: '800', color: colors.text, fontSize: 15 },
  sectionCount: { color: colors.muted, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  pantryRow: {
    minHeight: 82,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pantryState: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.successSoft,
  },
  pantryStateLow: { backgroundColor: colors.warningSoft },
  pantryCopy: { flex: 1, minWidth: 0 },
  pantryName: { color: colors.text, fontSize: 14, fontWeight: '800' },
  pantryHint: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 2 },
  pantryMeta: { color: colors.muted, fontSize: 11, marginTop: 2 },
  pantryActionsCol: { minWidth: 126, gap: spacing.xs, alignItems: 'flex-end' },
  amountControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.softBlue,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
  },
  amountButton: {
    minWidth: 32,
    minHeight: 32,
    borderRadius: 8,
    backgroundColor: colors.softBlue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amountValue: {
    minWidth: 52,
    color: colors.text,
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    paddingHorizontal: spacing.xs,
  },
  pantrySubActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  inlinePillButton: {
    minHeight: 32,
    borderRadius: radius.sm,
    backgroundColor: colors.softBlue,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  inlinePillText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  inlineDeleteButton: {
    minWidth: 32,
    minHeight: 32,
    borderRadius: radius.sm,
    backgroundColor: colors.dangerSoft,
    justifyContent: 'center',
    alignItems: 'center',
  },
  shoppingRow: {
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  shoppingRowPurchased: { backgroundColor: colors.surfaceMuted },
  shoppingTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  check: {
    width: 30,
    height: 30,
    marginTop: 2,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.checkboxBorder,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checked: { backgroundColor: colors.primary, borderColor: colors.primary },
  shoppingMainCopy: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontWeight: '800', fontSize: 14 },
  strike: { textDecorationLine: 'line-through', color: colors.muted },
  savedAmount: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  coverageRow: { marginTop: spacing.xs, gap: spacing.xs, alignItems: 'flex-start' },
  coverageHint: { color: colors.muted, fontSize: 11, fontVariant: ['tabular-nums'] },
  coverageEnough: { color: colors.success, fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  coverageAdjustPill: {
    minHeight: 28,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.softBlue,
    justifyContent: 'center',
  },
  coverageAdjustText: { color: colors.primaryDark, fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  shoppingRightControls: { alignItems: 'flex-end', gap: spacing.xs },
  miniStepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  miniStepButton: {
    minWidth: 30,
    minHeight: 30,
    borderRadius: 8,
    backgroundColor: colors.softBlue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledControl: { opacity: 0.4 },
  shoppingIconPair: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  rowIconButton: {
    minWidth: 48,
    minHeight: 32,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.softBlue,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rowEditText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  rowDeleteIconButton: {
    minWidth: 36,
    minHeight: 34,
    paddingHorizontal: 8,
    borderRadius: radius.sm,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    justifyContent: 'center',
    alignItems: 'center',
  },
  editDrawer: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  inputAmount: {
    flex: 1,
    minHeight: 46,
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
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
  unitTagText: { color: colors.primaryDark, fontSize: 14, fontWeight: '800' },
  measurementHint: { color: colors.primaryDark, fontSize: 12, fontWeight: '700', marginTop: spacing.xs },
  drawerActions: { marginTop: spacing.md },
  drawerSaveButton: {
    minHeight: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  drawerSaveText: { color: colors.surface, fontWeight: '800', fontSize: 13 },
  confirmOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  confirmBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.backdrop,
  },
  confirmModal: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#1D2C49',
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  confirmIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 12,
  },
  confirmTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 6,
  },
  confirmMessage: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 18,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 10,
  },
  confirmCancelButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  confirmCancelText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  confirmDeleteButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: radius.md,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  confirmDeleteText: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: '800',
  },
  stateBox: {
    padding: spacing.xl,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    gap: spacing.sm,
  },
  stateText: { color: colors.muted, fontSize: 13 },
  empty: {
    alignItems: 'center',
    padding: spacing.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    gap: spacing.sm,
  },
  primaryButton: {
    minHeight: 46,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    alignSelf: 'stretch',
  },
  primaryText: { color: colors.surface, fontWeight: '800', fontSize: 14, textAlign: 'center' },
  secondaryFullButton: {
    minHeight: 42,
    borderRadius: radius.pill,
    backgroundColor: colors.softBlue,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  secondaryButtonText: { color: colors.primaryDark, fontWeight: '800', fontSize: 13, textAlign: 'center' },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  bottomSecondary: {
    flex: 1,
    minHeight: 46,
    borderRadius: radius.pill,
    backgroundColor: colors.softBlue,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  bottomSecondaryText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800', textAlign: 'center' },
  bottomPrimary: {
    flex: 1.4,
    minHeight: 46,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  bottomPrimaryText: { color: colors.surface, fontSize: 13, fontWeight: '800', textAlign: 'center' },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18 },
  headerUpdatePill: {
    minHeight: 36,
    minWidth: 84,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerUpdateText: { color: colors.surface, fontSize: 12, fontWeight: '800' },
  dateRangeCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.xs,
  },
  dateRangeTitle: { color: colors.ink, fontSize: 14, fontWeight: '800' },
  dateRangeRow: { flexDirection: 'row', gap: spacing.sm },
  datePickerCol: { flex: 1, gap: 4 },
  datePickerLabel: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  dateStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 4,
    minHeight: 38,
  },
  dateStepButton: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateValue: { color: colors.ink, fontSize: 12, fontWeight: '800' },
  dateRangeHint: { color: colors.muted, fontSize: 12, lineHeight: 17 },
});
