import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  SectionList,
  StyleSheet,
  View,
} from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import MotionPressable from '../../shared/components/MotionPressable';
import ProgressBar from '../../shared/components/ProgressBar';
import TextInput from '../../shared/components/ScalableTextInput';
import { api } from '../../services/api';
import { colors, radius, spacing } from '../../theme/tokens';
import { motionOffsets } from '../../theme/motion';
import CatalogPickerSheet, { UnitChips } from './CatalogPickerSheet';
import {
  buildCreateItemPayload,
  convertAmountBetweenUnits,
  filterShoppingItems,
  formatGroceryAmount,
  formatGroceryUnit,
  getAllowedUnitOptions,
  getDefaultAmountForUnit,
  getFoodMeasurement,
  getLowStockPantryItems,
  getPantryCoverageForItem,
  getStepDeltaForUnit,
  groupShoppingItemsByCategory,
  isLowStockPantryItem,
  mergeQuantities,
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

const PantryRow = memo(function PantryRow({ item, disabled, onChangeAmount, onAddToShopping, onConfirmDelete }) {
  const measurement = getFoodMeasurement(item);
  const delta = getStepDeltaForUnit(item.unit);
  const isLow = isLowStockPantryItem(item);
  const referencePrice = formatReferencePrice(item.priceReference, item.amount, item.unit);

  return (
    <View style={styles.pantryRow}>
      <View style={[styles.pantryState, isLow && styles.pantryStateLow]}>
        <AppIcon name={isLow ? 'triangle-alert' : 'circle-check'} size={17} color={isLow ? colors.warning : colors.success} />
      </View>
      <View style={styles.pantryCopy}>
        <Text style={styles.pantryName}>{item.name}</Text>
        <Text style={styles.pantryHint}>
          {measurement.categoryLabel} · {measurement.unitHint}
        </Text>
        <Text style={styles.pantryMeta} numberOfLines={1}>
          {item.source?.label || item.source?.id || 'Snapshot nguồn'} · {item.source?.recordId || item.foodId}
        </Text>
        {!!referencePrice && <Text style={styles.pantryMeta} numberOfLines={2}>{item.category ? `${item.category} · ` : ''}{referencePrice}</Text>}
      </View>
      <View style={styles.pantryActionsCol}>
        <View style={styles.amountControls}>
          <MotionPressable
            accessibilityRole="button"
            accessibilityLabel={`Giảm ${item.name}`}
            haptic="selection"
            disabled={disabled}
            style={styles.amountButton}
            onPress={() => onChangeAmount(item, -delta)}
          >
            <AppIcon name="minus" size={15} color={colors.primaryDark} />
          </MotionPressable>
          <Text accessibilityLabel={`${item.name}, ${item.amount} ${item.unit}`} style={styles.amountValue}>
            {formatGroceryAmount(item.amount)} {formatGroceryUnit(item.unit)}
          </Text>
          <MotionPressable
            accessibilityRole="button"
            accessibilityLabel={`Tăng ${item.name}`}
            haptic="selection"
            disabled={disabled}
            style={styles.amountButton}
            onPress={() => onChangeAmount(item, delta)}
          >
            <AppIcon name="plus" size={15} color={colors.primaryDark} />
          </MotionPressable>
        </View>
        <View style={styles.pantrySubActions}>
          <MotionPressable
            accessibilityRole="button"
            accessibilityLabel={`Thêm ${item.name} vào giỏ`}
            haptic="selection"
            disabled={disabled}
            style={styles.inlinePillButton}
            onPress={() => onAddToShopping(item)}
          >
            <Text style={styles.inlinePillText}>Vào giỏ</Text>
          </MotionPressable>
          <MotionPressable
            accessibilityRole="button"
            accessibilityLabel={`Xóa ${item.name} khỏi kho`}
            haptic="light"
            disabled={disabled}
            style={styles.inlineDeleteButton}
            onPress={() => onConfirmDelete(item)}
          >
            <AppIcon name="x" size={16} color={colors.danger} />
          </MotionPressable>
        </View>
      </View>
    </View>
  );
});

const ShoppingRow = memo(function ShoppingRow({
  item,
  pantryCoverage,
  draft,
  isExpanded,
  isPending,
  creating,
  onTogglePurchased,
  onQuickStep,
  onUseMissingAmount,
  onToggleExpand,
  onUpdateDraft,
  onSaveDraft,
  onConfirmDelete,
}) {
  const locked = isPending || creating;
  const measurement = getFoodMeasurement(item);
  const unitOptions = getAllowedUnitOptions(item);
  const stepDelta = getStepDeltaForUnit(item.unit);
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
            {formatGroceryAmount(item.amount)} {formatGroceryUnit(item.unit)} · {measurement.categoryLabel}
          </Text>
          {!!referencePrice && <Text style={styles.coverageHint}>{referencePrice}</Text>}
          {pantryCoverage ? (
            <View style={styles.coverageRow}>
              <Text style={pantryCoverage.hasEnoughInPantry ? styles.coverageEnough : styles.coverageHint}>
                {pantryCoverage.hasEnoughInPantry
                  ? `Trong kho đã có đủ (${formatGroceryAmount(pantryCoverage.pantryItem.amount)} ${formatGroceryUnit(pantryCoverage.pantryItem.unit)})`
                  : `Trong kho: ${formatGroceryAmount(pantryCoverage.pantryItem.amount)} ${formatGroceryUnit(pantryCoverage.pantryItem.unit)}`}
              </Text>
              {!item.purchased && pantryCoverage.compatible && pantryCoverage.remainingNeededAmount > 0
                && pantryCoverage.remainingNeededAmount < item.amount ? (
                  <MotionPressable
                    accessibilityRole="button"
                    accessibilityLabel={`Chỉ mua phần thiếu ${item.name}`}
                    haptic="selection"
                    disabled={locked}
                    style={styles.coverageAdjustPill}
                    onPress={() => onUseMissingAmount(item, pantryCoverage.remainingNeededAmount, pantryCoverage.remainingNeededUnit)}
                  >
                    <Text style={styles.coverageAdjustText}>
                      Mua phần thiếu ({formatGroceryAmount(pantryCoverage.remainingNeededAmount)} {formatGroceryUnit(pantryCoverage.remainingNeededUnit)})
                    </Text>
                  </MotionPressable>
                ) : null}
            </View>
          ) : null}
        </Pressable>

        <View style={styles.shoppingRightControls}>
          <View style={styles.miniStepper}>
            <MotionPressable
              accessibilityRole="button"
              accessibilityLabel={`Giảm số lượng ${item.name}`}
              haptic="selection"
              disabled={locked || item.amount <= stepDelta}
              style={[styles.miniStepButton, (locked || item.amount <= stepDelta) && styles.disabledControl]}
              onPress={() => onQuickStep(item, -stepDelta)}
            >
              <AppIcon name="minus" size={13} color={colors.primaryDark} />
            </MotionPressable>
            <MotionPressable
              accessibilityRole="button"
              accessibilityLabel={`Tăng số lượng ${item.name}`}
              haptic="selection"
              disabled={locked}
              style={styles.miniStepButton}
              onPress={() => onQuickStep(item, stepDelta)}
            >
              <AppIcon name="plus" size={13} color={colors.primaryDark} />
            </MotionPressable>
          </View>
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
              <AppIcon name="x" size={15} color={colors.danger} />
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
          <Text style={styles.measurementHint}>{measurement.unitHint}</Text>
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
  initialTab = 'shop',
  onBack,
}) {
  const [activeTab, setActiveTab] = useState(savedPlanId ? 'shop' : initialTab);
  const [shopFilter, setShopFilter] = useState('all');
  const [groupByCategory, setGroupByCategory] = useState(true);

  const [pantryItems, setPantryItems] = useState([]);
  const [pantryTotal, setPantryTotal] = useState(0);
  const [pantryOffset, setPantryOffset] = useState(0);
  const [pantryPageLoading, setPantryPageLoading] = useState(false);
  const [pantryError, setPantryError] = useState('');
  const [pantryLoading, setPantryLoading] = useState(true);
  const [pantryRetry, setPantryRetry] = useState(null);

  const [catalogSheetVisible, setCatalogSheetVisible] = useState(false);
  const [catalogTarget, setCatalogTarget] = useState('shopping');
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
  const [pantryAmount, setPantryAmount] = useState('100');
  const [pantryUnit, setPantryUnit] = useState('g');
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
  const [syncingToPantry, setSyncingToPantry] = useState(false);
  const [syncConflicts, setSyncConflicts] = useState([]);
  const [addConflict, setAddConflict] = useState(null);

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
  const lowStockCount = useMemo(
    () => pantryItems.filter(isLowStockPantryItem).length,
    [pantryItems],
  );
  const lowStockEligibleItems = useMemo(
    () => getLowStockPantryItems(pantryItems),
    [pantryItems],
  );
  const pantryHealthyPercent = pantryItems.length
    ? (pantryItems.length - lowStockCount) / pantryItems.length * 100
    : 0;
  const visibleShoppingItems = useMemo(
    () => filterShoppingItems(list?.items, shopFilter),
    [list, shopFilter],
  );
  const shoppingSections = useMemo(() => {
    if (!visibleShoppingItems.length) return EMPTY_SECTIONS;
    if (!groupByCategory) return [{ key: 'all', title: 'Danh sách hiện tại', data: visibleShoppingItems }];
    return groupShoppingItemsByCategory(visibleShoppingItems);
  }, [groupByCategory, visibleShoppingItems]);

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
    setPantryLoading(true);
    setLoadError('');
    setPantryError('');
    Promise.allSettled([api.getMyShoppingList(), api.getMyPantry({ limit: 100, offset: 0 })]).then(([listResult, pantryResult]) => {
      if (!active) return;
      if (listResult.status === 'fulfilled') setList(readListResponse(listResult.value));
      else setLoadError(listResult.reason?.message || 'Không tải được danh sách đi chợ.');

      if (pantryResult.status === 'fulfilled' && Array.isArray(pantryResult.value?.items)) {
        setPantryItems(pantryResult.value.items);
        setPantryOffset(pantryResult.value.items.length);
        setPantryTotal(Number.isSafeInteger(pantryResult.value.pagination?.total)
          ? pantryResult.value.pagination.total
          : pantryResult.value.items.length);
      } else {
        setPantryError(pantryResult.status === 'rejected'
          ? pantryResult.reason?.message || 'Không tải được kho nhà.'
          : 'Máy chủ trả về kho nhà không đúng định dạng.');
      }
    }).finally(() => {
      if (active) { setLoading(false); setPantryLoading(false); }
    });
    return () => { active = false; };
  }, [loadVersion]);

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
    setPantryUnit(measurement.defaultUnit);
    setPantryAmount(getDefaultAmountForUnit(measurement.defaultUnit));
    setSheetError('');
  }, [selectedFood?.id]);

  const openCatalogSheet = useCallback(target => {
    setCatalogTarget(target);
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
    setPantryUnit(unit);
    setSheetError('');
    setPantryAmount(current => {
      const converted = convertAmountBetweenUnits(current, pantryUnit, unit);
      if (converted !== null) return converted;
      const numeric = Number(current);
      if (!Number.isFinite(numeric) || numeric <= 0 || current === '100' || current === '1') {
        return getDefaultAmountForUnit(unit);
      }
      return current;
    });
  }, [pantryUnit]);

  const validateSheetSelection = useCallback(() => {
    if (!selectedFood) {
      setSheetError('Hãy chọn một món trong danh sách để tiếp tục.');
      return null;
    }
    const measurement = getFoodMeasurement(selectedFood);
    if (!measurement.allowedUnits.includes(pantryUnit)) {
      setSheetError(`Món "${selectedFood.name}" không phù hợp với đơn vị đã chọn. ${measurement.unitHint}.`);
      return null;
    }
    const amount = Number(pantryAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
      setSheetError('Nhập số lượng hợp lệ từ 0,001 đến 1.000.000.');
      return null;
    }
    return { food: selectedFood, amount: Number(amount.toFixed(3)), unit: pantryUnit };
  }, [pantryAmount, pantryUnit, selectedFood]);

  const changePantryAmount = useCallback(async (item, delta) => {
    const amount = Math.max(0.001, Number((item.amount + delta).toFixed(3)));
    setItemPending(item.id, true);
    setPantryError('');
    try {
      const result = await api.updateMyPantryItem(item.id, { amount, unit: item.unit });
      if (!result?.item || result.item.id !== item.id) throw new Error('Máy chủ chưa xác nhận thay đổi trong kho.');
      setPantryItems(current => current.map(row => row.id === item.id ? result.item : row));
      setPantryRetry(null);
    } catch (error) {
      setPantryError(error?.message || 'Không cập nhật được kho nhà.');
      setPantryRetry(() => () => changePantryAmount(item, delta));
    } finally {
      setItemPending(item.id, false);
    }
  }, [setItemPending]);

  const addSelectedToPantry = useCallback(async () => {
    const valid = validateSheetSelection();
    if (!valid) return;
    setSubmittingTarget('pantry');
    setSheetError('');
    clearMutationFeedback();
    try {
      let existing = pantryItems.find(row => row.foodId === valid.food.id);
      if (!existing && typeof api.getMyPantryItemByFoodId === 'function') {
        try {
          const lookup = await api.getMyPantryItemByFoodId(valid.food.id);
          if (lookup?.item) existing = lookup.item;
        } catch { /* Not in pantry yet. */ }
      }
      if (existing) {
        const merged = mergeQuantities(existing.amount, existing.unit, valid.amount, valid.unit);
        if (!merged?.compatible) {
          setSheetError(`Món "${valid.food.name}" đã có trong kho (${formatGroceryAmount(existing.amount)} ${formatGroceryUnit(existing.unit)}). Hãy chỉnh trực tiếp trong tab Kho nhà.`);
          return;
        }
        const updated = await api.updateMyPantryItem(existing.id, { amount: merged.amount, unit: merged.unit });
        if (!updated?.item?.id) throw new Error('Máy chủ chưa xác nhận nguyên liệu trong kho.');
        setPantryItems(current => {
          const existsInList = current.some(row => row.id === updated.item.id);
          return existsInList
            ? current.map(row => row.id === updated.item.id ? updated.item : row)
            : [...current, updated.item];
        });
        setSuccessMessage(`Đã cộng thêm ${valid.food.name} trong kho nhà.`);
        return;
      }

      const result = await api.createMyPantryItem({ foodId: valid.food.id, amount: valid.amount, unit: valid.unit });
      if (!result?.item?.id) throw new Error('Máy chủ chưa xác nhận nguyên liệu trong kho.');
      setPantryItems(current => [...current.filter(row => row.id !== result.item.id), result.item]);
      if (!result.replayed) {
        setPantryTotal(prevTotal => {
          setPantryOffset(prevOffset => (prevOffset >= prevTotal ? prevOffset + 1 : prevOffset));
          return prevTotal + 1;
        });
      }
      setSuccessMessage(`Đã thêm ${valid.food.name} vào kho nhà.`);
    } catch (error) {
      setSheetError(error?.message || 'Không lưu được nguyên liệu vào kho.');
    } finally {
      setSubmittingTarget('');
    }
  }, [clearMutationFeedback, pantryItems, validateSheetSelection]);

  const upsertShoppingBatch = useCallback(async (items, { replaceIncompatible = false, sourceLabel = '' } = {}) => {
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
      const addedCount = Array.isArray(result?.items) ? result.items.length : 0;
      if (addedCount > 0) {
        setSuccessMessage(
          sourceLabel || (addedCount === 1
            ? `Đã thêm ${result.items[0].name} vào danh sách đi chợ.`
            : `Đã đưa ${addedCount} món vào danh sách đi chợ.`),
        );
      }
      return result;
    }

    const first = items[0];
    const created = await api.createMyShoppingListItem(first);
    if (!created?.item?.id) throw new Error('Máy chủ chưa xác nhận món đã thêm vào giỏ.');
    setList(current => current && ({ ...current, items: [...current.items.filter(row => row.id !== created.item.id), created.item] }));
    setSuccessMessage(sourceLabel || `Đã thêm ${created.item.name} vào danh sách đi chợ.`);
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
        { sourceLabel: `Đã thêm ${valid.food.name} vào danh sách đi chợ.` },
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

  const addPantryItemToShopping = useCallback(async pantryItem => {
    const payload = buildCreateItemPayload(pantryItem);
    if (!payload) {
      setMutationError('Món này không thuộc danh sách dữ liệu hỗ trợ nên không thể thêm lại.');
      return;
    }
    setItemPending(pantryItem.id, true);
    clearMutationFeedback();
    try {
      await upsertShoppingBatch([payload], {
        sourceLabel: `Đã thêm ${pantryItem.name} vào danh sách đi chợ.`,
      });
    } catch (error) {
      setMutationError(error?.message || 'Không chuyển được món sang danh sách đi chợ.');
      setRetryAction(() => () => addPantryItemToShopping(pantryItem));
    } finally {
      setItemPending(pantryItem.id, false);
    }
  }, [clearMutationFeedback, setItemPending, upsertShoppingBatch]);

  const addLowStockToShopping = useCallback(async () => {
    if (!lowStockEligibleItems.length || creating) return;
    const payloads = lowStockEligibleItems.slice(0, 50).map(buildCreateItemPayload).filter(Boolean);
    if (!payloads.length) return;
    setCreating(true);
    clearMutationFeedback();
    try {
      await upsertShoppingBatch(payloads);
      setActiveTab('shop');
    } catch (error) {
      setMutationError(error?.message || 'Không đưa được nguyên liệu sắp hết vào danh sách.');
      setRetryAction(() => () => addLowStockToShopping());
    } finally {
      setCreating(false);
    }
  }, [clearMutationFeedback, creating, lowStockEligibleItems, upsertShoppingBatch]);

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

  const removePantryItem = useCallback(async item => {
    setItemPending(item.id, true);
    setPantryError('');
    try {
      await api.deleteMyPantryItem(item.id);
      setPantryItems(current => current.filter(row => row.id !== item.id));
      setPantryOffset(current => Math.max(0, current - 1));
      setPantryTotal(current => Math.max(0, current - 1));
      setPantryRetry(null);
    } catch (error) {
      setPantryError(error?.message || 'Không xóa được nguyên liệu trong kho.');
      setPantryRetry(() => () => removePantryItem(item));
    } finally {
      setItemPending(item.id, false);
    }
  }, [setItemPending]);

  const confirmDeletePantryItem = useCallback(pantryItem => {
    Alert.alert('Xóa nguyên liệu?', `Xóa ${pantryItem.name} khỏi kho nhà?`, [
      { text: 'Hủy', style: 'cancel' },
      { text: 'Xóa', style: 'destructive', onPress: () => removePantryItem(pantryItem) },
    ]);
  }, [removePantryItem]);

  async function loadMorePantry() {
    if (pantryPageLoading || pantryOffset >= pantryTotal) return;
    setPantryPageLoading(true);
    setPantryError('');
    try {
      const result = await api.getMyPantry({ limit: 100, offset: pantryOffset });
      const items = Array.isArray(result?.items) ? result.items : [];
      setPantryItems(current => [...current, ...items.filter(row => !current.some(existing => existing.id === row.id))]);
      setPantryOffset(pantryOffset + items.length);
      if (Number.isSafeInteger(result?.pagination?.total)) setPantryTotal(result.pagination.total);
    } catch (error) {
      setPantryError(error?.message || 'Không tải thêm được nguyên liệu.');
    } finally {
      setPantryPageLoading(false);
    }
  }

  async function runCreate(planId, intentKey) {
    setCreating(true);
    clearMutationFeedback();
    try {
      const result = await api.createMyShoppingList(planId, intentKey);
      const nextList = readListResponse(result);
      if (!nextList) throw new Error('Máy chủ chưa trả về danh sách đi chợ.');
      createIntent.current = null;
      setList(nextList);
      setExpandedItemId('');
      setDrafts({});
      setSuccessMessage('Đã lưu danh sách đi chợ.');
    } catch (error) {
      setMutationError(error?.message || 'Không tạo được danh sách đi chợ.');
      setRetryAction(() => () => runCreate(planId, intentKey));
    } finally {
      setCreating(false);
    }
  }

  function createManualList() {
    const intent = { planId: null, key: createIntentKey() };
    createIntent.current = intent;
    runCreate(null, intent.key);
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

  const mutateShoppingItem = useCallback(async (targetItem, patch, nextSuccess) => {
    setItemPending(targetItem.id, true);
    clearMutationFeedback();
    try {
      const updated = readItemResponse(await api.updateMyShoppingListItem(targetItem.id, patch), targetItem.id);
      setList(current => current && ({ ...current, items: current.items.map(row => row.id === updated.id ? updated : row) }));
      setExpandedItemId('');
      setSuccessMessage(nextSuccess);
    } catch (error) {
      setMutationError(error?.message || 'Không cập nhật được nguyên liệu.');
      setRetryAction(() => () => mutateShoppingItem(targetItem, patch, nextSuccess));
    } finally {
      setItemPending(targetItem.id, false);
    }
  }, [clearMutationFeedback, setItemPending]);

  const togglePurchased = useCallback(targetItem => {
    mutateShoppingItem(targetItem, { purchased: !targetItem.purchased }, 'Đã cập nhật trạng thái mua.');
  }, [mutateShoppingItem]);

  const quickStepShoppingItem = useCallback((targetItem, delta) => {
    const nextAmount = Math.max(0.001, Math.min(1_000_000, Number((targetItem.amount + delta).toFixed(3))));
    mutateShoppingItem(
      targetItem,
      { amount: nextAmount, unit: targetItem.unit },
      `Đã cập nhật ${targetItem.name} thành ${formatGroceryAmount(nextAmount)} ${formatGroceryUnit(targetItem.unit)}.`,
    );
  }, [mutateShoppingItem]);

  const useMissingAmount = useCallback((targetItem, missingAmount, missingUnit) => {
    mutateShoppingItem(
      targetItem,
      { amount: missingAmount, unit: missingUnit },
      `Đã điều chỉnh ${targetItem.name} còn ${formatGroceryAmount(missingAmount)} ${formatGroceryUnit(missingUnit)} theo lượng thiếu.`,
    );
  }, [mutateShoppingItem]);

  const toggleExpandItem = useCallback(itemId => {
    setExpandedItemId(current => current === itemId ? '' : itemId);
  }, []);

  const updateDraft = useCallback((targetItem, field, value) => {
    setDrafts(current => {
      const draft = { amount: String(targetItem.amount), unit: targetItem.unit, ...current[targetItem.id] };
      if (field === 'unit') {
        const amount = convertAmountBetweenUnits(draft.amount, draft.unit, value);
        return { ...current, [targetItem.id]: { amount: amount ?? '', unit: value } };
      }
      return { ...current, [targetItem.id]: { ...draft, [field]: value } };
    });
  }, []);

  const saveDraft = useCallback(targetItem => {
    const draft = drafts[targetItem.id] || { amount: String(targetItem.amount), unit: targetItem.unit };
    const amount = Number(draft.amount);
    const allowedUnits = getAllowedUnitOptions(targetItem).map(option => option.key);
    const unit = String(draft.unit || '').trim();
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
      setMutationError('Số lượng cần nằm trong khoảng từ 0,001 đến 1.000.000.');
      setRetryAction(null);
      return;
    }
    if (!allowedUnits.includes(unit)) {
      const measurement = getFoodMeasurement(targetItem);
      setMutationError(`Đơn vị không phù hợp với "${targetItem.name}". ${measurement.unitHint}.`);
      setRetryAction(null);
      return;
    }
    mutateShoppingItem(targetItem, { amount: Number(amount.toFixed(3)), unit }, `Đã lưu thay đổi cho ${targetItem.name}.`);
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
            setSuccessMessage(`${targetItem.name} đã được xóa khỏi danh sách.`);
            return;
          }
        } catch { /* Proceed to delete below. */ }
      }
      await api.deleteMyShoppingListItem(targetItem.id);
      setList(current => current && ({ ...current, items: current.items.filter(row => row.id !== targetItem.id) }));
      setSuccessMessage(`Đã xóa ${targetItem.name}.`);
    } catch (error) {
      setMutationError(error?.message || 'Không xóa được nguyên liệu.');
      setRetryAction(() => () => deleteShoppingItem(targetItem, true));
    } finally {
      setItemPending(targetItem.id, false);
    }
  }, [clearMutationFeedback, setItemPending]);

  const confirmDeleteShoppingItem = useCallback(targetItem => {
    Alert.alert('Xóa nguyên liệu?', `Xóa ${targetItem.name} khỏi danh sách đi chợ?`, [
      { text: 'Hủy', style: 'cancel' },
      { text: 'Xóa', style: 'destructive', onPress: () => deleteShoppingItem(targetItem) },
    ]);
  }, [deleteShoppingItem]);

  async function clearShoppingList() {
    if (!list) return;
    setCreating(true);
    clearMutationFeedback();
    setSyncConflicts([]);
    try {
      await api.clearMyShoppingList();
      setList(null);
      setExpandedItemId('');
      setDrafts({});
      setSuccessMessage('Đã xóa danh sách đi chợ.');
    } catch (error) {
      setMutationError(error?.message || 'Không xóa được danh sách đi chợ.');
      setRetryAction(() => () => clearShoppingList());
    } finally {
      setCreating(false);
    }
  }

  function confirmClearList() {
    if (!list) return;
    Alert.alert('Xóa danh sách đi chợ?', 'Toàn bộ món trong danh sách đi chợ hiện tại sẽ bị xóa.', [
      { text: 'Hủy', style: 'cancel' },
      { text: 'Xóa hết', style: 'destructive', onPress: clearShoppingList },
    ]);
  }

  const syncPurchasedToPantry = useCallback(async (overwriteIncompatible = false) => {
    const purchasedItems = (list?.items || []).filter(item => item.purchased);
    if (!purchasedItems.length || syncingToPantry) return;
    setSyncingToPantry(true);
    clearMutationFeedback();
    try {
      if (typeof api.syncPurchasedMyGroceryToPantry === 'function') {
        const result = await api.syncPurchasedMyGroceryToPantry({ overwriteIncompatible });
        if (Object.prototype.hasOwnProperty.call(result || {}, 'list')) {
          setList(readListResponse({ list: result.list }));
        }
        if (Array.isArray(result?.pantry?.items)) {
          setPantryItems(result.pantry.items);
          setPantryOffset(result.pantry.items.length);
          setPantryTotal(Number.isSafeInteger(result.pantry.total) ? result.pantry.total : result.pantry.items.length);
        }
        const conflicts = Array.isArray(result?.skippedConflicts) ? result.skippedConflicts : [];
        setSyncConflicts(conflicts);
        if (result?.syncedCount > 0) {
          setSuccessMessage(`Đã chuyển ${result.syncedCount} món đã mua vào kho nhà.`);
        }
        if (conflicts.length > 0) {
          setMutationError(`Có ${conflicts.length} món khác đơn vị với kho nhà nên chưa tự động ghi đè.`);
        }
        return;
      }

      let syncedCount = 0;
      const removedIds = new Set();
      let updatedPantry = [...pantryItems];
      const conflicts = [];
      for (const item of purchasedItems) {
        const payload = buildCreateItemPayload(item);
        if (!payload) continue;
        const existing = updatedPantry.find(row => row.foodId === item.foodId);
        if (existing) {
          const merged = mergeQuantities(existing.amount, existing.unit, item.amount, item.unit);
          if (!merged?.compatible && !overwriteIncompatible) {
            conflicts.push({
              itemId: item.id,
              foodId: item.foodId,
              name: item.name,
              shoppingAmount: item.amount,
              shoppingUnit: item.unit,
              pantryAmount: existing.amount,
              pantryUnit: existing.unit,
            });
            continue;
          }
          const patched = await api.updateMyPantryItem(existing.id, { amount: merged.amount, unit: merged.unit });
          if (patched?.item) updatedPantry = updatedPantry.map(row => row.id === existing.id ? patched.item : row);
        } else {
          const created = await api.createMyPantryItem(payload);
          if (created?.item) updatedPantry = [...updatedPantry.filter(row => row.foodId !== created.item.foodId), created.item];
        }
        await api.deleteMyShoppingListItem(item.id);
        removedIds.add(item.id);
        syncedCount += 1;
      }
      setPantryItems(updatedPantry);
      if (removedIds.size > 0) {
        setList(current => current && ({ ...current, items: current.items.filter(row => !removedIds.has(row.id)) }));
      }
      setSyncConflicts(conflicts);
      if (syncedCount > 0) setSuccessMessage(`Đã chuyển ${syncedCount} món đã mua vào kho nhà.`);
      if (conflicts.length > 0) setMutationError(`Có ${conflicts.length} món khác đơn vị với kho nhà nên chưa tự động ghi đè.`);
    } catch (error) {
      setMutationError(error?.message || 'Không chuyển được món đã mua vào kho.');
      setRetryAction(() => () => syncPurchasedToPantry(overwriteIncompatible));
    } finally {
      setSyncingToPantry(false);
    }
  }, [clearMutationFeedback, list?.items, pantryItems, syncingToPantry]);

  const markAllRemainingPurchased = useCallback(async () => {
    const pending = (list?.items || []).filter(item => !item.purchased);
    if (!pending.length || creating) return;
    setCreating(true);
    clearMutationFeedback();
    try {
      if (typeof api.markAllMyShoppingListItems === 'function') {
        const result = await api.markAllMyShoppingListItems(true);
        if (result?.list) setList(readListResponse({ list: result.list }));
        setSuccessMessage(`Đã đánh dấu đã mua ${pending.length} món.`);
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
      setSuccessMessage(`Đã đánh dấu đã mua ${pending.length} món.`);
    } catch (error) {
      setMutationError(error?.message || 'Không cập nhật được tất cả món còn lại.');
      setRetryAction(() => () => markAllRemainingPurchased());
    } finally {
      setCreating(false);
    }
  }, [clearMutationFeedback, creating, list?.items]);

  const renderShoppingItem = useCallback(({ item }) => (
    <ShoppingRow
      item={item}
      pantryCoverage={getPantryCoverageForItem(item, pantryItems)}
      draft={drafts[item.id] || { amount: String(item.amount), unit: item.unit }}
      isExpanded={expandedItemId === item.id}
      isPending={Boolean(pendingIds[item.id])}
      creating={creating}
      onTogglePurchased={togglePurchased}
      onQuickStep={quickStepShoppingItem}
      onUseMissingAmount={useMissingAmount}
      onToggleExpand={toggleExpandItem}
      onUpdateDraft={updateDraft}
      onSaveDraft={saveDraft}
      onConfirmDelete={confirmDeleteShoppingItem}
    />
  ), [
    confirmDeleteShoppingItem,
    creating,
    drafts,
    expandedItemId,
    pantryItems,
    pendingIds,
    quickStepShoppingItem,
    saveDraft,
    toggleExpandItem,
    togglePurchased,
    updateDraft,
    useMissingAmount,
  ]);

  const renderPantryItem = useCallback(({ item }) => (
    <PantryRow
      item={item}
      disabled={Boolean(pendingIds[item.id]) || creating}
      onChangeAmount={changePantryAmount}
      onAddToShopping={addPantryItemToShopping}
      onConfirmDelete={confirmDeletePantryItem}
    />
  ), [addPantryItemToShopping, changePantryAmount, confirmDeletePantryItem, creating, pendingIds]);

  const keyExtractor = useCallback(item => item.id, []);

  const isShopTab = activeTab === 'shop';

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
              <Text style={styles.small}>Hiển thị danh sách</Text>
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
            </View>
          </View>

          {lowStockEligibleItems.length > 0 ? (
            <View style={styles.lowStockNudge}>
              <View style={styles.lowStockCopy}>
                <Text style={styles.lowStockTitle}>Kho nhà có {lowStockEligibleItems.length} món sắp hết</Text>
                <Text style={styles.lowStockSubtitle}>Đưa nhanh vào danh sách đi chợ mà không cần tìm lại.</Text>
              </View>
              <MotionPressable
                accessibilityRole="button"
                haptic="selection"
                disabled={creating}
                style={styles.lowStockAction}
                onPress={addLowStockToShopping}
              >
                <Text style={styles.lowStockActionText}>Đưa vào giỏ</Text>
              </MotionPressable>
            </View>
          ) : null}

          {!list ? (
            <View style={styles.empty}>
              <Text style={styles.heading}>Chưa có danh sách đi chợ đã lưu.</Text>
              <Text style={styles.small}>
                {savedPlanId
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

  const pantryListHeader = (
    <View style={styles.listHeaderGap}>
      <Text style={styles.disclaimer}>
        Kho nhà và danh sách đi chợ chỉ chọn món từ dữ liệu thực phẩm đã tích hợp kèm đơn vị đong đếm phù hợp theo từng loại món.
      </Text>

      <View style={styles.pantrySummary}>
        <View style={styles.summaryHeader}>
          <View style={styles.summaryTitleBox}>
            <Text style={styles.pantrySummaryTitle}>Tóm tắt kho</Text>
            <Text style={styles.pantrySummaryCopy}>
              {pantryItems.length}/{pantryTotal} món đã tải · {lowStockCount} món sắp hết trong phần đã tải
            </Text>
          </View>
          <View style={styles.countBadge}>
            <Text style={styles.countText}>{lowStockCount} cần mua</Text>
          </View>
        </View>
        <ProgressBar value={pantryHealthyPercent} label="Tình trạng kho nhà" />
        {lowStockEligibleItems.length > 0 ? (
          <MotionPressable
            accessibilityRole="button"
            haptic="light"
            disabled={creating}
            style={styles.secondaryFullButton}
            onPress={addLowStockToShopping}
          >
            <Text style={styles.secondaryButtonText}>Đưa {lowStockEligibleItems.length} món sắp hết vào giỏ</Text>
          </MotionPressable>
        ) : null}
      </View>

      <View style={styles.sectionHeader}>
        <Text accessibilityRole="header" style={styles.section}>Nguyên liệu trong nhà</Text>
        <Text style={styles.sectionCount}>{pantryItems.length}/{pantryTotal}</Text>
      </View>

      {pantryLoading ? (
        <View style={styles.stateBox}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.stateText}>Đang tải kho nhà…</Text>
        </View>
      ) : !pantryItems.length ? (
        <View style={styles.empty}>
          <Text style={styles.small}>Kho nhà chưa có nguyên liệu đã lưu.</Text>
        </View>
      ) : null}
    </View>
  );

  const pantryListFooter = (
    <View style={styles.listFooterGap}>
      {pantryOffset < pantryTotal ? (
        <MotionPressable
          accessibilityRole="button"
          haptic="selection"
          style={styles.primaryButton}
          disabled={pantryPageLoading}
          onPress={loadMorePantry}
        >
          {pantryPageLoading
            ? <ActivityIndicator color={colors.surface} />
            : <Text style={styles.primaryText}>Tải thêm nguyên liệu ({pantryOffset}/{pantryTotal})</Text>}
        </MotionPressable>
      ) : null}
      {pantryError ? <Text accessibilityRole="alert" style={styles.error}>{pantryError}</Text> : null}
      {pantryRetry ? (
        <MotionPressable accessibilityRole="button" haptic="selection" style={styles.primaryButton} onPress={pantryRetry}>
          <Text style={styles.primaryText}>Thử lưu kho lại</Text>
        </MotionPressable>
      ) : null}
      <Text style={styles.disclaimer}>Giá trị dinh dưỡng trong thực đơn chỉ là ước tính, không phải tư vấn y tế.</Text>
    </View>
  );

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <MotionPressable
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          haptic="selection"
          style={styles.backButton}
          onPress={onBack}
        >
          <AppIcon name="chevron-left" size={22} color={colors.text} />
        </MotionPressable>
        <View style={styles.headerCopy}>
          <Text accessibilityRole="header" style={styles.title}>
            {isShopTab ? 'Đi Chợ' : 'Kho Nguyên Liệu'}
          </Text>
        </View>
        {isShopTab ? (
          list ? (
            <MotionPressable
              accessibilityRole="button"
              haptic="light"
              style={styles.headerPill}
              disabled={creating}
              onPress={confirmClearList}
            >
              <Text style={styles.headerPillDanger}>Xóa hết</Text>
            </MotionPressable>
          ) : <View style={styles.headerSpacer} />
        ) : (
          <MotionPressable
            accessibilityRole="button"
            haptic="selection"
            style={styles.headerPill}
            onPress={() => setLoadVersion(value => value + 1)}
          >
            <Text style={styles.headerPillText}>Đồng bộ</Text>
          </MotionPressable>
        )}
      </View>

      <View accessibilityRole="tablist" style={styles.tabBar}>
        <MotionPressable
          accessibilityRole="tab"
          accessibilityLabel="Chế độ đi chợ"
          accessibilityState={{ selected: isShopTab }}
          haptic="selection"
          style={[styles.tabPill, isShopTab && styles.tabPillActive]}
          onPress={() => setActiveTab('shop')}
        >
          <Text style={[styles.tabText, isShopTab && styles.tabTextActive]}>
            Đi chợ ({remainingCount})
          </Text>
        </MotionPressable>
        <MotionPressable
          accessibilityRole="tab"
          accessibilityLabel="Kho nguyên liệu"
          accessibilityState={{ selected: !isShopTab }}
          haptic="selection"
          style={[styles.tabPill, !isShopTab && styles.tabPillActive]}
          onPress={() => setActiveTab('pantry')}
        >
          <Text style={[styles.tabText, !isShopTab && styles.tabTextActive]}>
            Kho nhà ({pantryTotal})
          </Text>
        </MotionPressable>
      </View>

      {(mutationError || successMessage || syncConflicts.length > 0 || addConflict) ? (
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

          {syncConflicts.length > 0 ? (
            <View style={styles.noticeBanner}>
              <View style={styles.conflictCopy}>
                <Text style={styles.noticeBannerTitle}>Chưa gộp được {syncConflicts.length} món khác đơn vị</Text>
                <Text style={styles.noticeBannerText}>
                  {syncConflicts.map(entry => `${entry.name} (kho: ${entry.pantryAmount} ${formatGroceryUnit(entry.pantryUnit)}, giỏ: ${entry.shoppingAmount} ${formatGroceryUnit(entry.shoppingUnit)})`).join('; ')}
                </Text>
                <View style={styles.bannerActions}>
                  <MotionPressable
                    accessibilityRole="button"
                    haptic="light"
                    disabled={syncingToPantry}
                    style={styles.bannerActionButton}
                    onPress={() => syncPurchasedToPantry(true)}
                  >
                    <Text style={styles.bannerActionText}>Ghi đè theo đơn vị mới</Text>
                  </MotionPressable>
                  <MotionPressable
                    accessibilityRole="button"
                    haptic="selection"
                    style={styles.bannerDismissButton}
                    onPress={() => setSyncConflicts([])}
                  >
                    <Text style={styles.bannerDismissText}>Giữ nguyên</Text>
                  </MotionPressable>
                </View>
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

      {isShopTab ? (
        <SectionList
          sections={!loading && !loadError && list ? shoppingSections : EMPTY_SECTIONS}
          keyExtractor={keyExtractor}
          renderItem={renderShoppingItem}
          renderSectionHeader={({ section }) => (
            <View style={styles.sectionHeader}>
              <Text accessibilityRole="header" style={styles.section}>{section.title}</Text>
              <Text style={styles.sectionCount}>{section.data.length} món</Text>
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
      ) : (
        <FlatList
          data={!pantryLoading ? pantryItems : []}
          keyExtractor={keyExtractor}
          renderItem={renderPantryItem}
          ListHeaderComponent={pantryListHeader}
          ListFooterComponent={pantryListFooter}
          style={styles.listScroll}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={14}
          maxToRenderPerBatch={14}
          windowSize={7}
        />
      )}

      <View style={styles.bottomBar}>
        {isShopTab ? (
          <>
            <MotionPressable
              accessibilityRole="button"
              haptic="selection"
              style={styles.bottomSecondary}
              onPress={() => openCatalogSheet('shopping')}
            >
              <Text style={styles.bottomSecondaryText}>Thêm món</Text>
            </MotionPressable>
            {purchasedCount > 0 ? (
              <MotionPressable
                accessibilityRole="button"
                haptic="light"
                style={styles.bottomPrimary}
                disabled={syncingToPantry || creating}
                onPress={() => syncPurchasedToPantry(false)}
              >
                {syncingToPantry
                  ? <ActivityIndicator color={colors.surface} />
                  : <Text style={styles.bottomPrimaryText}>Đưa {purchasedCount} món vào kho</Text>}
              </MotionPressable>
            ) : remainingCount > 0 ? (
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
          </>
        ) : (
          <>
            <MotionPressable
              accessibilityRole="button"
              haptic="selection"
              style={styles.bottomSecondary}
              onPress={() => setLoadVersion(value => value + 1)}
            >
              <Text style={styles.bottomSecondaryText}>Đồng bộ</Text>
            </MotionPressable>
            <MotionPressable
              accessibilityRole="button"
              haptic="light"
              style={styles.bottomPrimary}
              onPress={() => openCatalogSheet('pantry')}
            >
              <Text style={styles.bottomPrimaryText}>Thêm nguyên liệu</Text>
            </MotionPressable>
          </>
        )}
      </View>

      <CatalogPickerSheet
        visible={catalogSheetVisible}
        targetMode={catalogTarget}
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
        amount={pantryAmount}
        onChangeAmount={value => { setPantryAmount(value); setSheetError(''); }}
        unit={pantryUnit}
        onSelectUnit={handleSelectAddUnit}
        submittingTarget={submittingTarget}
        sheetError={sheetError}
        onSubmitSearch={submitCatalogSearchNow}
        onRetryCatalog={submitCatalogSearchNow}
        onLoadMore={() => loadCatalog({ query: catalogQuery, category: catalogCategory, page: catalogPage + 1, append: true })}
        onAddToPantry={addSelectedToPantry}
        onAddToShopping={addSelectedToShoppingList}
        onClose={closeCatalogSheet}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  header: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
  },
  backButton: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'flex-start' },
  headerCopy: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontWeight: '800', fontSize: 20, textAlign: 'center' },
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
    minWidth: 32,
    minHeight: 32,
    borderRadius: radius.sm,
    backgroundColor: colors.dangerSoft,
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
});
