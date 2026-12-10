import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import DiaryScreen from './DiaryScreen';
import { suggestMealType } from './diary-meal-type.cjs';
import { getMondayWeek, formatLocalDateKey } from './diary-history.cjs';
import { api } from '../../services/api';
import * as ImagePicker from 'expo-image-picker';
import { recognizeNutritionLabelImage } from '../../services/nutrition-label-ocr';

jest.mock('../../services/api', () => ({
  api: {
    getMyMealEntries: jest.fn(),
    searchSourcedFoods: jest.fn(),
    searchDatasetPrices: jest.fn(),
    createMyMealEntry: jest.fn(),
    updateMyMealEntry: jest.fn(),
    deleteMyMealEntry: jest.fn(),
  },
}));

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}));

jest.mock('../../services/nutrition-label-ocr', () => ({ recognizeNutritionLabelImage: jest.fn() }));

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
  api.searchDatasetPrices.mockResolvedValue({ items: [] });
  ImagePicker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true });
  ImagePicker.launchCameraAsync.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///label-camera.jpg', fileSize: 1024 }] });
  ImagePicker.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///label-gallery.jpg', fileSize: 1024 }] });
  recognizeNutritionLabelImage.mockResolvedValue({
    name: 'Bánh gạo', ingredients: 'Gạo, muối', netWeightG: 120, basisAmountG: 30,
    nutrients: { energyKcal: 100, proteinG: 2, carbohydrateG: 20, fatG: 1, fiberG: 1, sodiumMg: 150 },
  });
});

function renderDiary() {
  return render(<DiaryScreen />);
}

async function showPreviousDiaryWeek(screen) {
  const pager = screen.getByTestId('diary-week-strip');
  fireEvent(pager, 'layout', { nativeEvent: { layout: { width: 328, height: 72 } } });
  await act(async () => {
    fireEvent(pager, 'scrollBeginDrag');
    fireEvent(pager, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
  });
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

test('reviews and edits scanned label values before saving a user-attributed diary entry', async () => {
  api.createMyMealEntry.mockResolvedValue({ item: savedEntry });
  const screen = renderDiary();
  await openAddFood(screen);
  await pressLabel(screen, 'Mở quét nhãn dinh dưỡng');
  await pressLabel(screen, 'Chụp ảnh nhãn từ máy ảnh');

  expect(await screen.findByLabelText('Tên món từ nhãn')).toBeTruthy();
  expect(ImagePicker.requestCameraPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(ImagePicker.launchCameraAsync).toHaveBeenCalledTimes(1);
  expect(recognizeNutritionLabelImage).toHaveBeenCalledWith('file:///label-camera.jpg');
  expect(screen.getByLabelText('Thành phần nguyên liệu')).toBeTruthy();
  expect(screen.getByLabelText('Khối lượng tịnh (g)')).toBeTruthy();
  expect(api.createMyMealEntry).not.toHaveBeenCalled();

  fireEvent.changeText(screen.getByLabelText('Tên món từ nhãn'), 'Bánh gạo mè');
  fireEvent.changeText(screen.getByLabelText('Thành phần nguyên liệu'), 'Gạo, mè, muối');
  fireEvent.changeText(screen.getByLabelText('Khối lượng tịnh (g)'), '150');
  fireEvent.changeText(screen.getByLabelText('Giá trị dinh dưỡng theo (g)'), '25');
  fireEvent.changeText(screen.getByLabelText('Năng lượng trên nhãn (kcal)'), '110');
  fireEvent.press(screen.getByRole('button', { name: 'Xác nhận và lưu vào nhật ký' }));

  await waitFor(() => expect(api.createMyMealEntry).toHaveBeenCalledTimes(1));
  const [payload] = api.createMyMealEntry.mock.calls[0];
  expect(payload.nutritionLabel).toEqual({
    name: 'Bánh gạo mè', ingredients: 'Gạo, mè, muối', netWeightG: 150, basisAmountG: 25,
    nutrients: { energyKcal: 110, proteinG: 2, carbohydrateG: 20, fatG: 1, fiberG: 1, sodiumMg: 150 },
  });
  expect(payload.portion).toEqual({ amount: 120, unit: 'g' });
  expect(payload).not.toHaveProperty('foodId');
  expect(payload).not.toHaveProperty('nutrients');
});

test('keeps a manual label form available when on-device OCR is unavailable', async () => {
  recognizeNutritionLabelImage.mockRejectedValueOnce(new Error('Thiết bị hiện không hỗ trợ nhận diện văn bản ngoại tuyến.'));
  api.createMyMealEntry.mockResolvedValue({ item: savedEntry });
  const screen = renderDiary();
  await openAddFood(screen);
  await pressLabel(screen, 'Mở quét nhãn dinh dưỡng');
  await pressLabel(screen, 'Chọn ảnh nhãn từ thư viện');

  expect(await screen.findByLabelText('Tên món từ nhãn')).toBeTruthy();
  expect(await screen.findByText('Thiết bị hiện không hỗ trợ nhận diện văn bản ngoại tuyến.')).toBeTruthy();
  expect(api.createMyMealEntry).not.toHaveBeenCalled();
  fireEvent.changeText(screen.getByLabelText('Tên món từ nhãn'), 'Sữa đậu nành');
  fireEvent.changeText(screen.getByLabelText('Khối lượng tịnh (g)'), '200');
  fireEvent.changeText(screen.getByLabelText('Năng lượng trên nhãn (kcal)'), '80');
  fireEvent.press(screen.getByRole('button', { name: 'Xác nhận và lưu vào nhật ký' }));

  await waitFor(() => expect(api.createMyMealEntry).toHaveBeenCalledTimes(1));
  expect(api.createMyMealEntry.mock.calls[0][0].nutritionLabel).toEqual(expect.objectContaining({
    name: 'Sữa đậu nành', netWeightG: 200, nutrients: expect.objectContaining({ energyKcal: 80, proteinG: null }),
  }));
});

test('reopens saved label details and updates the edited label through the account diary API', async () => {
  const labelEntry = {
    ...savedEntry,
    foodName: 'Bánh gạo',
    source: { id: 'user-entered-label' },
    foodSnapshot: {
      ingredients: 'Gạo, muối',
      netWeightG: 120,
      labelNutrition: {
        basis: { amount: 30, unit: 'g' },
        values: {
          energyKcal: { value: 100 }, proteinG: { value: 2 }, carbohydrateG: { value: 20 },
          fatG: { value: 1 }, fiberG: { value: 1 }, sodiumMg: { value: 150 },
        },
      },
    },
  };
  api.getMyMealEntries.mockResolvedValueOnce({ items: [labelEntry], hasEntries: true, totals: labelEntry.nutrients });
  api.updateMyMealEntry.mockResolvedValue({ item: labelEntry });
  const screen = renderDiary();

  await screen.findByText('Bánh gạo');
  expect(screen.getByText('Nhãn do người dùng nhập · chưa xác minh')).toBeTruthy();
  await press(screen, 'Sửa');
  expect(screen.getByLabelText('Tên món từ nhãn').props.value).toBe('Bánh gạo');
  expect(screen.getByLabelText('Giá trị dinh dưỡng theo (g)').props.value).toBe('30');
  fireEvent.changeText(screen.getByLabelText('Thành phần nguyên liệu'), 'Gạo, muối, mè');
  await pressLabel(screen, 'Xác nhận và lưu vào nhật ký');

  await waitFor(() => expect(api.updateMyMealEntry).toHaveBeenCalledTimes(1));
  const [entryId, payload] = api.updateMyMealEntry.mock.calls[0];
  expect(entryId).toBe(labelEntry.id);
  expect(payload.nutritionLabel).toEqual(expect.objectContaining({ ingredients: 'Gạo, muối, mè', basisAmountG: 30 }));
  expect(payload).not.toHaveProperty('foodId');
});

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

test('lets the user add another meal after one has already been recorded', async () => {
  api.getMyMealEntries.mockResolvedValue(savedDiary);
  const screen = renderDiary();

  await screen.findByText('Cơm trắng');
  await act(async () => { fireEvent.press(screen.getAllByRole('button', { name: 'Thêm món ăn' })[0]); });

  expect(screen.getByText('Ghi nhận bữa ăn')).toBeTruthy();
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

test('does not let the week strip select a future date', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  jest.setSystemTime(new Date(2026, 11, 2, 12, 0, 0));
  try {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowLabel = `Chọn ${new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }).format(tomorrow)}`;
    const screen = renderDiary();

    const futureDate = screen.queryByLabelText(tomorrowLabel);
    if (futureDate) {
      expect(futureDate.props.accessibilityState.disabled).toBe(true);
      fireEvent.press(futureDate);
    }
    await waitFor(() => expect(api.getMyMealEntries).toHaveBeenCalledTimes(1));
  } finally {
    jest.useRealTimers();
  }
});

test('always shows Monday through Sunday, swipes right to the previous week, and left to the next', async () => {
  const today = new Date();
  const todayKey = formatLocalDateKey(today);
  const week = getMondayWeek(today);
  const screen = renderDiary();
  const visibleWeek = within(screen.getByTestId('diary-week-page-current'));

  expect(visibleWeek.getAllByRole('button')).toHaveLength(7);
  expect(week.map(day => visibleWeek.getByLabelText(`Chọn ${new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }).format(day.dateObject)}`))).toHaveLength(7);

  const pager = screen.getByTestId('diary-week-strip');
  fireEvent(pager, 'layout', { nativeEvent: { layout: { width: 328, height: 72 } } });
  await act(async () => {
    fireEvent(pager, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
  });

  const previousDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7, 12);
  await act(async () => {
    fireEvent(pager, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
  });
  await waitFor(() => expect(api.getMyMealEntries).toHaveBeenLastCalledWith({ date: formatLocalDateKey(previousDate), timeZone: testTimeZone }));
  expect(api.getMyMealEntries).toHaveBeenCalledTimes(2);
  expect(within(screen.getByTestId('diary-week-page-current')).getAllByRole('button')).toHaveLength(7);

  await act(async () => {
    fireEvent(pager, 'scrollBeginDrag');
    fireEvent(pager, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 656, y: 0 } } });
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
  });
  await waitFor(() => expect(api.getMyMealEntries).toHaveBeenLastCalledWith({ date: todayKey, timeZone: testTimeZone }));
});

test('does not advance the diary week when the next week is entirely in the future', async () => {
  const screen = renderDiary();
  const pager = screen.getByTestId('diary-week-strip');
  fireEvent(pager, 'layout', { nativeEvent: { layout: { width: 328, height: 72 } } });

  await act(async () => {
    fireEvent(pager, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 656, y: 0 } } });
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
  });

  expect(api.getMyMealEntries).toHaveBeenCalledTimes(1);
  expect(within(screen.getByTestId('diary-week-page-current')).getAllByRole('button')).toHaveLength(7);
  expect(screen.queryByTestId('diary-week-page-next')).toBeNull();
});

test('ignores a late response for a day the user has already left', async () => {
  let finishPreviousDay;
  const previousDay = new Promise(resolve => { finishPreviousDay = resolve; });
  const nextEntry = { ...savedEntry, id: 'previous-day-entry', foodName: 'Món ngày vừa chọn' };
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayLabel = `Chọn ${new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }).format(yesterday)}`;
  api.getMyMealEntries.mockReturnValueOnce(previousDay);
  if (yesterday.getDay() === 0) api.getMyMealEntries.mockResolvedValueOnce(emptyDiary);
  api.getMyMealEntries.mockResolvedValueOnce({ items: [nextEntry], hasEntries: true, totals: nextEntry.nutrients });
  const screen = renderDiary();
  if (yesterday.getDay() === 0) await showPreviousDiaryWeek(screen);

  await act(async () => {
    fireEvent.press(screen.getByLabelText(yesterdayLabel));
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
  });
  await waitFor(() => expect(screen.getByText('Món ngày vừa chọn')).toBeTruthy());
  await act(async () => finishPreviousDay({ items: [savedEntry], hasEntries: true, totals: savedEntry.nutrients }));
  expect(screen.queryByText('Cơm trắng')).toBeNull();
});

test('loads a past selected date from the visible week strip', async () => {
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 12);
  const pad = value => String(value).padStart(2, '0');
  const targetDate = `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`;
  const label = `Chọn ${new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }).format(yesterday)}`;
  const screen = renderDiary();
  if (yesterday.getDay() === 0) await showPreviousDiaryWeek(screen);
  expect(screen.queryByLabelText('Ngày trước')).toBeNull();
  expect(screen.queryByLabelText('Ngày sau')).toBeNull();

  await act(async () => {
    fireEvent.press(screen.getByLabelText(label));
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
  });

  await waitFor(() => expect(api.getMyMealEntries).toHaveBeenLastCalledWith({ date: targetDate, timeZone: testTimeZone }));
});

test('opens a calendar and disables future dates', async () => {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const todayLabel = `${new Intl.DateTimeFormat('vi-VN', { weekday: 'long' }).format(new Date(`${today}T12:00:00`))}, ${today.slice(8, 10)}/${today.slice(5, 7)}/${today.slice(0, 4)}`;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12);
  const pad = value => String(value).padStart(2, '0');
  const tomorrowLabel = `Chọn ${new Intl.DateTimeFormat('vi-VN', { weekday: 'long' }).format(tomorrow)}, ${pad(tomorrow.getDate())}/${pad(tomorrow.getMonth() + 1)}/${tomorrow.getFullYear()}`;
  const screen = renderDiary();

  expect(screen.queryByText(todayLabel)).toBeNull();
  expect(screen.queryByText(`${today} · ${testTimeZone}`)).toBeNull();
  await pressLabel(screen, 'Chọn ngày trên lịch');
  expect(screen.getByText('Chọn ngày')).toBeTruthy();
  expect(screen.getByLabelText('Tháng sau').props.accessibilityState.disabled).toBe(true);
  const futureDay = screen.getByLabelText(tomorrowLabel);
  expect(futureDay.props.accessibilityState.disabled).toBe(true);
  fireEvent.press(futureDay);

  expect(screen.getByText('Chọn ngày')).toBeTruthy();
  await pressLabel(screen, 'Đóng lịch chọn ngày');
  expect(api.getMyMealEntries).toHaveBeenCalledTimes(1);
});

test('shows food name, kcal and portion units in search results with sticky footer and hides redundant notices', async () => {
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
  expect(screen.queryByText(/Danh mục synthetic-test-v1/)).toBeNull();
  expect(screen.queryByText(/Nguồn thử nghiệm · #12345/)).toBeNull();
  expect(screen.getByText('10 kcal · 100 g')).toBeTruthy();
  await press(screen, 'Synthetic food');
  expect(screen.getByTestId('diary-sticky-selection-footer')).toBeTruthy();
  await pressLabel(screen, 'Xem khẩu phần (1)');
  expect(screen.getByText(/Dữ liệu nguồn theo 100 g/)).toBeTruthy();
});

test('hides the decorative question mark in the add-meal screen', async () => {
  const screen = renderDiary();

  await openAddFood(screen);

  expect(screen.getByText('Ghi nhận bữa ăn')).toBeTruthy();
  expect(screen.queryByText('?')).toBeNull();
});

test('blocks saving a diary entry when its date is changed to a future day', async () => {
  api.searchSourcedFoods.mockResolvedValue({ items: [{ id: 'synthetic-test-source:12345', name: 'Cơm trắng', nutrition: { values: { energyKcal: { value: 130 } } } }] });
  const screen = renderDiary();
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const futureDate = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;

  await openAddFood(screen);
  await pressLabel(screen, 'Tìm thực phẩm');
  await waitFor(() => expect(screen.getByText('Cơm trắng')).toBeTruthy());
  await press(screen, 'Cơm trắng');
  await pressLabel(screen, 'Xem khẩu phần (1)');
  await act(async () => { fireEvent.changeText(screen.getByLabelText('Ngày dùng'), futureDate); });
  await pressLabel(screen, 'Lưu bữa ăn');

  expect(screen.getByText('Không thể ghi nhật ký cho ngày chưa đến.')).toBeTruthy();
  expect(api.createMyMealEntry).not.toHaveBeenCalled();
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
  await pressLabel(screen, 'Xem khẩu phần (1)');
  await changeText(screen, 'Khối lượng (g)', '120');
  await changeText(screen, 'Ghi chú (tùy chọn)', 'bữa trưa');
  await pressLabel(screen, 'Lưu bữa ăn');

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
  await waitFor(() => expect(screen.getAllByText('156 kcal').length).toBeGreaterThan(0));
  expect(screen.queryByText('Đã lưu nhật ký.')).toBeNull();
});

test('suggests an exact observed dataset price and saves the edited cost with its meal source', async () => {
  api.searchSourcedFoods.mockResolvedValue({ items: [{ id: 'synthetic-test-source:12345', name: 'Cơm trắng', basis: { amount: 100, unit: 'g' } }] });
  api.searchDatasetPrices.mockResolvedValue({ items: [{ name: 'Cơm trắng', priceKind: 'observed-exact-name-match', pricePer100BaseUnitsVnd: 6500, packageBaseUnit: 'g' }] });
  api.createMyMealEntry.mockResolvedValue({ item: savedEntry });
  const screen = renderDiary();

  await openAddFood(screen);
  await pressLabel(screen, 'Tìm thực phẩm');
  await press(screen, 'Cơm trắng');
  await pressLabel(screen, 'Xem khẩu phần (1)');
  expect(await screen.findByText(/Giá gợi ý khớp tên từ snapshot/)).toBeTruthy();
  expect(screen.getByLabelText('Giá món ăn (đồng)').props.value).toBe('6500');
  await changeText(screen, 'Khối lượng (g)', '200');
  await waitFor(() => expect(screen.getByLabelText('Giá món ăn (đồng)').props.value).toBe('13000'));
  fireEvent.press(screen.getByRole('button', { name: 'Ăn ngoài' }));
  fireEvent.changeText(screen.getByLabelText('Giá món ăn (đồng)'), '72000');
  await pressLabel(screen, 'Lưu bữa ăn');

  await waitFor(() => expect(api.createMyMealEntry).toHaveBeenCalledWith(expect.objectContaining({ foodPriceVnd: 72000, mealSource: 'eat_out' }), expect.any(String)));
});

test('does not use generated category price estimates as diary cost suggestions', async () => {
  api.searchSourcedFoods.mockResolvedValue({ items: [{ id: 'synthetic-test-source:12345', name: 'Cơm trắng', basis: { amount: 100, unit: 'g' } }] });
  api.searchDatasetPrices.mockResolvedValue({ items: [{ name: 'Cơm trắng', priceKind: 'generated-category-estimate', pricePer100BaseUnitsVnd: 6500, packageBaseUnit: 'g' }] });
  const screen = renderDiary();

  await openAddFood(screen);
  await pressLabel(screen, 'Tìm thực phẩm');
  await press(screen, 'Cơm trắng');
  await pressLabel(screen, 'Xem khẩu phần (1)');

  expect((await screen.findByLabelText('Giá món ăn (đồng)')).props.value).toBe('');
  expect(screen.queryByText(/Giá gợi ý khớp tên từ snapshot/)).toBeNull();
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
  await pressLabel(screen, 'Xem khẩu phần (2)');
  await pressLabel(screen, 'Lưu bữa ăn');
  await waitFor(() => expect(screen.getByText('Món 2 · các món trước đã được lưu thành công.')).toBeTruthy());
  expect(screen.getByText('Cá hồi')).toBeTruthy();
  await pressLabel(screen, 'Lưu bữa ăn');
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
  await waitFor(() => expect(screen.getByText('Lịch trình bữa ăn')).toBeTruthy());
  expect(screen.queryByText('Đã lưu nhật ký.')).toBeNull();
});

test('updates and deletes only after the API confirms each mutation', async () => {
  const updatedEntry = { ...savedEntry, notes: 'đã sửa' };
  api.getMyMealEntries.mockResolvedValueOnce(savedDiary).mockResolvedValueOnce({ items: [updatedEntry], hasEntries: true, totals: savedEntry.nutrients }).mockResolvedValueOnce(emptyDiary);
  api.updateMyMealEntry.mockResolvedValue({ item: updatedEntry });
  api.deleteMyMealEntry.mockResolvedValue(null);
  const screen = renderDiary();

  await waitFor(() => expect(screen.getByText('Cơm trắng')).toBeTruthy());
  await press(screen, 'Sửa');
  await changeText(screen, 'Ghi chú (tùy chọn)', 'đã sửa');
  await press(screen, 'Lưu thay đổi');
  await waitFor(() => expect(api.updateMyMealEntry).toHaveBeenCalledWith('entry-1', expect.objectContaining({ notes: 'đã sửa' })));
  await waitFor(() => expect(screen.getByText('đã sửa')).toBeTruthy());

  await press(screen, 'Xóa');
  expect(screen.getByText('Xóa món khỏi nhật ký?')).toBeTruthy();
  await pressLabel(screen, 'Xác nhận xóa món');
  await waitFor(() => expect(api.deleteMyMealEntry).toHaveBeenCalledWith('entry-1'));
  await waitFor(() => expect(screen.getByText('Đã xóa bản ghi.').props.accessibilityLiveRegion).toBe('polite'));
  await waitFor(() => expect(screen.getByText('Chưa có món nào trong ngày này.')).toBeTruthy());
});

test('editing the date keeps invalid typing from crashing the diary screen', async () => {
  api.getMyMealEntries.mockResolvedValue(savedDiary);
  const screen = renderDiary();

  await waitFor(() => expect(screen.getByText('Cơm trắng')).toBeTruthy());
  await press(screen, 'Sửa');
  await changeText(screen, 'YYYY-MM-DD', 'not-a-date');

  expect(screen.getByDisplayValue('not-a-date')).toBeTruthy();
  await press(screen, 'Lưu thay đổi');
  expect(screen.getByText('Ngày hoặc giờ không hợp lệ trong múi giờ thiết bị.')).toBeTruthy();
  expect(api.updateMyMealEntry).not.toHaveBeenCalled();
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
    await pressLabel(screen, 'Xem khẩu phần (1)');
    expect(screen.queryByText('Thông tin tham khảo từ kho dữ liệu')).toBeNull();
    expect(screen.queryByText('Dữ liệu nguồn')).toBeNull();
    expect(screen.getByText('Cơm sườn')).toBeTruthy();
  } finally {
    delete api.browseSourcedFoods;
  }
});

test('opens directly on initialDate when provided, swaps fiber into macro grid, and shows budget in summary footer', async () => {
  const targetDate = '2026-11-18';
  const pricedEntry = {
    ...savedEntry,
    consumedAt: '2026-11-18T12:15:00.000Z',
    foodPriceVnd: 45000,
  };
  api.getMyMealEntries.mockResolvedValue({ items: [pricedEntry], hasEntries: true, totals: pricedEntry.nutrients });
  api.getMyPersonalization = jest.fn().mockResolvedValue({ preferences: { monthlyBudgetVnd: 3000000 } });
  try {
    const screen = render(<DiaryScreen initialDate={targetDate} />);
    await waitFor(() => expect(api.getMyMealEntries).toHaveBeenCalledWith({ date: targetDate, timeZone: testTimeZone }));
    await screen.findByText('Cơm trắng');

    expect(screen.getByText('Chỉ số dinh dưỡng & ngân sách')).toBeTruthy();
    expect(screen.queryByText('Chỉ số dinh dưỡng hôm nay')).toBeNull();
    expect(screen.queryByText(/18\/11\/2026/)).toBeNull();
    const visibleWeek = within(screen.getByTestId('diary-week-page-current'));
    expect(visibleWeek.getByLabelText(/Chọn .*18 tháng 11/).props.accessibilityState.selected).toBe(true);
    const fiberTile = screen.getByTestId('diary-fiber-tile');
    expect(within(fiberTile).getByText('Chất xơ')).toBeTruthy();
    expect(within(fiberTile).getByText(/0\.5/)).toBeTruthy();
    const budgetTile = screen.getByTestId('diary-budget-tile');
    expect(within(budgetTile).getByText('Ngân sách')).toBeTruthy();
    expect(within(budgetTile).getByText(/45\.000 \/ 100\.000 ₫/)).toBeTruthy();
  } finally {
    delete api.getMyPersonalization;
  }
});

test('snaps the horizontal week pager to the current week once content size settles on Android', async () => {
  const screen = renderDiary();
  const pager = screen.getByTestId('diary-week-strip');
  const scrollTo = jest.fn();
  pager.instance = { ...(pager.instance || {}), scrollTo };
  await act(async () => {
    fireEvent(pager, 'layout', { nativeEvent: { layout: { width: 328, height: 72 } } });
    fireEvent(pager, 'contentSizeChange', 656, 72);
    await Promise.resolve();
  });
  expect(pager.props.contentOffset).toEqual({ x: 328, y: 0 });
});

test('uses Home meal icons with matching left border colors and scales bars to 90% at max with report colors', async () => {
  const { StyleSheet } = require('react-native');
  const { colors } = require('../../theme/tokens');
  const pricedEntry = {
    ...savedEntry,
    mealType: 'LUNCH',
    consumedAt: '2026-11-18T12:15:00.000Z',
    foodPriceVnd: 100000,
    nutrients: { energyKcal: 1800, proteinG: 60, fatG: 80, carbohydrateG: 200, fiberG: 10 },
  };
  api.getMyMealEntries.mockResolvedValue({ items: [pricedEntry], hasEntries: true, totals: pricedEntry.nutrients });
  api.getMyPersonalization = jest.fn().mockResolvedValue({ preferences: { monthlyBudgetVnd: 3000000 } });
  const profile = {
    mode: 'patient',
    medicalLimitsConfirmed: true,
    hardLimits: {
      energyKcal: { min: 1500, max: 2000 },
      proteinG: { min: 40, max: 60 },
      fatG: { min: 30, max: 70 },
    },
  };
  try {
    const screen = render(<DiaryScreen initialDate="2026-11-18" profile={profile} />);
    await screen.findByText('Cơm trắng');

    const lunchCard = screen.getByTestId('diary-meal-card-lunch');
    expect(StyleSheet.flatten(lunchCard.props.style).borderLeftColor).toBe('#FDBE0F');
    expect(screen.getByTestId('diary-meal-icon-lunch').findByProps({ testID: 'home-meal-svg-lunch' })).toBeTruthy();

    const proteinFill = StyleSheet.flatten(screen.getByTestId('diary-macro-fill-proteinG').props.style);
    expect(proteinFill).toMatchObject({ width: '90%', backgroundColor: '#56C1F5' });

    const fatFill = StyleSheet.flatten(screen.getByTestId('diary-macro-fill-fatG').props.style);
    expect(fatFill.backgroundColor).toBe(colors.warningChart);

    const energyFill = StyleSheet.flatten(screen.getByTestId('diary-energy-fill').props.style);
    expect(energyFill).toMatchObject({ width: '81%', backgroundColor: '#56C1F5' });

    const budgetFill = StyleSheet.flatten(screen.getByTestId('diary-budget-fill').props.style);
    expect(budgetFill).toMatchObject({ width: '90%', backgroundColor: '#56C1F5' });
  } finally {
    delete api.getMyPersonalization;
  }
});

test('shows Hôm nay chip between Tất cả and Cơm & Tinh bột and lists today planned dishes for quick logging', async () => {
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const weeklyMenus = {
    [todayKey]: {
      status: 'feasible',
      planFeasible: true,
      plan: [
        {
          slot: 'Bữa sáng',
          name: 'Xôi lạp xưởng',
          portions: [
            {
              foodId: 'vietnam-nin:xoi-1',
              food: 'Xôi lạp xưởng',
              grams: 333,
              nutrients: { energyKcal: 657, proteinG: 18, carbohydrateG: 80, fatG: 26 },
            },
          ],
        },
        {
          slot: 'Bữa trưa',
          name: 'Cơm tẻ · Rau giền luộc',
          portions: [
            {
              foodId: 'vietnam-nin:com-1',
              food: 'Cơm tẻ miệng bát',
              grams: 80,
              nutrients: { energyKcal: 117, proteinG: 2.5, carbohydrateG: 26, fatG: 0.3 },
            },
            {
              foodId: 'vietnam-nin:rau-1',
              food: 'Rau giền luộc',
              grams: 200,
              nutrients: { energyKcal: 42, proteinG: 3.1, carbohydrateG: 6.2, fatG: 0.5 },
            },
          ],
        },
      ],
    },
  };

  const homeCookedMeals = {
    [todayKey]: {
      'Bữa sáng': false,
      'Bữa trưa': true,
    },
  };

  const screen = render(<DiaryScreen weeklyMenus={weeklyMenus} homeCookedMeals={homeCookedMeals} />);
  await screen.findByText('Nhật ký bữa ăn');
  await press(screen, 'Thêm món ăn');

  const categoryButtons = ['Tất cả', 'Hôm nay', 'Cơm & Tinh bột'].map(label => screen.getByRole('button', { name: label }));
  expect(categoryButtons).toHaveLength(3);

  await press(screen, 'Hôm nay');
  expect(screen.getByText('Xôi lạp xưởng')).toBeTruthy();
  expect(screen.getByText('Bữa sáng · 657 kcal · 333 g')).toBeTruthy();
  expect(screen.getByText('Cơm tẻ miệng bát')).toBeTruthy();
  expect(screen.getByText('Rau giền luộc')).toBeTruthy();

  await press(screen, 'Xôi lạp xưởng');
  await press(screen, 'Cơm tẻ miệng bát');
  await press(screen, 'Xem khẩu phần (2)');
  expect(screen.getByDisplayValue('333')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Sáng' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByRole('button', { name: 'Ăn ngoài' }).props.accessibilityState.selected).toBe(true);

  await press(screen, 'Xác nhận thêm vào bữa');
  await waitFor(() => expect(api.createMyMealEntry).toHaveBeenCalledTimes(1));
  expect(api.createMyMealEntry.mock.calls[0][0].mealType).toBe('BREAKFAST');
  expect(api.createMyMealEntry.mock.calls[0][0].mealSource).toBe('eat_out');
  expect(screen.getByDisplayValue('80')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Trưa' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByRole('button', { name: 'Tự nấu' }).props.accessibilityState.selected).toBe(true);

  await press(screen, 'Xác nhận thêm vào bữa');
  await waitFor(() => expect(api.createMyMealEntry).toHaveBeenCalledTimes(2));
  expect(api.createMyMealEntry.mock.calls[1][0].mealType).toBe('LUNCH');
  expect(api.createMyMealEntry.mock.calls[1][0].mealSource).toBe('home_cooked');
});

test('loads today planned dishes from api.getMyMealPlans when weeklyMenus is not passed', async () => {
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  api.getMyMealPlans = jest.fn().mockResolvedValue({
    items: [
      {
        id: 'saved-1',
        plan: {
          status: 'feasible',
          planFeasible: true,
          metadata: { scheduledDate: todayKey },
          plan: [
            {
              slot: 'Bữa tối',
              name: 'Canh cua rau đay',
              portions: [
                {
                  foodId: 'vietnam-nin:canh-1',
                  food: 'Canh cua rau đay',
                  grams: 250,
                  nutrients: { energyKcal: 95, proteinG: 6, carbohydrateG: 8, fatG: 4 },
                },
              ],
            },
          ],
        },
      },
    ],
  });

  try {
    const screen = render(<DiaryScreen />);
    await screen.findByText('Nhật ký bữa ăn');
    await press(screen, 'Thêm món ăn');
    await press(screen, 'Hôm nay');

    await waitFor(() => expect(screen.getByText('Canh cua rau đay')).toBeTruthy());
    expect(screen.getByText('Bữa tối · 95 kcal · 250 g')).toBeTruthy();
  } finally {
    delete api.getMyMealPlans;
  }
});
