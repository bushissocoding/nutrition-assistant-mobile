import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import TextInput from '../../shared/components/ScalableTextInput';
import { api } from '../../services/api';
import { colors, radius } from '../../theme/tokens';
import {
  buildCreateItemPayload,
  convertAmountBetweenUnits,
  filterShoppingItems,
  formatGroceryUnit,
  getAllowedUnitOptions,
  getDefaultAmountForUnit,
  getFoodMeasurement,
  getStepDeltaForUnit,
} from './grocery-model';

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

const UnitChips = memo(function UnitChips({ options, selectedUnit, onSelect, disabled, testPrefix }) {
  return (
    <View style={styles.unitChipRow}>
      {options.map(unit => {
        const active = selectedUnit === unit.key;
        return (
          <Pressable
            key={unit.key}
            testID={testPrefix ? `${testPrefix}-${unit.key}` : undefined}
            accessibilityRole="button"
            accessibilityLabel={`Chọn đơn vị ${unit.label}`}
            accessibilityState={{ selected: active, disabled: Boolean(disabled) }}
            disabled={disabled}
            onPress={() => onSelect(unit.key)}
            style={[styles.unitChip, active && styles.unitChipActive]}
          >
            <Text numberOfLines={1} style={[styles.unitChipText, active && styles.unitChipTextActive]}>
              {unit.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
});

const PantryRow = memo(function PantryRow({ item, disabled, onChangeAmount, onAddToShopping, onConfirmDelete }) {
  const measurement = getFoodMeasurement(item);
  const delta = getStepDeltaForUnit(item.unit);
  const isLow = item.amount <= delta;

  return (
    <View style={styles.pantryRow}>
      <View style={[styles.pantryState, isLow && styles.pantryStateLow]}>
        <Text style={[styles.pantryStateText, isLow && styles.pantryStateTextLow]}>{isLow ? '!' : '✓'}</Text>
      </View>
      <View style={styles.pantryCopy}>
        <Text style={styles.pantryName}>{item.name}</Text>
        <Text style={styles.pantryHint}>
          {measurement.categoryLabel} · {measurement.unitHint}
        </Text>
        <Text style={styles.pantryMeta} numberOfLines={1}>
          {item.source?.label || item.source?.id || 'Snapshot nguồn'} · {item.source?.recordId || item.foodId}
        </Text>
      </View>
      <View style={styles.pantryActionsCol}>
        <View style={styles.amountControls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Giảm ${item.name}`}
            disabled={disabled}
            style={styles.amountButton}
            onPress={() => onChangeAmount(item, -delta)}
          >
            <Text style={styles.amountButtonText}>−</Text>
          </Pressable>
          <Text accessibilityLabel={`${item.name}, ${item.amount} ${item.unit}`} style={styles.amountValue} numberOfLines={1}>
            {item.amount} {formatGroceryUnit(item.unit)}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Tăng ${item.name}`}
            disabled={disabled}
            style={styles.amountButton}
            onPress={() => onChangeAmount(item, delta)}
          >
            <Text style={styles.amountButtonText}>＋</Text>
          </Pressable>
        </View>
        <View style={styles.pantrySubActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Thêm ${item.name} vào giỏ`}
            disabled={disabled}
            style={styles.inlinePillButton}
            onPress={() => onAddToShopping(item)}
          >
            <Text numberOfLines={1} style={styles.inlinePillText}>Vào giỏ</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Xóa ${item.name} khỏi kho`}
            disabled={disabled}
            style={styles.inlineDeleteButton}
            onPress={() => onConfirmDelete(item)}
          >
            <Text style={styles.deleteIconText}>×</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
});

const ShoppingRow = memo(function ShoppingRow({
  item,
  draft,
  isExpanded,
  isPending,
  creating,
  onTogglePurchased,
  onToggleExpand,
  onUpdateDraft,
  onSaveDraft,
  onConfirmDelete,
}) {
  const locked = isPending || creating;
  const measurement = getFoodMeasurement(item);
  const unitOptions = getAllowedUnitOptions(item);

  return (
    <View style={[styles.shoppingRow, item.purchased && styles.shoppingRowPurchased]}>
      <View style={styles.shoppingTopRow}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`${item.purchased ? 'Đánh dấu chưa mua' : 'Đánh dấu đã mua'} ${item.name}`}
          accessibilityState={{ checked: item.purchased, disabled: locked }}
          style={[styles.check, item.purchased && styles.checked]}
          disabled={locked}
          onPress={() => onTogglePurchased(item)}
        >
          <Text style={styles.checkText}>{item.purchased ? '✓' : ''}</Text>
        </Pressable>
        <Pressable style={styles.shoppingMainCopy} onPress={() => onToggleExpand(item.id)}>
          <Text style={[styles.name, item.purchased && styles.strike]}>{item.name}</Text>
          <Text accessibilityLabel={`${item.name}, ${item.amount} ${item.unit}`} style={styles.savedAmount}>
            {item.amount} {formatGroceryUnit(item.unit)} · {measurement.categoryLabel}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Chỉnh sửa ${item.name}`}
          disabled={locked}
          style={styles.rowIconButton}
          onPress={() => onToggleExpand(item.id)}
        >
          <Text numberOfLines={1} style={styles.rowEditText}>{isExpanded ? 'Đóng' : 'Sửa'}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Xóa ${item.name}`}
          disabled={locked}
          style={styles.rowDeleteIconButton}
          onPress={() => onConfirmDelete(item)}
        >
          <Text style={styles.deleteIconText}>×</Text>
        </Pressable>
      </View>
      {isExpanded ? (
        <View style={styles.editDrawer}>
          <View style={styles.editRow}>
            <TextInput
              accessibilityLabel={`Số lượng ${item.name}`}
              placeholder={`Số lượng ${item.name}`}
              value={draft.amount}
              onChangeText={value => onUpdateDraft(item, 'amount', value)}
              keyboardType="decimal-pad"
              style={styles.inputAmount}
              editable={!locked}
            />
            <View style={styles.unitTagBox}>
              <Text numberOfLines={1} style={styles.unitTagText}>{formatGroceryUnit(draft.unit)}</Text>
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
            <Pressable
              accessibilityRole="button"
              style={styles.drawerSaveButton}
              disabled={locked}
              onPress={() => onSaveDraft(item)}
            >
              {isPending
                ? <ActivityIndicator color="white" />
                : <Text numberOfLines={1} accessibilityLabel={`Lưu thay đổi ${item.name}`} style={styles.drawerSaveText}>Lưu thay đổi</Text>}
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
});

export default function GroceryScreen({ savedPlanId = null, onBack }) {
  const [viewMode, setViewMode] = useState('overview');
  const [shopFilter, setShopFilter] = useState('all');
  const [pantryItems, setPantryItems] = useState([]);
  const [pantryTotal, setPantryTotal] = useState(0);
  const [pantryOffset, setPantryOffset] = useState(0);
  const [pantryPageLoading, setPantryPageLoading] = useState(false);

  const [addingPantryItem, setAddingPantryItem] = useState(false);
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
  const [selectedFood, setSelectedFood] = useState(null);

  const [pantryError, setPantryError] = useState('');
  const [pantryLoading, setPantryLoading] = useState(true);
  const [pantryAmount, setPantryAmount] = useState('100');
  const [pantryUnit, setPantryUnit] = useState('g');
  const [pantryRetry, setPantryRetry] = useState(null);
  const [list, setList] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [loadVersion, setLoadVersion] = useState(0);
  const [creating, setCreating] = useState(false);
  const [pendingItemId, setPendingItemId] = useState('');
  const [expandedItemId, setExpandedItemId] = useState('');
  const [drafts, setDrafts] = useState({});
  const [mutationError, setMutationError] = useState('');
  const [retryAction, setRetryAction] = useState(null);
  const [successMessage, setSuccessMessage] = useState('');
  const [syncingToPantry, setSyncingToPantry] = useState(false);
  const createIntent = useRef(null);
  const catalogRequestId = useRef(0);

  const itemCount = list?.items?.length || 0;
  const purchasedCount = useMemo(() => (list?.items || []).filter(item => item.purchased).length, [list]);
  const remainingCount = itemCount - purchasedCount;
  const purchaseProgress = itemCount ? purchasedCount / itemCount * 100 : 0;
  const lowStockCount = useMemo(
    () => pantryItems.filter(item => item.amount <= getStepDeltaForUnit(item.unit)).length,
    [pantryItems],
  );
  const visibleShoppingItems = useMemo(
    () => filterShoppingItems(list?.items, viewMode === 'shop' ? shopFilter : 'all'),
    [list, shopFilter, viewMode],
  );

  const selectedMeasurement = useMemo(
    () => (selectedFood ? getFoodMeasurement(selectedFood) : null),
    [selectedFood],
  );
  const selectedUnitOptions = useMemo(
    () => (selectedFood ? getAllowedUnitOptions(selectedFood) : []),
    [selectedFood],
  );

  const clearMutationFeedback = useCallback(() => {
    setMutationError('');
    setSuccessMessage('');
    setRetryAction(null);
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
    Promise.allSettled([api.getMyShoppingList(), api.getMyPantry({ limit: 100, offset: 0 })]).then(([listResult, pantryResult]) => {
      if (!active) return;
      if (listResult.status === 'fulfilled') setList(readListResponse(listResult.value));
      else setLoadError(listResult.reason?.message || 'Không tải được danh sách đi chợ.');
      if (pantryResult.status === 'fulfilled' && Array.isArray(pantryResult.value?.items)) {
        setPantryItems(pantryResult.value.items);
        setPantryOffset(pantryResult.value.items.length);
        setPantryTotal(Number.isSafeInteger(pantryResult.value.pagination?.total) ? pantryResult.value.pagination.total : pantryResult.value.items.length);
      } else {
        setPantryError(pantryResult.status === 'rejected' ? pantryResult.reason?.message || 'Không tải được kho nhà.' : 'Máy chủ trả về kho nhà không đúng định dạng.');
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
      const result = typeof api.browseFoodCatalog === 'function'
        ? await api.browseFoodCatalog({ query: query.trim(), category, page, pageSize: 20 })
        : await api.searchSourcedFoods(query.trim(), { page });
      if (catalogRequestId.current !== requestSeq) return;
      const items = Array.isArray(result?.items) ? result.items : [];
      setCatalogItems(current => append ? [...current, ...items] : items);
      setCatalogPage(page);
      setCatalogCount(Number.isSafeInteger(result?.count) ? result.count : items.length);
      if (Number.isSafeInteger(result?.totalCatalogCount)) setCatalogTotalCount(result.totalCatalogCount);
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
    if (!addingPantryItem) return;
    loadCatalog({ query: catalogQuery, category: catalogCategory, page: 1, append: false });
  }, [addingPantryItem, catalogCategory]);

  useEffect(() => {
    if (!selectedFood) return;
    const measurement = getFoodMeasurement(selectedFood);
    setPantryUnit(measurement.defaultUnit);
    setPantryAmount(getDefaultAmountForUnit(measurement.defaultUnit));
  }, [selectedFood?.id]);

  const handleSelectFood = useCallback(food => {
    setSelectedFood(food);
    setPantryError('');
    setMutationError('');
  }, []);

  const handleSelectAddUnit = useCallback(unit => {
    setPantryUnit(unit);
    setPantryAmount(current => {
      const numeric = Number(current);
      if (!Number.isFinite(numeric) || numeric <= 0 || current === '100' || current === '1') {
        return getDefaultAmountForUnit(unit);
      }
      return current;
    });
  }, []);

  const changePantryAmount = useCallback(async (item, delta) => {
    const amount = Math.max(0.001, Number((item.amount + delta).toFixed(3)));
    setPendingItemId(item.id);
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
      setPendingItemId('');
    }
  }, []);

  async function addSelectedToPantry() {
    if (!selectedFood) {
      setPantryError('Hãy chọn một món trong danh sách để thêm vào kho.');
      return;
    }
    const measurement = getFoodMeasurement(selectedFood);
    if (!measurement.allowedUnits.includes(pantryUnit)) {
      setPantryError(`Món "${selectedFood.name}" không phù hợp với đơn vị đã chọn. ${measurement.unitHint}.`);
      return;
    }
    const amount = Number(pantryAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
      setPantryError('Nhập số lượng hợp lệ từ 0,001 đến 1.000.000.');
      return;
    }
    setPendingItemId(selectedFood.id);
    setPantryError('');
    setSuccessMessage('');
    try {
      const result = await api.createMyPantryItem({ foodId: selectedFood.id, amount, unit: pantryUnit });
      if (!result?.item?.id) throw new Error('Máy chủ chưa xác nhận nguyên liệu trong kho.');
      setPantryItems(current => [...current.filter(item => item.id !== result.item.id), result.item]);
      if (!result.replayed) setPantryTotal(current => current + 1);
      setPantryRetry(null);
      setSuccessMessage(`Đã thêm ${selectedFood.name} vào kho nhà.`);
    } catch (error) {
      setPantryError(error?.message || 'Không lưu được nguyên liệu vào kho.');
      setPantryRetry(() => () => addSelectedToPantry());
    } finally {
      setPendingItemId('');
    }
  }

  async function addSelectedToShoppingList() {
    if (!selectedFood) {
      setPantryError('Hãy chọn một món trong danh sách để thêm vào giỏ.');
      return;
    }
    const measurement = getFoodMeasurement(selectedFood);
    if (!measurement.allowedUnits.includes(pantryUnit)) {
      setPantryError(`Món "${selectedFood.name}" không phù hợp với đơn vị đã chọn. ${measurement.unitHint}.`);
      return;
    }
    const amount = Number(pantryAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
      setPantryError('Nhập số lượng hợp lệ từ 0,001 đến 1.000.000.');
      return;
    }
    setPendingItemId(`shop-${selectedFood.id}`);
    setPantryError('');
    clearMutationFeedback();
    try {
      await ensureCurrentShoppingList();
      const result = await api.createMyShoppingListItem({ foodId: selectedFood.id, amount, unit: pantryUnit });
      if (!result?.item?.id) throw new Error('Máy chủ chưa xác nhận món đã thêm vào giỏ.');
      setList(current => current && ({ ...current, items: [...current.items, result.item] }));
      setSuccessMessage(`Đã thêm ${result.item.name} vào danh sách đi chợ.`);
    } catch (error) {
      setMutationError(error?.message || 'Không thêm được món vào danh sách đi chợ.');
    } finally {
      setPendingItemId('');
    }
  }

  const addPantryItemToShopping = useCallback(async pantryItem => {
    const payload = buildCreateItemPayload(pantryItem);
    if (!payload) {
      setMutationError('Món này không thuộc danh sách dữ liệu hỗ trợ nên không thể thêm lại.');
      return;
    }
    setPendingItemId(pantryItem.id);
    clearMutationFeedback();
    try {
      await ensureCurrentShoppingList();
      const result = await api.createMyShoppingListItem(payload);
      if (!result?.item?.id) throw new Error('Máy chủ chưa xác nhận món đã thêm vào giỏ.');
      setList(current => current && ({
        ...current,
        items: [...current.items.filter(row => row.id !== result.item.id), result.item],
      }));
      setSuccessMessage(`Đã thêm ${pantryItem.name} vào danh sách đi chợ.`);
    } catch (error) {
      setMutationError(error?.message || 'Không chuyển được món sang danh sách đi chợ.');
    } finally {
      setPendingItemId('');
    }
  }, [clearMutationFeedback, ensureCurrentShoppingList]);

  async function removePantryItem(item) {
    setPendingItemId(item.id);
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
      setPendingItemId('');
    }
  }

  const confirmDeletePantryItem = useCallback(pantryItem => {
    Alert.alert('Xóa nguyên liệu?', `Xóa ${pantryItem.name} khỏi kho nhà?`, [
      { text: 'Hủy', style: 'cancel' },
      { text: 'Xóa', style: 'destructive', onPress: () => removePantryItem(pantryItem) },
    ]);
  }, []);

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
    setPendingItemId(targetItem.id);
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
      setPendingItemId('');
    }
  }, [clearMutationFeedback]);

  const togglePurchased = useCallback(targetItem => {
    mutateShoppingItem(targetItem, { purchased: !targetItem.purchased }, 'Đã cập nhật trạng thái mua.');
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
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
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
    mutateShoppingItem(targetItem, { amount, unit }, `Đã lưu thay đổi cho ${targetItem.name}.`);
  }, [drafts, mutateShoppingItem]);

  const deleteShoppingItem = useCallback(async (targetItem, isRetry = false) => {
    setPendingItemId(targetItem.id);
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
        } catch {}
      }
      await api.deleteMyShoppingListItem(targetItem.id);
      setList(current => current && ({ ...current, items: current.items.filter(row => row.id !== targetItem.id) }));
      setSuccessMessage(`Đã xóa ${targetItem.name}.`);
    } catch (error) {
      setMutationError(error?.message || 'Không xóa được nguyên liệu.');
      setRetryAction(() => () => deleteShoppingItem(targetItem, true));
    } finally {
      setPendingItemId('');
    }
  }, [clearMutationFeedback]);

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

  async function syncPurchasedToPantry() {
    const purchasedItems = (list?.items || []).filter(item => item.purchased);
    if (!purchasedItems.length || syncingToPantry) return;
    setSyncingToPantry(true);
    clearMutationFeedback();
    let syncedCount = 0;
    const removedIds = new Set();
    let updatedPantry = [...pantryItems];
    let failedMessage = '';

    for (const item of purchasedItems) {
      const payload = buildCreateItemPayload(item);
      if (!payload) {
        if (!failedMessage) failedMessage = `Món "${item.name}" không thuộc danh sách dữ liệu hỗ trợ.`;
        continue;
      }
      try {
        let existing = updatedPantry.find(row => row.foodId === item.foodId);
        if (!existing && typeof api.getMyPantryItemByFoodId === 'function') {
          try {
            const lookup = await api.getMyPantryItemByFoodId(item.foodId);
            if (lookup?.item) existing = lookup.item;
          } catch { /* Not in pantry yet. */ }
        }
        if (existing) {
          const nextAmount = existing.unit === item.unit
            ? Math.min(1_000_000, Number((existing.amount + item.amount).toFixed(3)))
            : item.amount;
          const nextUnit = existing.unit === item.unit ? existing.unit : item.unit;
          const patched = await api.updateMyPantryItem(existing.id, { amount: nextAmount, unit: nextUnit });
          if (patched?.item) {
            updatedPantry = updatedPantry.map(row => row.id === existing.id ? patched.item : row);
          }
        } else {
          const created = await api.createMyPantryItem(payload);
          if (created?.item) {
            updatedPantry = [...updatedPantry.filter(row => row.foodId !== created.item.foodId), created.item];
            if (!created.replayed) setPantryTotal(current => current + 1);
          }
        }
        await api.deleteMyShoppingListItem(item.id);
        removedIds.add(item.id);
        syncedCount += 1;
      } catch (error) {
        if (!failedMessage) failedMessage = error?.message || `Không chuyển được ${item.name} vào kho.`;
      }
    }

    setPantryItems(updatedPantry);
    if (removedIds.size > 0) {
      setList(current => current && ({ ...current, items: current.items.filter(row => !removedIds.has(row.id)) }));
    }
    if (syncedCount > 0) setSuccessMessage(`Đã chuyển ${syncedCount} món đã mua vào kho nhà.`);
    if (failedMessage) setMutationError(failedMessage);
    setSyncingToPantry(false);
  }

  async function markAllRemainingPurchased() {
    const pending = (list?.items || []).filter(item => !item.purchased);
    if (!pending.length) return;
    setCreating(true);
    clearMutationFeedback();
    try {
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
    } finally {
      setCreating(false);
    }
  }

  const renderCatalogPanel = () => (
    <View style={styles.addPanel}>
      <View style={styles.catalogHeaderRow}>
        <Text style={styles.catalogTitle}>Danh sách món ăn dữ liệu</Text>
        {catalogTotalCount > 0 ? (
          <Text style={styles.catalogBadge}>{catalogCount}/{catalogTotalCount} món</Text>
        ) : null}
      </View>
      <Text style={styles.pantryHint}>
        Chỉ thêm được món có trong danh sách dữ liệu. Chọn món để hệ thống áp dụng đơn vị đong đếm phù hợp.
      </Text>

      <View style={styles.addPantryRow}>
        <TextInput
          accessibilityLabel="Tìm món trong danh sách dữ liệu"
          value={catalogQuery}
          onChangeText={setCatalogQuery}
          placeholder="Tìm món ăn (vd: Cà chua, Phở, Sữa...)"
          style={styles.pantryInput}
          returnKeyType="search"
          maxLength={100}
          onSubmitEditing={() => loadCatalog({ query: catalogQuery, category: catalogCategory, page: 1, append: false })}
        />
        <Pressable
          accessibilityRole="button"
          style={styles.addPantryButton}
          disabled={catalogLoading}
          onPress={() => loadCatalog({ query: catalogQuery, category: catalogCategory, page: 1, append: false })}
        >
          {catalogLoading
            ? <ActivityIndicator color="white" />
            : <Text numberOfLines={1} style={styles.addPantryButtonText}>Tìm kiếm</Text>}
        </Pressable>
      </View>

      {catalogCategories.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryChipScroll}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: catalogCategory === '' }}
            style={[styles.categoryChip, catalogCategory === '' && styles.categoryChipActive]}
            onPress={() => setCatalogCategory('')}
          >
            <Text numberOfLines={1} style={[styles.categoryChipText, catalogCategory === '' && styles.categoryChipTextActive]}>
              Tất cả
            </Text>
          </Pressable>
          {catalogCategories.map(category => {
            const active = catalogCategory === category.key;
            return (
              <Pressable
                key={category.key}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.categoryChip, active && styles.categoryChipActive]}
                onPress={() => setCatalogCategory(category.key)}
              >
                <Text numberOfLines={1} style={[styles.categoryChipText, active && styles.categoryChipTextActive]}>
                  {category.label} ({category.count})
                </Text>
              </Pressable>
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
              <Text numberOfLines={1} style={styles.selectedCategoryText}>{selectedMeasurement.categoryLabel}</Text>
            </View>
          </View>
          <View style={styles.addPantryRow}>
            <TextInput
              accessibilityLabel="Số lượng trong kho"
              value={pantryAmount}
              onChangeText={setPantryAmount}
              keyboardType="decimal-pad"
              placeholder="Số lượng"
              style={styles.pantryInput}
            />
            <View style={styles.unitTagBox}>
              <Text numberOfLines={1} style={styles.unitTagText}>{formatGroceryUnit(pantryUnit)}</Text>
            </View>
          </View>
          <UnitChips
            testPrefix="add-unit"
            options={selectedUnitOptions}
            selectedUnit={pantryUnit}
            disabled={Boolean(pendingItemId)}
            onSelect={handleSelectAddUnit}
          />
          <Text style={styles.measurementHint}>{selectedMeasurement.unitHint}</Text>
          <View style={styles.addActionRow}>
            <Pressable
              accessibilityRole="button"
              style={styles.equalSecondaryButton}
              disabled={Boolean(pendingItemId)}
              onPress={addSelectedToPantry}
            >
              <Text numberOfLines={1} style={styles.actionText}>Thêm vào kho</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={styles.equalPrimaryButton}
              disabled={Boolean(pendingItemId)}
              onPress={addSelectedToShoppingList}
            >
              <Text numberOfLines={1} style={styles.primaryInlineText}>Thêm vào giỏ</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {catalogError ? <Text accessibilityRole="alert" style={styles.error}>{catalogError}</Text> : null}

      {catalogLoading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.stateText}>Đang tải danh sách món ăn…</Text>
        </View>
      ) : catalogItems.length === 0 && !catalogError ? (
        <Text style={styles.pantryHint}>
          Không có món nào phù hợp trong danh sách dữ liệu. Chỉ hỗ trợ thêm món có trong danh sách đã cung cấp.
        </Text>
      ) : (
        <View style={styles.catalogList}>
          {catalogItems.map(food => {
            const measurement = getFoodMeasurement(food);
            const active = selectedFood?.id === food.id;
            return (
              <Pressable
                key={food.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.searchResult, active && styles.searchResultActive]}
                onPress={() => handleSelectFood(food)}
              >
                <View style={styles.catalogItemCopy}>
                  <Text style={styles.pantryName}>{food.name}</Text>
                  <Text style={styles.pantryHint}>
                    {measurement.categoryLabel} · {measurement.unitHint}
                  </Text>
                </View>
                <View style={[styles.selectPill, active && styles.selectPillActive]}>
                  <Text numberOfLines={1} style={[styles.selectPillText, active && styles.selectPillTextActive]}>
                    {active ? 'Đã chọn' : 'Chọn'}
                  </Text>
                </View>
              </Pressable>
            );
          })}
          {catalogItems.length < catalogCount ? (
            <Pressable
              accessibilityRole="button"
              style={styles.loadMoreCatalogButton}
              disabled={catalogLoadingMore}
              onPress={() => loadCatalog({ query: catalogQuery, category: catalogCategory, page: catalogPage + 1, append: true })}
            >
              {catalogLoadingMore
                ? <ActivityIndicator color={colors.primaryDark} />
                : <Text numberOfLines={1} style={styles.actionText}>Tải thêm món ({catalogItems.length}/{catalogCount})</Text>}
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );

  const isShopMode = viewMode === 'shop';

  return (
    <View style={styles.root}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            style={styles.backButton}
            onPress={() => (isShopMode ? setViewMode('overview') : onBack?.())}
          >
            <Text style={styles.backGlyph}>‹</Text>
          </Pressable>
          <View style={styles.headerCopy}>
            <Text accessibilityRole="header" style={[styles.title, isShopMode && styles.shopTitle]}>
              {isShopMode ? 'Đi Chợ' : 'Nguyên liệu'}
            </Text>
          </View>
          {isShopMode ? (
            list ? (
              <Pressable accessibilityRole="button" style={styles.headerPill} disabled={creating} onPress={confirmClearList}>
                <Text numberOfLines={1} style={styles.headerPillDanger}>Xóa hết</Text>
              </Pressable>
            ) : <View style={styles.headerSpacer} />
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Chế độ đi chợ"
              style={styles.headerPill}
              onPress={() => setViewMode('shop')}
            >
              <Text numberOfLines={1} style={styles.headerPillText}>Đi Chợ ({remainingCount})</Text>
            </Pressable>
          )}
        </View>

        {!isShopMode ? (
          <>
            <Text style={styles.disclaimer}>
              Kho nhà và danh sách đi chợ chỉ chọn món từ dữ liệu thực phẩm đã tích hợp kèm đơn vị đong đếm phù hợp theo từng loại món.
            </Text>

            <View style={styles.pantrySummary}>
              <View style={styles.pantrySummaryTop}>
                <View style={styles.summaryTitleBox}>
                  <Text style={styles.pantrySummaryTitle}>Tóm tắt kho</Text>
                  <Text style={styles.pantrySummaryCopy}>
                    {pantryItems.length}/{pantryTotal} món đã tải · {lowStockCount} món sắp hết trong phần đã tải
                  </Text>
                </View>
                <View style={styles.needBadge}>
                  <Text numberOfLines={1} style={styles.needBadgeText}>{lowStockCount} cần mua</Text>
                </View>
              </View>
              <View style={styles.pantryProgress}>
                <View style={[styles.pantryProgressFill, { width: `${pantryItems.length ? Math.max(12, (pantryItems.length - lowStockCount) / pantryItems.length * 100) : 0}%` }]} />
              </View>
            </View>

            <View style={styles.sectionHeader}>
              <Text accessibilityRole="header" style={styles.section}>Nguyên liệu trong nhà</Text>
              <Text style={styles.sectionCount}>{pantryItems.length}/{pantryTotal}</Text>
            </View>

            {pantryLoading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator color={colors.primary} />
                <Text style={styles.stateText}>Đang tải kho nhà…</Text>
              </View>
            ) : !pantryItems.length ? (
              <View style={styles.empty}>
                <Text style={styles.small}>Kho nhà chưa có nguyên liệu đã lưu.</Text>
              </View>
            ) : (
              <View style={styles.pantryList}>
                {pantryItems.map(pantryItem => (
                  <PantryRow
                    key={pantryItem.id}
                    item={pantryItem}
                    disabled={pendingItemId === pantryItem.id}
                    onChangeAmount={changePantryAmount}
                    onAddToShopping={addPantryItemToShopping}
                    onConfirmDelete={confirmDeletePantryItem}
                  />
                ))}
              </View>
            )}

            {pantryOffset < pantryTotal ? (
              <Pressable accessibilityRole="button" style={styles.fullWidthButton} disabled={pantryPageLoading} onPress={loadMorePantry}>
                {pantryPageLoading
                  ? <ActivityIndicator color="white" />
                  : <Text numberOfLines={1} style={styles.secondaryText}>Tải thêm nguyên liệu ({pantryOffset}/{pantryTotal})</Text>}
              </Pressable>
            ) : null}

            {addingPantryItem ? renderCatalogPanel() : null}

            {pantryError ? <Text accessibilityRole="alert" style={styles.error}>{pantryError}</Text> : null}
            {pantryRetry ? (
              <Pressable accessibilityRole="button" style={styles.fullWidthButton} onPress={pantryRetry}>
                <Text numberOfLines={1} style={styles.secondaryText}>Thử lưu kho lại</Text>
              </Pressable>
            ) : null}

            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                style={styles.equalSecondaryButton}
                onPress={() => { setAddingPantryItem(value => !value); setPantryError(''); }}
              >
                <Text numberOfLines={1} style={styles.actionText}>{addingPantryItem ? 'Đóng danh sách' : 'Thêm nguyên liệu'}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                style={styles.equalSecondaryButton}
                onPress={() => setLoadVersion(value => value + 1)}
              >
                <Text numberOfLines={1} style={styles.actionText}>Đồng bộ</Text>
              </Pressable>
            </View>

            <Text style={styles.disclaimer}>Giá trị dinh dưỡng trong thực đơn chỉ là ước tính, không phải tư vấn y tế.</Text>
          </>
        ) : null}

        {loading ? (
          <View style={styles.state}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.stateText}>Đang tải danh sách đi chợ…</Text>
          </View>
        ) : loadError ? (
          <View style={styles.state}>
            <Text style={styles.error}>{loadError}</Text>
            <Pressable style={styles.fullWidthButton} onPress={() => setLoadVersion(value => value + 1)}>
              <Text numberOfLines={1} style={styles.secondaryText}>Thử tải lại</Text>
            </Pressable>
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
                  <Text numberOfLines={1} style={styles.countText}>{remainingCount} còn lại</Text>
                </View>
              </View>
              <View
                accessibilityRole="progressbar"
                accessibilityLabel="Tiến độ đi chợ"
                accessibilityValue={{ min: 0, max: 100, now: Math.round(purchaseProgress) }}
                style={styles.progressTrack}
              >
                <View style={[styles.progressFill, { width: `${purchaseProgress}%` }]} />
              </View>
              {isShopMode ? (
                <View style={styles.filterRow}>
                  {[
                    ['all', `Tất cả (${itemCount})`],
                    ['pending', `Cần mua (${remainingCount})`],
                    ['purchased', `Đã mua (${purchasedCount})`],
                  ].map(([key, label]) => {
                    const active = shopFilter === key;
                    return (
                      <Pressable
                        key={key}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        style={[styles.filterPill, active && styles.filterPillActive]}
                        onPress={() => setShopFilter(key)}
                      >
                        <Text numberOfLines={1} style={[styles.filterPillText, active && styles.filterPillTextActive]}>{label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>

            {isShopMode && addingPantryItem ? renderCatalogPanel() : null}

            {savedPlanId ? (
              <Pressable style={styles.primary} disabled={creating || Boolean(pendingItemId)} onPress={createFromPlan}>
                {creating
                  ? <ActivityIndicator color="white" />
                  : <Text numberOfLines={1} style={styles.primaryText}>Tạo danh sách từ thực đơn đã lưu</Text>}
              </Pressable>
            ) : null}

            <View style={styles.sectionHeader}>
              <Text accessibilityRole="header" style={styles.section}>Danh sách hiện tại</Text>
              {list?.items?.length ? <Text style={styles.sectionCount}>{itemCount} món</Text> : null}
            </View>

            {!list ? (
              <View style={styles.empty}>
                <Text style={styles.heading}>Chưa có danh sách đi chợ đã lưu.</Text>
                <Text style={styles.small}>
                  {savedPlanId
                    ? 'Tạo danh sách từ thực đơn đã lưu trong tài khoản hoặc lập danh sách thủ công.'
                    : 'Tạo danh sách mới để chọn món ăn cần mua từ danh sách dữ liệu.'}
                </Text>
                <Pressable style={styles.primary} disabled={creating || Boolean(pendingItemId)} onPress={createManualList}>
                  {creating
                    ? <ActivityIndicator color="white" />
                    : <Text numberOfLines={1} style={styles.primaryText}>Tạo danh sách đi chợ</Text>}
                </Pressable>
              </View>
            ) : visibleShoppingItems.length === 0 ? (
              <View style={styles.empty}>
                <Text style={styles.heading}>
                  {list.items.length === 0
                    ? 'Danh sách hiện tại chưa có nguyên liệu.'
                    : 'Không có món nào trong mục lọc này.'}
                </Text>
              </View>
            ) : (
              <View style={styles.card}>
                {visibleShoppingItems.map(item => (
                  <ShoppingRow
                    key={item.id}
                    item={item}
                    draft={drafts[item.id] || { amount: String(item.amount), unit: item.unit }}
                    isExpanded={expandedItemId === item.id}
                    isPending={pendingItemId === item.id}
                    creating={creating}
                    onTogglePurchased={togglePurchased}
                    onToggleExpand={toggleExpandItem}
                    onUpdateDraft={updateDraft}
                    onSaveDraft={saveDraft}
                    onConfirmDelete={confirmDeleteShoppingItem}
                  />
                ))}
              </View>
            )}

            {list && !isShopMode ? (
              <View style={styles.bottomBar}>
                <Pressable
                  accessibilityRole="button"
                  style={styles.bottomSecondary}
                  onPress={() => { setAddingPantryItem(true); setPantryError(''); }}
                >
                  <Text numberOfLines={1} style={styles.bottomSecondaryText}>Chọn thêm món</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  style={styles.bottomPrimary}
                  onPress={() => setViewMode('shop')}
                >
                  <Text numberOfLines={1} style={styles.bottomPrimaryText}>Mở chế độ Đi Chợ</Text>
                </Pressable>
              </View>
            ) : null}

            {isShopMode ? (
              <View style={styles.bottomBar}>
                <Pressable
                  accessibilityRole="button"
                  style={styles.bottomSecondary}
                  onPress={() => { setAddingPantryItem(value => !value); setPantryError(''); }}
                >
                  <Text numberOfLines={1} style={styles.bottomSecondaryText}>{addingPantryItem ? 'Đóng chọn món' : 'Thêm món'}</Text>
                </Pressable>
                {purchasedCount > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    style={styles.bottomPrimary}
                    disabled={syncingToPantry || creating}
                    onPress={syncPurchasedToPantry}
                  >
                    {syncingToPantry
                      ? <ActivityIndicator color="white" />
                      : <Text numberOfLines={1} style={styles.bottomPrimaryText}>Đưa {purchasedCount} món vào kho</Text>}
                  </Pressable>
                ) : remainingCount > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    style={styles.bottomPrimary}
                    disabled={creating}
                    onPress={markAllRemainingPurchased}
                  >
                    {creating
                      ? <ActivityIndicator color="white" />
                      : <Text numberOfLines={1} style={styles.bottomPrimaryText}>Mua xong {remainingCount} món</Text>}
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </>
        )}

        {mutationError ? <Text accessibilityRole="alert" style={styles.error}>{mutationError}</Text> : null}
        {mutationError && retryAction ? (
          <Pressable style={styles.fullWidthButton} disabled={creating || Boolean(pendingItemId)} onPress={() => retryAction()}>
            <Text numberOfLines={1} style={styles.secondaryText}>Thử thao tác lại</Text>
          </Pressable>
        ) : null}
        {successMessage ? <Text accessibilityLiveRegion="polite" style={styles.success}>{successMessage}</Text> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 15, paddingTop: 8, paddingBottom: 124 },
  header: { height: 50, flexDirection: 'row', alignItems: 'center', gap: 8 },
  backButton: { width: 38, height: 44, justifyContent: 'center', alignItems: 'flex-start' },
  backGlyph: { color: colors.primary, fontSize: 30, lineHeight: 32 },
  headerCopy: { flex: 1 },
  title: { color: colors.text, fontWeight: '800', fontSize: 22 },
  shopTitle: { color: colors.primary, textAlign: 'center' },
  headerPill: { height: 36, minWidth: 88, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.softBlue, justifyContent: 'center', alignItems: 'center' },
  headerPillText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  headerPillDanger: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  headerSpacer: { width: 88, height: 36 },
  disclaimer: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 7 },
  pantrySummary: { backgroundColor: colors.surface, padding: 14, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, marginTop: 10 },
  pantrySummaryTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  summaryTitleBox: { flex: 1 },
  pantrySummaryTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  pantrySummaryCopy: { color: colors.muted, fontSize: 12, marginTop: 4 },
  needBadge: { height: 30, backgroundColor: colors.softBlue, paddingHorizontal: 12, borderRadius: radius.pill, justifyContent: 'center', alignItems: 'center' },
  needBadgeText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  pantryProgress: { height: 7, borderRadius: 5, overflow: 'hidden', backgroundColor: '#E5EBF6', marginTop: 12 },
  pantryProgressFill: { height: '100%', borderRadius: 5, backgroundColor: colors.primary },
  pantryList: { gap: 8 },
  pantryRow: { minHeight: 80, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  pantryState: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E7EEFF' },
  pantryStateLow: { backgroundColor: '#FFF3E0' },
  pantryStateText: { color: colors.primary, fontSize: 16, fontWeight: '900' },
  pantryStateTextLow: { color: colors.warning },
  pantryCopy: { flex: 1, minWidth: 0 },
  pantryName: { color: colors.text, fontSize: 14, fontWeight: '800' },
  pantryHint: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 3 },
  pantryMeta: { color: colors.muted, fontSize: 11, marginTop: 2 },
  pantryActionsCol: { width: 132, gap: 6 },
  amountControls: { width: '100%', height: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 3, borderWidth: 1, borderColor: colors.softBlue, borderRadius: 10, backgroundColor: '#F8FAFF' },
  amountButton: { width: 32, height: 30, borderRadius: 8, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center' },
  amountButtonText: { color: colors.primaryDark, fontSize: 16, fontWeight: '900' },
  amountValue: { flex: 1, color: colors.text, fontSize: 12, fontWeight: '800', textAlign: 'center', paddingHorizontal: 2 },
  pantrySubActions: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 6 },
  inlinePillButton: { flex: 1, height: 32, borderRadius: 10, backgroundColor: colors.softBlue, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8 },
  inlinePillText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  inlineDeleteButton: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#FDF1F0', justifyContent: 'center', alignItems: 'center' },
  deleteIconText: { color: colors.danger, fontSize: 18, fontWeight: '800', lineHeight: 20 },
  addPanel: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 12, marginTop: 10 },
  catalogHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  catalogTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  catalogBadge: { color: colors.primaryDark, fontSize: 12, fontWeight: '800', backgroundColor: colors.softBlue, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  addPantryRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  pantryInput: { flex: 1, height: 46, borderRadius: 12, paddingHorizontal: 12, backgroundColor: '#F4F7FF', borderWidth: 1, borderColor: colors.border, color: colors.text, fontSize: 14 },
  unitTagBox: { width: 72, height: 46, borderRadius: 12, backgroundColor: colors.softBlue, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  unitTagText: { color: colors.primaryDark, fontSize: 14, fontWeight: '800' },
  addPantryButton: { height: 46, width: 92, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.primary },
  addPantryButtonText: { color: 'white', fontSize: 13, fontWeight: '800' },
  categoryChipScroll: { gap: 8, paddingTop: 10, paddingBottom: 2 },
  categoryChip: { height: 36, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: colors.softBlue, justifyContent: 'center', alignItems: 'center' },
  categoryChipActive: { backgroundColor: colors.primary },
  categoryChipText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  categoryChipTextActive: { color: 'white' },
  selectedCard: { marginTop: 10, padding: 12, borderRadius: 12, backgroundColor: '#F6F9FF', borderWidth: 1, borderColor: '#CFE0FF' },
  selectedHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  selectedCopy: { flex: 1, minWidth: 0 },
  selectedLabel: { color: colors.primaryDark, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  selectedName: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 2 },
  selectedCategoryPill: { height: 28, paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: colors.softBlue, justifyContent: 'center', alignItems: 'center' },
  selectedCategoryText: { color: colors.primaryDark, fontSize: 11, fontWeight: '800' },
  unitChipRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  unitChip: { flex: 1, height: 38, borderRadius: 10, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  unitChipActive: { backgroundColor: colors.primary },
  unitChipText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  unitChipTextActive: { color: 'white' },
  measurementHint: { color: colors.primaryDark, fontSize: 12, fontWeight: '700', marginTop: 6 },
  addActionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  equalSecondaryButton: { flex: 1, height: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, backgroundColor: colors.softBlue, borderRadius: 12 },
  equalPrimaryButton: { flex: 1, height: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, backgroundColor: colors.primary, borderRadius: 12 },
  primaryInlineText: { color: 'white', fontWeight: '800', fontSize: 13, textAlign: 'center' },
  catalogList: { marginTop: 10, gap: 8 },
  searchResult: { minHeight: 62, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: 11, borderRadius: 12, backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.border },
  searchResultActive: { borderColor: colors.primary, backgroundColor: '#EFF4FF' },
  catalogItemCopy: { flex: 1, minWidth: 0 },
  selectPill: { height: 32, minWidth: 68, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: colors.softBlue, justifyContent: 'center', alignItems: 'center' },
  selectPillActive: { backgroundColor: colors.primary },
  selectPillText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  selectPillTextActive: { color: 'white' },
  loadMoreCatalogButton: { height: 44, borderRadius: 12, backgroundColor: colors.softBlue, justifyContent: 'center', alignItems: 'center', marginTop: 2 },
  loadingRow: { padding: 16, alignItems: 'center' },
  summary: { backgroundColor: colors.surface, padding: 15, borderRadius: radius.md, marginTop: 14, borderWidth: 1, borderColor: colors.border },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  heading: { color: colors.text, fontSize: 16, fontWeight: '800' },
  small: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 4 },
  countBadge: { height: 30, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: colors.softBlue, justifyContent: 'center', alignItems: 'center' },
  countText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  progressTrack: { height: 7, borderRadius: 8, backgroundColor: '#E5EBF6', overflow: 'hidden', marginTop: 12 },
  progressFill: { height: '100%', borderRadius: 8, backgroundColor: colors.primary },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  filterPill: { flex: 1, height: 38, borderRadius: radius.pill, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  filterPillActive: { backgroundColor: colors.primary },
  filterPillText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  filterPillTextActive: { color: 'white' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, marginBottom: 8 },
  section: { fontWeight: '800', color: colors.text, fontSize: 16 },
  sectionCount: { color: colors.muted, fontSize: 13, fontWeight: '700' },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: 8, borderWidth: 1, borderColor: colors.border, gap: 6 },
  shoppingRow: { borderRadius: 12, padding: 10, backgroundColor: colors.surface },
  shoppingRowPurchased: { backgroundColor: '#F3F6FD' },
  shoppingTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  check: { width: 30, height: 30, borderRadius: 8, borderWidth: 1.5, borderColor: '#B9C3D3', backgroundColor: colors.surface, justifyContent: 'center', alignItems: 'center' },
  checked: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkText: { color: 'white', fontWeight: '900', fontSize: 15 },
  shoppingMainCopy: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontWeight: '800', fontSize: 14 },
  strike: { textDecorationLine: 'line-through', color: colors.muted },
  savedAmount: { color: colors.muted, fontSize: 12, fontWeight: '700', marginTop: 2 },
  rowIconButton: { width: 56, height: 34, borderRadius: 10, backgroundColor: colors.softBlue, justifyContent: 'center', alignItems: 'center' },
  rowEditText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  rowDeleteIconButton: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#FDF1F0', justifyContent: 'center', alignItems: 'center' },
  editDrawer: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  inputAmount: { flex: 1, height: 46, backgroundColor: '#F4F7FF', borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, color: colors.text, fontSize: 14 },
  drawerActions: { marginTop: 10 },
  drawerSaveButton: { height: 44, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  drawerSaveText: { color: 'white', fontWeight: '800', fontSize: 13 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  actionText: { color: colors.primaryDark, fontWeight: '800', fontSize: 13, textAlign: 'center' },
  state: { padding: 22, alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, marginTop: 14 },
  stateText: { color: colors.muted, marginTop: 8, fontSize: 13 },
  empty: { alignItems: 'center', padding: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md },
  primary: { height: 48, borderRadius: radius.pill, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center', marginTop: 12, paddingHorizontal: 18, alignSelf: 'stretch' },
  primaryText: { color: 'white', fontWeight: '800', fontSize: 14 },
  fullWidthButton: { height: 46, backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', marginTop: 10, alignSelf: 'stretch' },
  secondaryText: { color: 'white', fontWeight: '800', fontSize: 13 },
  bottomBar: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16 },
  bottomSecondary: { flex: 1, height: 48, borderRadius: radius.pill, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  bottomSecondaryText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  bottomPrimary: { flex: 1.4, height: 48, borderRadius: radius.pill, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  bottomPrimaryText: { color: 'white', fontSize: 13, fontWeight: '800' },
  error: { color: colors.danger, marginTop: 8, fontSize: 13, lineHeight: 18 },
  success: { color: colors.success, marginTop: 10, fontSize: 13, fontWeight: '700' },
});
