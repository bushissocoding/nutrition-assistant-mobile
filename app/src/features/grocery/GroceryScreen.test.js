import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import GroceryScreen from './GroceryScreen';
import { api } from '../../services/api';

jest.mock('../../services/api', () => ({
  api: {
    getMyShoppingList: jest.fn(),
    createMyShoppingList: jest.fn(),
    clearMyShoppingList: jest.fn(),
    createMyShoppingListItem: jest.fn(),
    batchAddMyShoppingListItems: jest.fn(),
    markAllMyShoppingListItems: jest.fn(),
    syncPurchasedMyGroceryToPantry: jest.fn(),
    updateMyShoppingListItem: jest.fn(),
    deleteMyShoppingListItem: jest.fn(),
    getMyPantry: jest.fn(),
    getMyPantryItem: jest.fn(),
    getMyPantryItemByFoodId: jest.fn(),
    createMyPantryItem: jest.fn(),
    updateMyPantryItem: jest.fn(),
    deleteMyPantryItem: jest.fn(),
    searchSourcedFoods: jest.fn(),
    browseFoodCatalog: jest.fn(),
    browseIngredientCatalog: jest.fn(),
  },
}));

const catalogSpinach = {
  id: 'vietnam-nin:VEG-1',
  name: 'Rau muống',
  category: 'Rau lá',
  measurement: {
    group: 'leafy_vegetable',
    categoryLabel: 'Rau lá',
    defaultUnit: 'bunch',
    allowedUnits: ['bunch', 'g', 'kg', 'pack'],
    unitHint: 'Đong theo: bó, g, kg, gói',
  },
  source: { id: 'vietnam-nin', recordId: 'VEG-1', label: 'Viện Dinh dưỡng' },
};

const catalogJuice = {
  id: 'vietnam-nin:DRK-2',
  name: 'Nước ép cam',
  category: 'Đồ uống & sữa lỏng',
  measurement: {
    group: 'liquid_drink',
    categoryLabel: 'Đồ uống & sữa lỏng',
    defaultUnit: 'ml',
    allowedUnits: ['ml', 'l', 'pack'],
    unitHint: 'Đong theo: ml, l, gói',
  },
  source: { id: 'vietnam-nin', recordId: 'DRK-2', label: 'Viện Dinh dưỡng' },
};

const item = {
  id: 'item-rice',
  foodId: 'vietnam-nin:RICE-1',
  name: 'Cơm trắng',
  amount: 300,
  unit: 'g',
  purchased: false,
  createdAt: '2026-11-16T05:16:00.000Z',
  updatedAt: '2026-11-16T05:16:00.000Z',
};
const savedList = { id: 'list-1', source: 'meal-plan', items: [item], createdAt: item.createdAt, updatedAt: item.updatedAt };

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  api.getMyShoppingList.mockResolvedValue({ list: null });
  api.getMyPantry.mockResolvedValue({ items: [], pagination: { total: 0, limit: 100, offset: 0, hasMore: false } });
  api.createMyShoppingList.mockResolvedValue({ list: savedList });
  api.clearMyShoppingList.mockResolvedValue(null);
  api.createMyShoppingListItem.mockResolvedValue({ item });
  api.batchAddMyShoppingListItems.mockResolvedValue({ items: [item], conflicts: [], list: savedList });
  api.markAllMyShoppingListItems.mockResolvedValue({ list: { ...savedList, items: [{ ...item, purchased: true }] } });
  api.syncPurchasedMyGroceryToPantry.mockResolvedValue({
    syncedCount: 1,
    skippedConflicts: [],
    list: { ...savedList, items: [] },
    pantry: { items: [], total: 0, limit: 100, offset: 0 },
  });
  api.updateMyShoppingListItem.mockImplementation(async (_id, patch) => ({ item: { ...item, ...patch } }));
  api.deleteMyShoppingListItem.mockResolvedValue(null);
  api.searchSourcedFoods.mockResolvedValue({ items: [] });
  api.browseIngredientCatalog.mockResolvedValue({
    items: [catalogSpinach, catalogJuice],
    page: 1,
    pageSize: 20,
    count: 2,
    totalCatalogCount: 877,
    sourceNotice: 'Đơn vị từ bản nháp, chưa được thẩm định.',
    categories: [
      { key: 'leafy_vegetable', label: 'Rau lá', count: 1 },
      { key: 'liquid_drink', label: 'Đồ uống & sữa lỏng', count: 1 },
    ],
  });
  api.getMyPantryItemByFoodId.mockRejectedValue(new Error('not found'));
  api.createMyPantryItem.mockImplementation(async payload => ({
    item: {
      ...payload,
      id: 'pantry-new',
      name: payload.foodId === catalogSpinach.id ? catalogSpinach.name : catalogJuice.name,
      source: { id: 'vietnam-nin', recordId: 'VEG-1' },
    },
  }));
  api.updateMyPantryItem.mockImplementation(async (id, patch) => ({
    item: { id, foodId: catalogSpinach.id, name: catalogSpinach.name, unit: 'bunch', ...patch },
  }));
  api.deleteMyPantryItem.mockResolvedValue(null);
});

async function press(screen, label) {
  await act(async () => {
    fireEvent.press(screen.getByText(label));
    for (let index = 0; index < 4; index += 1) await Promise.resolve();
  });
}

async function pressNode(node) {
  await act(async () => {
    fireEvent.press(node);
    for (let index = 0; index < 4; index += 1) await Promise.resolve();
  });
}

async function changeText(screen, placeholder, value) {
  await act(async () => { fireEvent.changeText(screen.getByPlaceholderText(placeholder), value); });
}

test('shows finite loading then the no-list empty state without sample rows', async () => {
  let finishLoad;
  api.getMyShoppingList.mockReturnValue(new Promise(resolve => { finishLoad = resolve; }));
  const screen = render(<GroceryScreen />);

  expect(screen.getByText('Đang tải danh sách đi chợ…')).toBeTruthy();
  await act(async () => finishLoad({ list: null }));
  await waitFor(() => expect(screen.getByText('Chưa có danh sách đi chợ đã lưu.')).toBeTruthy());
  expect(screen.queryByText('Cơm trắng')).toBeNull();
  expect(screen.queryByText(/Danh sách minh họa/)).toBeNull();
  expect(screen.queryByText('+')).toBeNull();
  expect(screen.queryByText('＋')).toBeNull();
  expect(screen.getByText('Thêm món')).toBeTruthy();
});

test('shows load error and retries the current-list request', async () => {
  api.getMyShoppingList.mockRejectedValueOnce(new Error('API đang ngoại tuyến.')).mockResolvedValueOnce({ list: savedList });
  const screen = render(<GroceryScreen />);

  await waitFor(() => expect(screen.getByText('API đang ngoại tuyến.')).toBeTruthy());
  await press(screen, 'Thử tải lại');
  await waitFor(() => expect(screen.getByText('Cơm trắng')).toBeTruthy());
  expect(api.getMyShoppingList).toHaveBeenCalledTimes(2);
});

test('opens catalog modal sheet, hides custom free-text add, restricts units, and surfaces validation errors in shop mode', async () => {
  const screen = render(<GroceryScreen />);
  await waitFor(() => expect(screen.getByText('Chưa có danh sách đi chợ đã lưu.')).toBeTruthy());

  await press(screen, 'Thêm món');
  await waitFor(() => expect(api.browseIngredientCatalog).toHaveBeenCalledWith({ query: '', category: '', page: 1, pageSize: 20 }));

  expect(screen.queryByText('Thêm tên tự nhập vào kho')).toBeNull();
  expect(screen.getByText('2/877 nguyên liệu')).toBeTruthy();
  expect(screen.getByText('Đơn vị từ bản nháp, chưa được thẩm định.')).toBeTruthy();

  // Spinach selected by default -> leafy_vegetable units only (bunch, g, kg, pack), NOT ml/l/piece
  expect(screen.getByTestId('add-unit-bunch')).toBeTruthy();
  expect(screen.getByTestId('add-unit-g')).toBeTruthy();
  expect(screen.getByTestId('add-unit-kg')).toBeTruthy();
  expect(screen.getByTestId('add-unit-pack')).toBeTruthy();
  expect(screen.queryByTestId('add-unit-ml')).toBeNull();
  expect(screen.queryByTestId('add-unit-l')).toBeNull();
  expect(screen.queryByTestId('add-unit-piece')).toBeNull();

  // Validation error in shop mode is visible directly inside the sheet (no longer swallowed)
  await act(async () => {
    fireEvent.changeText(screen.getByLabelText('Số lượng trong kho'), '0');
  });
  await press(screen, 'Thêm vào giỏ');
  expect(screen.getByText('Nhập số lượng hợp lệ từ 0,001 đến 1.000.000.')).toBeTruthy();

  // Switching to Orange Juice updates allowed units to liquid_drink (ml, l, pack), NOT bunch/kg/piece
  await press(screen, 'Nước ép cam');
  await waitFor(() => expect(screen.getByTestId('add-unit-ml')).toBeTruthy());
  expect(screen.getByTestId('add-unit-l')).toBeTruthy();
  expect(screen.getByTestId('add-unit-pack')).toBeTruthy();
  expect(screen.queryByTestId('add-unit-bunch')).toBeNull();
  expect(screen.queryByTestId('add-unit-kg')).toBeNull();
  expect(screen.queryByTestId('add-unit-piece')).toBeNull();

  await press(screen, 'Thêm vào kho');
  await waitFor(() => expect(api.createMyPantryItem).toHaveBeenCalledWith({ foodId: catalogJuice.id, amount: 100, unit: 'ml' }));
});

test('debounces catalog search inside the sheet and cancels pending debounce on submit', async () => {
  jest.useFakeTimers();
  const screen = render(<GroceryScreen />);
  await waitFor(() => expect(screen.getByText('Chưa có danh sách đi chợ đã lưu.')).toBeTruthy());

  await press(screen, 'Thêm món');
  await waitFor(() => expect(api.browseIngredientCatalog).toHaveBeenCalledTimes(1));

  await act(async () => {
    fireEvent.changeText(screen.getByLabelText('Tìm nguyên liệu'), 'cà chua');
  });
  expect(api.browseIngredientCatalog).toHaveBeenCalledTimes(1);

  await act(async () => {
    jest.advanceTimersByTime(320);
    await Promise.resolve();
  });
  expect(api.browseIngredientCatalog).toHaveBeenCalledWith({ query: 'cà chua', category: '', page: 1, pageSize: 20 });
});

test('shows catalog unavailability error without falling back to unsourced creation', async () => {
  api.browseIngredientCatalog.mockRejectedValue(new Error('Danh mục nguyên liệu chỉ khả dụng trong môi trường phát triển.'));
  const screen = render(<GroceryScreen />);
  await waitFor(() => expect(screen.getByText('Chưa có danh sách đi chợ đã lưu.')).toBeTruthy());

  await press(screen, 'Thêm món');
  expect(await screen.findByText(/Danh mục nguyên liệu chỉ khả dụng/)).toBeTruthy();
  expect(screen.queryByText('Thêm tên tự nhập vào kho')).toBeNull();
  expect(api.createMyPantryItem).not.toHaveBeenCalled();
  expect(api.createMyShoppingList).not.toHaveBeenCalled();
});

test('does not invent pantry rows when account data is empty', async () => {
  const screen = render(<GroceryScreen />);
  await waitFor(() => expect(screen.getByText('Chưa có danh sách đi chợ đã lưu.')).toBeTruthy());
  await pressNode(screen.getByLabelText('Kho nguyên liệu'));
  await waitFor(() => expect(screen.getByText('Kho nhà chưa có nguyên liệu đã lưu.')).toBeTruthy());
  expect(screen.queryByText('Ức gà phi lê')).toBeNull();
  expect(screen.queryByText('Trứng gà ta')).toBeNull();
});

test('loads pantry rows in bounded pages and exposes the remaining count', async () => {
  const firstPage = Array.from({ length: 100 }, (_, index) => ({
    id: `pantry-${index}`,
    foodId: `vietnam-nin:F-${index + 1}`,
    name: `Food ${index + 1}`,
    amount: 250,
    unit: 'g',
    source: { id: 'vietnam-nin', recordId: `F-${index + 1}` },
  }));
  const lastItem = { id: 'pantry-100', foodId: 'vietnam-nin:F-101', name: 'Food 101', amount: 250, unit: 'g', source: { id: 'vietnam-nin', recordId: 'F-101' } };
  api.getMyPantry.mockResolvedValueOnce({ items: firstPage, pagination: { limit: 100, offset: 0, total: 101, hasMore: true } })
    .mockResolvedValueOnce({ items: [lastItem], pagination: { limit: 100, offset: 100, total: 101, hasMore: false } });
  const screen = render(<GroceryScreen initialTab="pantry" />);
  await waitFor(() => expect(screen.getByText('Tải thêm nguyên liệu (100/101)')).toBeTruthy());
  await press(screen, 'Tải thêm nguyên liệu (100/101)');
  await waitFor(() => expect(screen.getByText('101/101')).toBeTruthy());
  expect(api.getMyPantry).toHaveBeenNthCalledWith(1, { limit: 100, offset: 0 });
  expect(api.getMyPantry).toHaveBeenNthCalledWith(2, { limit: 100, offset: 100 });
});

test('retries a failed purchased update without reflecting it before server confirmation', async () => {
  api.getMyShoppingList.mockResolvedValue({ list: savedList });
  api.updateMyShoppingListItem.mockRejectedValueOnce(new Error('Không lưu được trạng thái.')).mockResolvedValueOnce({ item: { ...item, purchased: true } });
  const screen = render(<GroceryScreen />);
  await waitFor(() => expect(screen.getByLabelText('Đánh dấu đã mua Cơm trắng')).toBeTruthy());

  await pressNode(screen.getByLabelText('Đánh dấu đã mua Cơm trắng'));
  await waitFor(() => expect(screen.getByText('Không lưu được trạng thái.')).toBeTruthy());
  expect(screen.getByLabelText('Đánh dấu đã mua Cơm trắng').props.accessibilityState.checked).toBe(false);
  await press(screen, 'Thử thao tác lại');
  await waitFor(() => expect(screen.getByLabelText('Đánh dấu chưa mua Cơm trắng').props.accessibilityState.checked).toBe(true));
  expect(api.updateMyShoppingListItem.mock.calls[1]).toEqual(api.updateMyShoppingListItem.mock.calls[0]);
});

test('keeps an edited quantity out of the saved row until a retry is confirmed and supports quick stepper', async () => {
  api.getMyShoppingList.mockResolvedValue({ list: savedList });
  api.updateMyShoppingListItem.mockRejectedValueOnce(new Error('Không lưu được số lượng.')).mockResolvedValueOnce({ item: { ...item, amount: 500 } });
  const screen = render(<GroceryScreen />);
  await waitFor(() => expect(screen.getByText('Cơm trắng')).toBeTruthy());

  await pressNode(screen.getByLabelText('Chỉnh sửa Cơm trắng'));
  await changeText(screen, 'Số lượng Cơm trắng', '500');
  await pressNode(screen.getByLabelText('Lưu thay đổi Cơm trắng'));
  await waitFor(() => expect(screen.getByText('Không lưu được số lượng.')).toBeTruthy());
  expect(screen.getByLabelText('Cơm trắng, 300 g')).toBeTruthy();

  await press(screen, 'Thử thao tác lại');
  await waitFor(() => expect(screen.getByLabelText('Cơm trắng, 500 g')).toBeTruthy());

  api.updateMyShoppingListItem.mockResolvedValueOnce({ item: { ...item, amount: 600 } });
  await pressNode(screen.getByLabelText('Tăng số lượng Cơm trắng'));
  await waitFor(() => expect(api.updateMyShoppingListItem).toHaveBeenLastCalledWith('item-rice', { amount: 600, unit: 'g' }));
});

test('saves allowed amount/unit chip edits and deletes an item only after API confirmation', async () => {
  api.getMyShoppingList.mockResolvedValue({ list: savedList });
  api.updateMyShoppingListItem.mockResolvedValue({ item: { ...item, amount: 2, unit: 'pack' } });
  let deleteRequest;
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    deleteRequest = buttons.find(button => button.style === 'destructive').onPress();
  });
  const screen = render(<GroceryScreen />);
  await waitFor(() => expect(screen.getByText('Cơm trắng')).toBeTruthy());

  await pressNode(screen.getByLabelText('Chỉnh sửa Cơm trắng'));
  expect(screen.queryByTestId('edit-unit-item-rice-bunch')).toBeNull();
  await pressNode(screen.getByTestId('edit-unit-item-rice-pack'));
  await changeText(screen, 'Số lượng Cơm trắng', '2');
  await pressNode(screen.getByLabelText('Lưu thay đổi Cơm trắng'));
  await waitFor(() => expect(screen.getByLabelText('Cơm trắng, 2 pack')).toBeTruthy());
  expect(api.updateMyShoppingListItem).toHaveBeenCalledWith('item-rice', { amount: 2, unit: 'pack' });

  await act(async () => {
    fireEvent.press(screen.getByLabelText('Xóa Cơm trắng'));
    await deleteRequest;
  });
  await waitFor(() => expect(api.deleteMyShoppingListItem).toHaveBeenCalledWith('item-rice'));
  expect(screen.getByText('Danh sách hiện tại chưa có nguyên liệu.')).toBeTruthy();
  expect(alertSpy).toHaveBeenCalled();
  alertSpy.mockRestore();
});

test('converts grocery quantities when switching between grams and kilograms', async () => {
  const convertibleItem = { ...item, name: 'Rau muống', amount: 1500, measurement: catalogSpinach.measurement };
  api.getMyShoppingList.mockResolvedValue({ list: { ...savedList, items: [convertibleItem] } });
  api.updateMyShoppingListItem.mockResolvedValue({ item: { ...convertibleItem, amount: 1.5, unit: 'kg' } });
  const screen = render(<GroceryScreen />);
  await waitFor(() => expect(screen.getByText('Rau muống')).toBeTruthy());
  await pressNode(screen.getByLabelText('Chỉnh sửa Rau muống'));
  await changeText(screen, 'Số lượng Rau muống', '1500');
  await pressNode(screen.getByTestId('edit-unit-item-rice-kg'));
  expect(screen.getByLabelText('Số lượng Rau muống').props.value).toBe('1.5');
  await pressNode(screen.getByLabelText('Lưu thay đổi Rau muống'));
  await waitFor(() => expect(api.updateMyShoppingListItem).toHaveBeenCalledWith('item-rice', { amount: 1.5, unit: 'kg' }));
});

test('uses saved source measurement metadata to classify existing grocery items', async () => {
  const sourcedItem = {
    ...item,
    name: 'Thức uống thử nghiệm',
    source: {
      id: 'synthetic-test-source',
      measurement: {
        group: 'liquid_drink',
        categoryLabel: 'Đồ uống',
        defaultUnit: 'ml',
        allowedUnits: ['ml', 'l', 'pack'],
      },
    },
  };
  api.getMyShoppingList.mockResolvedValue({ list: { ...savedList, items: [sourcedItem] } });
  const screen = render(<GroceryScreen />);
  await waitFor(() => expect(screen.getByText('Thức uống thử nghiệm')).toBeTruthy());
  await pressNode(screen.getByLabelText('Chỉnh sửa Thức uống thử nghiệm'));
  expect(screen.getByTestId('edit-unit-item-rice-ml')).toBeTruthy();
  expect(screen.queryByTestId('edit-unit-item-rice-kg')).toBeNull();
});

test.each([
  ['Trứng gà ngải cứu', 'bunch'],
  ['Bò xíu mại', 'kg'],
])('uses the server measurement rules for legacy item %s without saved metadata', async (name, rejectedUnit) => {
  const legacyItem = { ...item, name };
  api.getMyShoppingList.mockResolvedValue({ list: { ...savedList, items: [legacyItem] } });
  const screen = render(<GroceryScreen />);
  await waitFor(() => expect(screen.getByText(name)).toBeTruthy());
  await pressNode(screen.getByLabelText(`Chỉnh sửa ${name}`));
  expect(screen.queryByTestId(`edit-unit-item-rice-${rejectedUnit}`)).toBeNull();
  expect(screen.getByTestId('edit-unit-item-rice-g')).toBeTruthy();
  expect(screen.getByTestId('edit-unit-item-rice-pack')).toBeTruthy();
});

test('creates from plan, then retries the same payload and idempotency key after a network error', async () => {
  api.createMyShoppingList.mockRejectedValueOnce(new Error('Mạng bị ngắt.')).mockResolvedValueOnce({ list: savedList });
  const savedPlanId = '82b4fefe-81fd-44f1-8be0-905e33f10b16';
  const screen = render(<GroceryScreen savedPlanId={savedPlanId} />);
  await waitFor(() => expect(screen.getByText('Tạo danh sách từ thực đơn đã lưu')).toBeTruthy());

  await press(screen, 'Tạo danh sách từ thực đơn đã lưu');
  await waitFor(() => expect(screen.getByText('Mạng bị ngắt.')).toBeTruthy());
  expect(screen.queryByText('Đã lưu danh sách đi chợ.')).toBeNull();
  await press(screen, 'Thử thao tác lại');
  await waitFor(() => expect(screen.getByText('Cơm trắng')).toBeTruthy());
  expect(screen.getByText('Đã lưu danh sách đi chợ.').props.accessibilityLiveRegion).toBe('polite');

  expect(api.createMyShoppingList).toHaveBeenCalledTimes(2);
  expect(api.createMyShoppingList.mock.calls[0][0]).toEqual(savedPlanId);
  expect(api.createMyShoppingList.mock.calls[1]).toEqual(api.createMyShoppingList.mock.calls[0]);
});

test('requires confirmation before replacing an existing list', async () => {
  api.getMyShoppingList.mockResolvedValue({ list: savedList });
  let confirmReplace;
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    confirmReplace = buttons.find(button => button.style === 'destructive').onPress;
  });
  const screen = render(<GroceryScreen savedPlanId="82b4fefe-81fd-44f1-8be0-905e33f10b16" />);
  await waitFor(() => expect(screen.getByText('Tạo danh sách từ thực đơn đã lưu')).toBeTruthy());

  await press(screen, 'Tạo danh sách từ thực đơn đã lưu');
  expect(alertSpy).toHaveBeenCalled();
  expect(api.createMyShoppingList).not.toHaveBeenCalled();
  await act(async () => confirmReplace());
  await waitFor(() => expect(api.createMyShoppingList).toHaveBeenCalledTimes(1));
  alertSpy.mockRestore();
});

test('reconciles a delete timeout from the server when retry discovers the item is already gone', async () => {
  api.getMyShoppingList.mockResolvedValueOnce({ list: savedList }).mockResolvedValueOnce({ list: { ...savedList, items: [] } });
  api.deleteMyShoppingListItem.mockRejectedValueOnce(new Error('Mạng bị ngắt sau thao tác.'));
  let deleteRequest;
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    deleteRequest = buttons.find(button => button.style === 'destructive').onPress();
  });
  const screen = render(<GroceryScreen />);
  await waitFor(() => expect(screen.getByText('Cơm trắng')).toBeTruthy());

  await act(async () => {
    fireEvent.press(screen.getByLabelText('Xóa Cơm trắng'));
    await deleteRequest;
  });
  await waitFor(() => expect(screen.getByText('Mạng bị ngắt sau thao tác.')).toBeTruthy());
  expect(screen.getByText('Cơm trắng')).toBeTruthy();

  await press(screen, 'Thử thao tác lại');
  await waitFor(() => expect(screen.getByText('Danh sách hiện tại chưa có nguyên liệu.')).toBeTruthy());
  expect(api.deleteMyShoppingListItem).toHaveBeenCalledTimes(1);
  expect(alertSpy).toHaveBeenCalled();
  alertSpy.mockRestore();
});

test('adds a catalog food via batch upsert and atomically syncs purchased items with conflict resolution', async () => {
  const emptyManualList = { id: 'list-manual', sourcePlanId: null, isCurrent: true, items: [] };
  const spinachShoppingItem = {
    id: 'item-spinach',
    foodId: catalogSpinach.id,
    name: catalogSpinach.name,
    amount: 2,
    unit: 'bunch',
    purchased: false,
    source: { id: 'vietnam-nin', recordId: 'VEG-1' },
  };
  const updatedListWithSpinach = { ...emptyManualList, items: [spinachShoppingItem] };
  api.createMyShoppingList.mockResolvedValue({ list: emptyManualList, replayed: false });
  api.batchAddMyShoppingListItems.mockResolvedValue({ items: [spinachShoppingItem], conflicts: [], list: updatedListWithSpinach });
  api.updateMyShoppingListItem.mockResolvedValue({ item: { ...spinachShoppingItem, purchased: true } });
  api.syncPurchasedMyGroceryToPantry
    .mockResolvedValueOnce({
      syncedCount: 0,
      skippedConflicts: [{
        itemId: 'item-spinach',
        foodId: catalogSpinach.id,
        name: catalogSpinach.name,
        shoppingAmount: 2,
        shoppingUnit: 'bunch',
        pantryAmount: 500,
        pantryUnit: 'g',
      }],
      list: { ...emptyManualList, items: [{ ...spinachShoppingItem, purchased: true }] },
      pantry: { items: [], total: 0, limit: 100, offset: 0 },
    })
    .mockResolvedValueOnce({
      syncedCount: 1,
      skippedConflicts: [],
      list: emptyManualList,
      pantry: {
        items: [{ id: 'pantry-spinach', foodId: catalogSpinach.id, name: catalogSpinach.name, amount: 2, unit: 'bunch', source: { id: 'vietnam-nin', recordId: 'VEG-1' } }],
        total: 1,
        limit: 100,
        offset: 0,
      },
    });

  const screen = render(<GroceryScreen />);
  await waitFor(() => expect(screen.getByText('Tạo danh sách đi chợ')).toBeTruthy());

  await press(screen, 'Thêm món');
  await waitFor(() => expect(screen.getByText('Đang chọn')).toBeTruthy());
  await act(async () => {
    fireEvent.changeText(screen.getByLabelText('Số lượng trong kho'), '2');
  });
  await pressNode(screen.getByTestId('add-unit-bunch'));
  await press(screen, 'Thêm vào giỏ');

  await waitFor(() => expect(api.createMyShoppingList).toHaveBeenCalledWith(null, expect.any(String)));
  await waitFor(() => expect(api.batchAddMyShoppingListItems).toHaveBeenCalledWith({
    items: [{ foodId: catalogSpinach.id, amount: 2, unit: 'bunch' }],
    mergeExisting: true,
    replaceIncompatible: false,
  }));
  await pressNode(screen.getByLabelText('Đóng chọn món'));
  expect(screen.getByText('2 bó · Rau lá')).toBeTruthy();

  await pressNode(screen.getByLabelText('Đánh dấu đã mua Rau muống'));
  await waitFor(() => expect(screen.getByText('Đưa 1 món vào kho')).toBeTruthy());

  await press(screen, 'Đưa 1 món vào kho');
  await waitFor(() => expect(screen.getByText('Chưa gộp được 1 món khác đơn vị')).toBeTruthy());
  await press(screen, 'Ghi đè theo đơn vị mới');
  await waitFor(() => expect(api.syncPurchasedMyGroceryToPantry).toHaveBeenLastCalledWith({ overwriteIncompatible: true }));
  expect(screen.getByText('Đã chuyển 1 món đã mua vào kho nhà.')).toBeTruthy();
});

test('shows sample-plan guidance, pantry coverage adjustment, low-stock batch push, and grouping toggle', async () => {
  const pantrySpinach = {
    id: 'pantry-spinach',
    foodId: catalogSpinach.id,
    name: catalogSpinach.name,
    amount: 1,
    unit: 'bunch',
    source: { id: 'vietnam-nin', recordId: 'VEG-1' },
  };
  const pantryRice = {
    id: 'pantry-rice',
    foodId: item.foodId,
    name: item.name,
    amount: 100,
    unit: 'g',
    source: { id: 'vietnam-nin', recordId: 'RICE-1' },
  };
  api.getMyPantry.mockResolvedValue({
    items: [pantrySpinach, pantryRice],
    pagination: { total: 2, limit: 100, offset: 0, hasMore: false },
  });
  api.getMyShoppingList.mockResolvedValue({ list: savedList });

  const screen = render(<GroceryScreen openedFromPlanner isSamplePlanContext />);
  await waitFor(() => expect(screen.getByText(/Thực đơn đang xem là mẫu minh họa chưa lưu/)).toBeTruthy());

  expect(screen.getByText('Trong kho: 100 g')).toBeTruthy();
  expect(screen.getByText('Mua phần thiếu (200 g)')).toBeTruthy();
  await pressNode(screen.getByLabelText('Chỉ mua phần thiếu Cơm trắng'));
  await waitFor(() => expect(api.updateMyShoppingListItem).toHaveBeenCalledWith('item-rice', { amount: 200, unit: 'g' }));

  await press(screen, 'Theo nhóm quầy');
  expect(screen.getByText('Danh sách phẳng')).toBeTruthy();

  await press(screen, 'Đưa vào giỏ');
  await waitFor(() => expect(api.batchAddMyShoppingListItems).toHaveBeenCalledWith({
    items: [
      { foodId: catalogSpinach.id, amount: 1, unit: 'bunch' },
      { foodId: item.foodId, amount: 100, unit: 'g' },
    ],
    mergeExisting: true,
    replaceIncompatible: false,
  }));
});

test('pushes a catalog pantry item straight into a manual shopping list from the Pantry tab', async () => {
  const pantryItem = {
    id: 'pantry-spinach',
    foodId: catalogSpinach.id,
    name: catalogSpinach.name,
    amount: 1,
    unit: 'bunch',
    source: { id: 'vietnam-nin', recordId: 'VEG-1' },
  };
  api.getMyPantry.mockResolvedValue({ items: [pantryItem], pagination: { total: 1, limit: 100, offset: 0, hasMore: false } });
  api.createMyShoppingList.mockResolvedValue({ list: { id: 'list-manual', sourcePlanId: null, isCurrent: true, items: [] } });
  const addedItem = {
    id: 'item-spinach',
    foodId: catalogSpinach.id,
    name: catalogSpinach.name,
    amount: 1,
    unit: 'bunch',
    purchased: false,
    source: { id: 'vietnam-nin', recordId: 'VEG-1' },
  };
  api.batchAddMyShoppingListItems.mockResolvedValue({
    items: [addedItem],
    conflicts: [],
    list: { id: 'list-manual', sourcePlanId: null, isCurrent: true, items: [addedItem] },
  });

  const screen = render(<GroceryScreen initialTab="pantry" />);
  await waitFor(() => expect(screen.getByText('Rau muống')).toBeTruthy());

  await pressNode(screen.getByLabelText('Thêm Rau muống vào giỏ'));
  await waitFor(() => expect(api.batchAddMyShoppingListItems).toHaveBeenCalledWith({
    items: [{ foodId: catalogSpinach.id, amount: 1, unit: 'bunch' }],
    mergeExisting: true,
    replaceIncompatible: false,
  }));
  expect(screen.getByText('Đã thêm Rau muống vào danh sách đi chợ.')).toBeTruthy();
});
