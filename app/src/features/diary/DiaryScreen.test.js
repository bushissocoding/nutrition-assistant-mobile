import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import DiaryScreen from './DiaryScreen';
import { suggestMealType } from './diary-meal-type.cjs';
import { api } from '../../services/api';

jest.mock('../../services/api', () => ({
  api: {
    getMyMealEntries: jest.fn(),
    searchSourcedFoods: jest.fn(),
    createMyMealEntry: jest.fn(),
    updateMyMealEntry: jest.fn(),
    deleteMyMealEntry: jest.fn(),
  },
}));

const emptyDiary = {
  items: [],
  hasEntries: false,
  totals: null,
};
const testTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const savedAtLocalNoon = new Date();
savedAtLocalNoon.setHours(12, 15, 0, 0);
const savedEntry = {
  id: 'entry-1',
  foodId: 'rice-steamed',
  foodName: 'Cơm trắng',
  portion: { amount: 120, unit: 'g' },
  mealType: 'LUNCH',
  consumedAt: savedAtLocalNoon.toISOString(),
  timeZone: testTimeZone,
  notes: null,
  nutrients: { energyKcal: 156, proteinG: 3.2, carbohydrateG: 34, fatG: 0.4, fiberG: 0.5, sodiumMg: 1 },
};
const savedDiary = { items: [savedEntry], hasEntries: true, totals: savedEntry.nutrients };

beforeEach(() => {
  jest.clearAllMocks();
  api.getMyMealEntries.mockResolvedValue(emptyDiary);
});

function renderDiary() {
  return render(<DiaryScreen />);
}

test('provides a back action from the diary overview', () => {
  const onBack = jest.fn();
  const screen = render(<DiaryScreen onBack={onBack} />);

  fireEvent.press(screen.getByRole('button', { name: 'Quay lại' }));

  expect(onBack).toHaveBeenCalledTimes(1);
});

test.each([
  [4, 'SNACK'], [5, 'BREAKFAST'], [10, 'BREAKFAST'], [11, 'LUNCH'],
  [14, 'LUNCH'], [15, 'SNACK'], [16, 'SNACK'], [17, 'DINNER'],
  [20, 'DINNER'], [21, 'SNACK'], [23, 'SNACK'],
])('suggests the meal for local hour %i', (hour, expected) => {
  expect(suggestMealType(hour)).toBe(expected);
});

async function press(screen, text) {
  await act(async () => {
    fireEvent.press(screen.getByText(text));
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
  });
}

async function pressLabel(screen, label) {
  await act(async () => {
    fireEvent.press(screen.getByLabelText(label));
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
  });
}

async function openAddFood(screen) {
  await screen.findByRole('button', { name: 'Thêm món ăn' });
  await press(screen, 'Thêm món ăn');
}

async function changeText(screen, placeholder, value) {
  await act(async () => { fireEvent.changeText(screen.getByPlaceholderText(placeholder), value); });
}

test('shows a finite loading state while the selected day is loading', async () => {
  let finishLoad;
  api.getMyMealEntries.mockReturnValue(new Promise(resolve => { finishLoad = resolve; }));
  const screen = render(<DiaryScreen />);

  expect(screen.queryByText(/Dữ liệu đã ghi/)).toBeNull();
  expect(screen.queryByText(/Nhật ký được lưu/)).toBeNull();
  expect(screen.getByText('Dinh dưỡng là ước tính từ dữ liệu nguồn, không phải tư vấn y tế.')).toBeTruthy();
  expect(screen.getByText('Đang tải nhật ký…')).toBeTruthy();
  await act(async () => finishLoad(emptyDiary));
});

test('shows fiber in the daily summary without sodium', async () => {
  api.getMyMealEntries.mockResolvedValue(savedDiary);
  const screen = renderDiary();

  await screen.findByText('Cơm trắng');

  expect(screen.getByText('Chất xơ')).toBeTruthy();
  expect(screen.getByText('0.5 g')).toBeTruthy();
  expect(screen.queryByText(/Natri|1 mg/)).toBeNull();
});

test('shows the empty state and lets the user retry a failed day load', async () => {
  api.getMyMealEntries.mockRejectedValueOnce(new Error('API đang ngoại tuyến.')).mockResolvedValueOnce(emptyDiary);
  const screen = renderDiary();

  await waitFor(() => expect(screen.getByText('API đang ngoại tuyến.')).toBeTruthy());
  await press(screen, 'Thử tải lại');
  await waitFor(() => expect(screen.getByText('Chưa có món nào trong ngày này.')).toBeTruthy());
  expect(screen.queryByText('＋ Thêm món')).toBeNull();
  expect(screen.queryByText('＋')).toBeNull();
  expect(screen.getByRole('button', { name: 'Thêm món ăn' })).toBeTruthy();
});

test('ignores a late response for a day the user has already left', async () => {
  let finishPreviousDay;
  const previousDay = new Promise(resolve => { finishPreviousDay = resolve; });
  const nextEntry = { ...savedEntry, id: 'next-day-entry', foodName: 'Món ngày kế tiếp' };
  api.getMyMealEntries.mockReturnValueOnce(previousDay).mockResolvedValueOnce({ items: [nextEntry], hasEntries: true, totals: nextEntry.nutrients });
  const screen = renderDiary();
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowLabel = `Chọn ${new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }).format(tomorrow)}`;

  await act(async () => {
    fireEvent.press(screen.getByLabelText(tomorrowLabel));
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
  });
  await waitFor(() => expect(screen.getByText('Món ngày kế tiếp')).toBeTruthy());
  await act(async () => finishPreviousDay({ items: [savedEntry], hasEntries: true, totals: savedEntry.nutrients }));
  expect(screen.queryByText('Cơm trắng')).toBeNull();
});

test('loads the selected date from the visible week strip', async () => {
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 12);
  const pad = value => String(value).padStart(2, '0');
  const targetDate = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`;
  const label = `Chọn ${new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }).format(tomorrow)}`;
  const screen = renderDiary();
  expect(screen.queryByLabelText('Ngày trước')).toBeNull();
  expect(screen.queryByLabelText('Ngày sau')).toBeNull();

  await act(async () => {
    fireEvent.press(screen.getByLabelText(label));
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
  });

  await waitFor(() => expect(api.getMyMealEntries).toHaveBeenLastCalledWith({ date: targetDate, timeZone: testTimeZone }));
});

test('opens a calendar from the date label and loads a date outside the week strip', async () => {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const todayLabel = `${new Intl.DateTimeFormat('vi-VN', { weekday: 'long' }).format(new Date(`${today}T12:00:00`))}, ${today.slice(8, 10)}/${today.slice(5, 7)}/${today.slice(0, 4)}`;
  const target = new Date(now.getFullYear(), now.getMonth() + 1, 15, 12);
  const pad = value => String(value).padStart(2, '0');
  const targetDate = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}`;
  const targetLabel = `Chọn ${new Intl.DateTimeFormat('vi-VN', { weekday: 'long' }).format(target)}, ${pad(target.getDate())}/${pad(target.getMonth() + 1)}/${target.getFullYear()}`;
  const screen = renderDiary();

  expect(screen.getByText(todayLabel)).toBeTruthy();
  expect(screen.queryByText(`${today} · ${testTimeZone}`)).toBeNull();
  await press(screen, todayLabel);
  expect(screen.getByText('Chọn ngày')).toBeTruthy();
  await pressLabel(screen, 'Tháng sau');
  await pressLabel(screen, targetLabel);

  await waitFor(() => expect(api.getMyMealEntries).toHaveBeenLastCalledWith({ date: targetDate, timeZone: testTimeZone }));
  expect(screen.queryByText('Chọn ngày')).toBeNull();
});

test('shows catalog version, food source, units and serving limits in search results', async () => {
  api.searchSourcedFoods.mockResolvedValue({
    catalogVersion: 'synthetic-test-v1',
    items: [{
      id: 'synthetic-test-source:12345',
      name: 'Synthetic food',
      recordId: '12345',
      nutrition: { values: { energyKcal: { value: 10 } } },
      basis: { amount: 100, unit: 'g' },
      source: {
        label: 'Nguồn thử nghiệm',
        edition: '2025-04-01',
        recordId: '12345',
      },
    }],
  });
  const screen = renderDiary();

  await openAddFood(screen);
  await pressLabel(screen, 'Tìm thực phẩm');
  expect(screen.getByText(/Danh mục synthetic-test-v1 · live/)).toBeTruthy();
  expect(screen.getByText(/Nguồn thử nghiệm · #12345 · edition 2025-04-01/)).toBeTruthy();
  await press(screen, 'Synthetic food');
  await press(screen, 'Xem khẩu phần (1) →');
  expect(screen.getByText(/Dữ liệu nguồn theo 100 g/)).toBeTruthy();
});

test('hides the decorative question mark in the add-meal screen', async () => {
  const screen = renderDiary();

  await openAddFood(screen);

  expect(screen.getByText('Ghi nhận bữa ăn')).toBeTruthy();
  expect(screen.queryByText('?')).toBeNull();
});

test('preserves the form on create failure and retries the same intent with the same key', async () => {
  api.searchSourcedFoods.mockResolvedValue({ items: [{ id: 'synthetic-test-source:12345', name: 'Cơm trắng', nutrition: { values: { energyKcal: { value: 130 } } } }] });
  api.createMyMealEntry.mockRejectedValueOnce(new Error('Không kết nối được API.')).mockResolvedValueOnce({ item: savedEntry });
  api.getMyMealEntries.mockResolvedValueOnce(emptyDiary).mockResolvedValueOnce(savedDiary);
  const screen = renderDiary();

  await openAddFood(screen);
  await pressLabel(screen, 'Tìm thực phẩm');
  await waitFor(() => expect(screen.getByText('Cơm trắng')).toBeTruthy());
  await press(screen, 'Cơm trắng');
  await press(screen, 'Xem khẩu phần (1) →');
  await changeText(screen, 'Khối lượng (g)', '120');
  await changeText(screen, 'Ghi chú (tùy chọn)', 'bữa trưa');
  await press(screen, '⊕ Xác nhận thêm vào bữa');

  await waitFor(() => expect(screen.getByText('Không kết nối được API.')).toBeTruthy());
  expect(screen.getByDisplayValue('120')).toBeTruthy();
  expect(screen.getByDisplayValue('bữa trưa')).toBeTruthy();
  expect(screen.queryByText('Đã lưu nhật ký.')).toBeNull();

  await press(screen, 'Thử lưu lại');
  await waitFor(() => expect(api.createMyMealEntry).toHaveBeenCalledTimes(2));
  const firstAttempt = api.createMyMealEntry.mock.calls[0];
  const retryAttempt = api.createMyMealEntry.mock.calls[1];
  expect(retryAttempt).toEqual(firstAttempt);
  expect(retryAttempt[0]).not.toHaveProperty('nutrients');
  expect(firstAttempt[0].consumedAt).toMatch(/(?:Z|[+-]\d{2}:\d{2})$/);
  expect(firstAttempt[0].timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  await waitFor(() => expect(screen.getByText('Đã lưu nhật ký.')).toBeTruthy());
  expect(screen.getByText('Đã lưu nhật ký.').props.accessibilityLiveRegion).toBe('polite');
  expect(screen.getAllByText('156 kcal').length).toBeGreaterThan(0);
});

test('confirms multiple selected foods sequentially with separate idempotency keys', async () => {
  api.searchSourcedFoods.mockResolvedValue({
    items: [
      { id: 'synthetic-test-source:rice', name: 'Cơm gạo lứt', basis: { amount: 100, unit: 'g' }, source: { label: 'Nguồn thử nghiệm', recordId: 'rice', edition: '2025' } },
      { id: 'synthetic-test-source:fish', name: 'Cá hồi', basis: { amount: 100, unit: 'g' }, source: { label: 'Nguồn thử nghiệm', recordId: 'fish', edition: '2025' } },
    ],
  });
  api.createMyMealEntry.mockResolvedValueOnce({ item: savedEntry }).mockRejectedValueOnce(new Error('Không kết nối được API.')).mockResolvedValueOnce({ item: savedEntry });
  const screen = renderDiary();

  await openAddFood(screen);
  await pressLabel(screen, 'Tìm thực phẩm');
  await press(screen, 'Cơm gạo lứt');
  await press(screen, 'Cá hồi');
  expect(screen.getByText('Đã chọn: 2 món')).toBeTruthy();
  await press(screen, 'Xem khẩu phần (2) →');
  await press(screen, '⊕ Xác nhận thêm vào bữa');
  await waitFor(() => expect(screen.getByText('Món 2 · các món trước đã được lưu thành công.')).toBeTruthy());
  expect(screen.getByText('Cá hồi')).toBeTruthy();
  await press(screen, '⊕ Xác nhận thêm vào bữa');
  await waitFor(() => expect(screen.getByText('Không kết nối được API.')).toBeTruthy());
  await press(screen, 'Thử lưu lại');

  await waitFor(() => expect(api.createMyMealEntry).toHaveBeenCalledTimes(3));
  const first = api.createMyMealEntry.mock.calls[0];
  const second = api.createMyMealEntry.mock.calls[1];
  const retry = api.createMyMealEntry.mock.calls[2];
  expect(first[0].foodId).toBe('synthetic-test-source:rice');
  expect(second[0].foodId).toBe('synthetic-test-source:fish');
  expect(first[1]).not.toBe(second[1]);
  expect(retry).toEqual(second);
  expect(first[0]).not.toHaveProperty('nutrients');
  await waitFor(() => expect(screen.getByText('Đã lưu nhật ký.')).toBeTruthy());
});

test('updates and deletes only after the API confirms each mutation', async () => {
  const updatedEntry = { ...savedEntry, notes: 'đã sửa' };
  api.getMyMealEntries.mockResolvedValueOnce(savedDiary).mockResolvedValueOnce({ items: [updatedEntry], hasEntries: true, totals: savedEntry.nutrients }).mockResolvedValueOnce(emptyDiary);
  api.updateMyMealEntry.mockResolvedValue({ item: updatedEntry });
  api.deleteMyMealEntry.mockResolvedValue(null);
  let deleteRequest;
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    deleteRequest = buttons.find(button => button.style === 'destructive').onPress();
  });
  const screen = renderDiary();

  await waitFor(() => expect(screen.getByText('Cơm trắng')).toBeTruthy());
  await press(screen, 'Sửa');
  await changeText(screen, 'Ghi chú (tùy chọn)', 'đã sửa');
  await press(screen, 'Lưu thay đổi');
  await waitFor(() => expect(api.updateMyMealEntry).toHaveBeenCalledWith('entry-1', expect.objectContaining({ notes: 'đã sửa' })));
  await waitFor(() => expect(screen.getByText('đã sửa')).toBeTruthy());

  await act(async () => {
    fireEvent.press(screen.getByText('Xóa'));
    await deleteRequest;
  });
  await waitFor(() => expect(api.deleteMyMealEntry).toHaveBeenCalledWith('entry-1'));
  await waitFor(() => expect(screen.getByText('Đã xóa bản ghi.').props.accessibilityLiveRegion).toBe('polite'));
  await waitFor(() => expect(screen.getByText('Chưa có món nào trong ngày này.')).toBeTruthy());
  expect(alertSpy).toHaveBeenCalled();
  alertSpy.mockRestore();
});

test('preserves the original instant when editing an entry saved in another time zone', async () => {
  const consumedAt = '2026-11-16T12:15:00.000Z';
  const offsetFor = timeZone => new Intl.DateTimeFormat('en-US', {
    timeZone,
    timeZoneName: 'longOffset',
  }).formatToParts(new Date(consumedAt)).find(part => part.type === 'timeZoneName').value;
  const entryTimeZone = ['America/Los_Angeles', 'Pacific/Kiritimati', 'Asia/Tokyo']
    .find(candidate => offsetFor(candidate) !== offsetFor(testTimeZone));
  const entry = { ...savedEntry, consumedAt, timeZone: entryTimeZone };
  api.getMyMealEntries.mockResolvedValue({ items: [entry], hasEntries: true, totals: entry.nutrients });
  api.updateMyMealEntry.mockResolvedValue({ item: entry });
  const screen = renderDiary();

  await waitFor(() => expect(screen.getByText('Cơm trắng')).toBeTruthy());
  await press(screen, 'Sửa');
  await press(screen, 'Lưu thay đổi');

  await waitFor(() => expect(api.updateMyMealEntry).toHaveBeenCalledTimes(1));
  const [, payload] = api.updateMyMealEntry.mock.calls[0];
  expect(Date.parse(payload.consumedAt)).toBe(Date.parse(consumedAt));
  expect(payload.timeZone).toBe(testTimeZone);
});

test('allows adding another meal when entries already exist and shows linked recipe/price reference metadata', async () => {
  api.getMyMealEntries.mockResolvedValue(savedDiary);
  api.browseSourcedFoods = jest.fn().mockResolvedValue({
    catalogVersion: 'local-snapshot-v1',
    environmentScope: 'development-and-test-only',
    items: [{
      id: 'vietnam-nin:VPF-000013-420',
      name: 'Cơm sườn',
      category: 'Cơm, xôi và cháo',
      basis: { amount: 100, unit: 'g' },
      nutrition: { values: { energyKcal: { value: 616 }, proteinG: { value: 24.5 } } },
      source: { label: 'Viện Dinh dưỡng Quốc gia', recordId: 'VPF-000013-420', edition: 'online lookup snapshot' },
      recipeDraft: { dishType: 'Món cơm', cookingTimeMinutes: 25, cookingMethod: 'Ướp sườn rồi nướng chín.', status: 'draft' },
      priceReference: { category: 'Cơm, xôi và cháo', priceKind: 'category-estimate', priceEstimateRangeVnd: { lowVnd: 12000, highVnd: 22000 }, packageBaseUnit: 'g', budgetEligible: false },
    }],
  });
  try {
    const screen = renderDiary();
    await screen.findByText('Cơm trắng');
    await press(screen, 'Thêm món ăn');
    await waitFor(() => expect(api.browseSourcedFoods).toHaveBeenCalledWith({ page: 1 }));
    await screen.findByText('Cơm sườn');
    await press(screen, 'Cơm sườn');
    await press(screen, 'Xem khẩu phần (1) →');
    expect(screen.getByText('Thông tin tham khảo từ kho dữ liệu')).toBeTruthy();
    expect(screen.getByText(/Ước tính nhóm Cơm, xôi và cháo/)).toBeTruthy();
    expect(screen.getByText(/Ướp sườn rồi nướng chín/)).toBeTruthy();
  } finally {
    delete api.browseSourcedFoods;
  }
});
