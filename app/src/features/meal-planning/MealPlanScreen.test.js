
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import MealPlanScreen from './MealPlanScreen';
import { api } from '../../services/api';
import { dateInWeek, getWeekDates, weekdayIndex, toDateKey } from './menu-week-model.cjs';

jest.mock('../../services/api', () => ({
  api: {
    createMyMealPlan: jest.fn(),
    getMyMealPlans: jest.fn(),
    getMyPersonalization: jest.fn(),
  },
}));

const profile = { mode: 'healthy', allergies: [], redFlags: [] };
const generatedPlan = {
  contractVersion: 1,
  status: 'feasible',
  planFeasible: true,
  plan: [
    {
      id: 'breakfast',
      slot: 'Bữa sáng',
      name: 'Cơm trứng và bắp cải',
      instructions: ['Dùng cơm đã nấu chín.'],
      portions: [{ foodId: 'rice-steamed', food: 'Cơm trắng', grams: 100 }],
      nutrients: { energyKcal: 130, proteinG: 2.7, carbohydrateG: 28.2, fatG: 0.3, fiberG: 1.2 },
    },
    {
      id: 'lunch',
      slot: 'Bữa trưa',
      name: 'Tô salad',
      instructions: ['Trộn các nguyên liệu vừa đủ cho một phần ăn.'],
      portions: [{ foodId: 'tomato', food: 'Cà chua', grams: 80 }],
      nutrients: { energyKcal: 300, proteinG: 10, carbohydrateG: 45, fatG: 8, fiberG: 4.3 },
    },
  ],
  dailyTotals: { energyKcal: 430, proteinG: 12.7, carbohydrateG: 73.2, fatG: 8.3, fiberG: 5.5 },
  limitations: ['Gợi ý demo; không phải tư vấn điều trị.'],
  metadata: { catalogVersion: 'catalog-1', algorithmVersion: 'meal-planner-v2' },
};
const persistedPlan = {
  ...generatedPlan,
  savedPlan: { id: 'saved-plan-1', createdAt: '2026-11-24T00:00:00.000Z', catalogVersion: 'synthetic-test-v1' },
};

beforeEach(() => {
  jest.clearAllMocks();
  api.getMyMealPlans.mockResolvedValue({ items: [] });
  api.getMyPersonalization.mockResolvedValue({ preferences: { monthlyBudgetVnd: null } });
});

afterEach(() => {
  jest.useRealTimers();
});

async function pressButton(screen, label) {
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: label }));
    await Promise.resolve();
  });
}

test('matches the meal reference and opens the food detail layout', async () => {
  const screen = render(<MealPlanScreen profile={profile} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  expect(screen.getByRole('header', { name: 'Thực Đơn' })).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Thực Đơn' }).props.style).toEqual(expect.objectContaining({
    flex: 1,
    minWidth: 0,
    textAlign: 'center',
  }));
  const weekdayStrip = screen.getByTestId('weekday-strip');
  expect(weekdayStrip.props.style).toEqual(expect.objectContaining({ flexDirection: 'row', width: '100%' }));
  expect(weekdayStrip.props.children).toHaveLength(7);
  expect(weekdayStrip.props.children[0].props.style).toEqual(expect.arrayContaining([
    expect.objectContaining({ flex: 1 }),
  ]));
  expect(screen.getByRole('button', { name: 'Tuần này' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByText('Trứng và bánh mì')).toBeTruthy();
  expect(screen.getByText('Tô salad')).toBeTruthy();
  expect(screen.getByText('Calories Tracker')).toBeTruthy();
  expect(screen.getByText('Macronutrient tracking')).toBeTruthy();
  expect(screen.getByText('Protein')).toBeTruthy();
  expect(screen.getByText('43 g')).toBeTruthy();
  expect(screen.getByText('Lipid')).toBeTruthy();
  expect(screen.getByText('41 g')).toBeTruthy();
  expect(screen.getByText('Chất xơ')).toBeTruthy();
  expect(screen.getByText('5 g')).toBeTruthy();
  expect(screen.getByText('Glucid')).toBeTruthy();
  expect(screen.getByText('115 g')).toBeTruthy();
  expect(screen.queryByText('Thực đơn mẫu minh họa')).toBeNull();
  expect(screen.queryByText(/Các thanh chỉ dùng mốc/)).toBeNull();
  expect(screen.queryByText(/Số liệu minh họa,/)).toBeNull();
  expect(screen.queryByText(/Thông tin dinh dưỡng chỉ mang tính tham khảo/)).toBeNull();

  fireEvent.press(screen.getByRole('button', { name: 'Xem công thức Trứng và bánh mì' }));
  expect(screen.getByRole('header', { name: 'FOOD' })).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Nguyên liệu' })).toBeTruthy();
  expect(screen.getByText('Trứng gà')).toBeTruthy();
  expect(screen.getByText('Bánh mì')).toBeTruthy();
  expect(screen.getByText('Cà chua')).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Mô tả chi tiết' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại lịch ăn' }));
  expect(screen.getByRole('header', { name: 'Thực Đơn' })).toBeTruthy();
});

test('shows the saved hospital diet code as a read-only profile reference', async () => {
  const screen = render(<MealPlanScreen profile={{ ...profile, hospitalDietCode: 'DD01-X' }} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(screen.getByText(/Mã tham khảo hồ sơ: DD01-X/)).toBeTruthy();
});

test('switches between the current and next week while preserving the weekday', async () => {
  const today = new Date();
  const nextDate = dateInWeek(today, 'next', weekdayIndex(today));
  const onWeeklyMenusChange = jest.fn();
  const screen = render(<MealPlanScreen onWeeklyMenusChange={onWeeklyMenusChange} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  const nextWeekKeys = getWeekDates(today, 'next').map(toDateKey);
  await waitFor(() => {
    expect(onWeeklyMenusChange.mock.calls.some(([menus]) =>
      nextWeekKeys.every(key => Array.isArray(menus?.[key]?.plan) && menus[key].plan.length > 0),
    )).toBe(true);
  });

  fireEvent.press(screen.getByRole('button', { name: 'Tuần sau' }));
  expect(screen.getByRole('button', { name: 'Tuần sau' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByRole('button', { name: 'Tuần này' }).props.accessibilityState.selected).toBe(false);
  expect(screen.getByText('TUẦN SAU')).toBeTruthy();
  expect(screen.getByText('Trứng và bánh mì')).toBeTruthy();
  expect(screen.queryByText('Thực đơn mẫu minh họa')).toBeNull();
  expect(screen.queryByText('Chưa có thực đơn cho ngày này')).toBeNull();
  expect(screen.queryByText('Tạo thực đơn')).toBeNull();
  expect(api.createMyMealPlan).not.toHaveBeenCalled();

  for (const date of getWeekDates(today, 'next')) {
    const accessibleDate = date.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' });
    fireEvent.press(screen.getByRole('button', { name: accessibleDate }));
    expect(screen.getByRole('button', { name: 'Xem công thức Trứng và bánh mì' })).toBeTruthy();
  }

  fireEvent.press(screen.getByRole('button', {
    name: nextDate.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }),
  }));
  const selectedDay = screen.getAllByRole('button').find(button =>
    button.props.accessibilityState?.selected
    && button.props.accessibilityLabel?.includes(String(nextDate.getDate()))
    && button.props.accessibilityLabel?.includes('tháng'));
  expect(selectedDay).toBeTruthy();

  fireEvent.press(screen.getByRole('button', { name: 'Tuần này' }));
  expect(screen.getByText('TUẦN NÀY')).toBeTruthy();
  expect(screen.getByText('Trứng và bánh mì')).toBeTruthy();
});

test('keeps a past current-week menu readable and disables editing', () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 11, 2, 12));
  const pastDate = new Date(2026, 11, 1);
  const pastKey = toDateKey(pastDate);
  const pastLabel = pastDate.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }) + ', đã qua, chỉ xem';
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={{ [pastKey]: generatedPlan }} />);

  fireEvent.press(screen.getByRole('button', { name: pastLabel }));

  expect(screen.getByText('Ngày đã qua — chỉ xem, không thể chỉnh sửa thực đơn.')).toBeTruthy();
  expect(screen.getByText('Cơm trứng và bắp cải')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }).props.accessibilityState.disabled).toBe(true);
  expect(screen.queryByRole('checkbox')).toBeNull();
});

test('normal menu actions enter an edit mode with meal checkboxes, counted deletion and grocery navigation', async () => {
  const onWeeklyMenusChange = jest.fn();
  const onOpenGrocery = jest.fn();
  const screen = render(
    <MealPlanScreen profile={profile} initialPlan={generatedPlan} onWeeklyMenusChange={onWeeklyMenusChange} onOpenGrocery={onOpenGrocery} />,
  );

  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Đi chợ' }));
  expect(onOpenGrocery).toHaveBeenCalledTimes(1);

  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));
  expect(screen.getByRole('button', { name: 'Quay lại, hủy thay đổi' })).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Cơm trứng và bắp cải' }).props.accessibilityState.checked).toBe(false);
  expect(screen.getByRole('button', { name: 'Xóa (0)' }).props.accessibilityState.disabled).toBe(true);
  expect(screen.getByRole('button', { name: 'Xác nhận thực đơn' })).toBeTruthy();
  expect(screen.getByTestId('edit-actions').props.children.map(button => button.props.accessibilityLabel)).toEqual([
    'Quay lại, hủy thay đổi', 'Xóa (0)', 'Xác nhận thực đơn',
  ]);

  fireEvent.press(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Cơm trứng và bắp cải' }));
  expect(screen.getByRole('button', { name: 'Xóa (1)' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Xóa (1)' }));
  expect(screen.getByRole('header', { name: 'Xóa món khỏi thực đơn?' })).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: 'Bữa sáng · Cơm trứng và bắp cải' }).props.accessibilityState.checked).toBe(true);
  expect(screen.getByRole('checkbox', { name: 'Bữa trưa · Tô salad' })).toBeTruthy();
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Xóa 1 món đã chọn' }));
  });

  expect(screen.getByRole('button', { name: 'Xem công thức Yến mạch chuối' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Xem công thức Cơm trứng và bắp cải' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Xem công thức Tô salad' })).toBeTruthy();
  expect(screen.getAllByText('300 kcal').length).toBeGreaterThan(0);
  expect(screen.getByRole('button', { name: 'Quay lại, hủy thay đổi' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Xác nhận thực đơn' }));
  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' })).toBeTruthy();
  await waitFor(() => expect(onWeeklyMenusChange).toHaveBeenCalled());
});

test('header back remains pressable after entering edit mode', () => {
  const onBack = jest.fn();
  const screen = render(<MealPlanScreen profile={profile} onBack={onBack} />);

  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));

  expect(screen.getByRole('header', { name: 'Thực Đơn' }).props.pointerEvents).toBe('none');
  expect(screen.getByRole('header', { name: 'Thực Đơn' }).props.style.position).not.toBe('absolute');
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại trang chủ' }));

  expect(onBack).toHaveBeenCalledTimes(1);
});

test('back cancels draft deletions without changing the day menu', async () => {
  const onWeeklyMenusChange = jest.fn();
  const screen = render(<MealPlanScreen profile={profile} onWeeklyMenusChange={onWeeklyMenusChange} />);
  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));
  fireEvent.press(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Trứng và bánh mì' }));
  fireEvent.press(screen.getByRole('button', { name: 'Xóa (1)' }));
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Xóa 1 món đã chọn' }));
  });

  expect(screen.getByRole('button', { name: 'Xem công thức Yến mạch chuối' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại, hủy thay đổi' }));
  expect(screen.getByRole('button', { name: 'Xem công thức Trứng và bánh mì' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Xem công thức Yến mạch chuối' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' })).toBeTruthy();
  expect(onWeeklyMenusChange.mock.calls.some(([menus]) =>
    Object.values(menus || {}).some(menu => menu?.plan?.some(meal => meal.id === 'suggestion-breakfast-oatmeal')),
  )).toBe(false);
});

test('suggests a different meal after each deletion and reports when no suitable replacement remains', async () => {
  const screen = render(<MealPlanScreen profile={profile} />);
  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));
  async function deleteBreakfast(name) {
    fireEvent.press(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · ' + name }));
    fireEvent.press(screen.getByRole('button', { name: 'Xóa (1)' }));
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Xóa 1 món đã chọn' }));
    });
  }

  await deleteBreakfast('Trứng và bánh mì');
  expect(screen.getByRole('button', { name: 'Xem công thức Yến mạch chuối' })).toBeTruthy();
  await deleteBreakfast('Yến mạch chuối');
  expect(screen.getByRole('button', { name: 'Xem công thức Sữa chua trái cây' })).toBeTruthy();
  await deleteBreakfast('Sữa chua trái cây');

  expect(screen.getByRole('alert')).toHaveTextContent('Không có thực đơn phù hợp để thay thế món đã chọn. Thực đơn chưa thay đổi.');
  expect(screen.getByRole('button', { name: 'Xem công thức Sữa chua trái cây' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Quay lại, hủy thay đổi' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Xác nhận thực đơn' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại, hủy thay đổi' }));
  expect(screen.queryByText('Tạo thực đơn')).toBeNull();
  expect(screen.queryByText('＋ Tạo')).toBeNull();
  await waitFor(() => expect(api.createMyMealPlan).not.toHaveBeenCalled());
});

test('confirm saves the draft menu to the selected day', async () => {
  const onWeeklyMenusChange = jest.fn();
  const screen = render(<MealPlanScreen profile={profile} onWeeklyMenusChange={onWeeklyMenusChange} />);
  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));
  fireEvent.press(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Trứng và bánh mì' }));
  fireEvent.press(screen.getByRole('button', { name: 'Xóa (1)' }));
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Xóa 1 món đã chọn' }));
  });
  fireEvent.press(screen.getByRole('button', { name: 'Xác nhận thực đơn' }));

  await waitFor(() => expect(onWeeklyMenusChange.mock.calls.some(([menus]) =>
    Object.values(menus || {}).some(menu => menu?.plan?.some(meal => meal.id === 'suggestion-breakfast-oatmeal')),
  )).toBe(true));
  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' })).toBeTruthy();
});

test.each([
  ['allergies', { ...profile, allergies: ['sữa'] }],
  ['patient mode', { ...profile, mode: 'patient' }],
  ['hard limits', { ...profile, hardLimits: { energyKcal: { max: 500 } } }],
])('does not suggest a replacement when %s are not covered by the local candidates', async (_constraint, constrainedProfile) => {
  const screen = render(<MealPlanScreen profile={constrainedProfile} />);
  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));
  fireEvent.press(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Trứng và bánh mì' }));
  fireEvent.press(screen.getByRole('button', { name: 'Xóa (1)' }));
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Xóa 1 món đã chọn' }));
  });

  expect(screen.getByRole('alert')).toHaveTextContent('Không có thực đơn phù hợp để thay thế món đã chọn. Thực đơn chưa thay đổi.');
  expect(screen.getByRole('button', { name: 'Xem công thức Trứng và bánh mì' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Xem công thức Yến mạch chuối' })).toBeNull();
  fireEvent.press(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Trứng và bánh mì' }));
  expect(screen.queryByRole('alert')).toBeNull();
});

test('restores the latest saved plan into today when the screen opens', async () => {
  api.getMyMealPlans.mockResolvedValue({
    items: [{ ...persistedPlan.savedPlan, plan: generatedPlan }],
  });
  const screen = render(<MealPlanScreen profile={profile} />);

  await waitFor(() => expect(screen.getByRole('button', { name: 'Xem công thức Cơm trứng và bắp cải' })).toBeTruthy());
  expect(api.getMyMealPlans).toHaveBeenCalledWith({ limit: 20, offset: 0 });
  expect(screen.queryByText('Thực đơn mẫu minh họa')).toBeNull();
});

test('creates a plan through the API and replaces the local example only after it is saved', async () => {
  const onWeeklyMenusChange = jest.fn();
  api.createMyMealPlan.mockResolvedValue(persistedPlan);
  const screen = render(<MealPlanScreen profile={profile} onWeeklyMenusChange={onWeeklyMenusChange} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Tạo và lưu thực đơn' }).props.accessibilityState.disabled).toBe(false));
  await pressButton(screen, 'Tạo và lưu thực đơn');

  await waitFor(() => expect(screen.getByText('Thực đơn đã được lưu trên máy chủ.')).toBeTruthy());
  expect(screen.getByText('Cơm trứng và bắp cải')).toBeTruthy();
  expect(screen.queryByText(/chưa được tạo hoặc lưu trên máy chủ/)).toBeNull();
  expect(api.createMyMealPlan).toHaveBeenCalledWith(
    { contractVersion: 1, dietaryVariety: 'balanced' },
    expect.stringMatching(/^meal-plan-[a-z0-9]+-[a-z0-9]+$/),
  );
  const todayKey = toDateKey(new Date());
  await waitFor(() => expect(onWeeklyMenusChange.mock.calls.some(([menus]) => menus?.[todayKey]?.savedPlan?.id === 'saved-plan-1')).toBe(true));
});

test('converts the saved monthly budget to a daily plan cap', async () => {
  api.getMyPersonalization.mockResolvedValue({ preferences: { monthlyBudgetVnd: 3100000 } });
  api.createMyMealPlan.mockResolvedValue(persistedPlan);
  const screen = render(<MealPlanScreen profile={profile} />);
  await waitFor(() => expect(screen.getByText(/Ngân sách thực đơn mỗi ngày/)).toBeTruthy());
  await pressButton(screen, 'Tạo và lưu thực đơn');

  await waitFor(() => expect(api.createMyMealPlan).toHaveBeenCalledWith(
    { contractVersion: 1, dietaryVariety: 'balanced', budgetVnd: 100000 },
    expect.any(String),
  ));
});

test('retries plan creation with the same payload and idempotency key after a network error', async () => {
  api.createMyMealPlan.mockRejectedValueOnce(new Error('Mạng bị ngắt.')).mockResolvedValueOnce(persistedPlan);
  const screen = render(<MealPlanScreen profile={profile} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Tạo và lưu thực đơn' }).props.accessibilityState.disabled).toBe(false));
  await pressButton(screen, 'Tạo và lưu thực đơn');
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Mạng bị ngắt.'));
  await pressButton(screen, 'Tạo và lưu thực đơn');

  await waitFor(() => expect(screen.getByText('Thực đơn đã được lưu trên máy chủ.')).toBeTruthy());
  expect(api.createMyMealPlan).toHaveBeenCalledTimes(2);
  expect(api.createMyMealPlan.mock.calls[1]).toEqual(api.createMyMealPlan.mock.calls[0]);
});

test('shows sourced reference prices on generated meals and their recipe details', async () => {
  const planWithReferencePrice = {
    ...persistedPlan,
    plan: [{
      ...persistedPlan.plan[0],
      preparationTimeMinutes: 25,
      referencePriceSummary: { lowVnd: 15000, highVnd: 26000, unit: 'VND', budgetEligible: false },
    }],
  };
  api.createMyMealPlan.mockResolvedValue(planWithReferencePrice);
  const screen = render(<MealPlanScreen profile={profile} />);

  await waitFor(() => expect(screen.getByRole('button', { name: 'Tạo và lưu thực đơn' }).props.accessibilityState.disabled).toBe(false));
  await pressButton(screen, 'Tạo và lưu thực đơn');
  await screen.findByText('Thực đơn đã được lưu trên máy chủ.');
  await waitFor(() => expect(screen.getAllByText(/Ước tính tham khảo: 15\.000–26\.000 ₫/).length).toBeGreaterThan(0));

  const mealName = planWithReferencePrice.plan[0].name;
  fireEvent.press(screen.getByRole('button', { name: `Xem công thức ${mealName}` }));
  expect(screen.getByText(/Ước tính tham khảo: 15\.000–26\.000 ₫/)).toBeTruthy();
});

test('keeps the example labeled when the server cannot produce a source-verified plan', async () => {
  api.createMyMealPlan.mockResolvedValue({
    status: 'unavailable',
    planFeasible: false,
    plan: [],
    unavailability: { code: 'FOOD_SOURCE_UNAVAILABLE', message: 'Nguồn thực phẩm chưa sẵn sàng.' },
  });
  const screen = render(<MealPlanScreen profile={profile} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Tạo và lưu thực đơn' }).props.accessibilityState.disabled).toBe(false));
  await pressButton(screen, 'Tạo và lưu thực đơn');

  expect(screen.getByRole('alert')).toHaveTextContent('Nguồn thực phẩm chưa sẵn sàng.');
  expect(screen.getByText('Thực đơn đang xem chỉ là minh họa trên thiết bị; chưa được tạo hoặc lưu trên máy chủ.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Xem công thức Trứng và bánh mì' })).toBeTruthy();
});

test('renders smart-cropped circular food avatars on meal cards, recipe hero, and ingredients', async () => {
  const imageCrop = { width: 938, height: 533, cx: 0.2562, cy: 0.4286, diameterW: 0.4817, safe: [0, 0.1099, 0.5125, 0.6374] };
  const croppedPlan = {
    ...persistedPlan,
    plan: [{
      id: 'vn-lunch-com-suon',
      slot: 'Bữa trưa',
      name: 'Cơm sườn và rau cải',
      imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/11/screenshot_127.webp',
      imageCrop,
      instructions: ['Dùng nóng.'],
      portions: [{
        foodId: 'vietnam-nin:VPF-000013-420',
        food: 'Cơm sườn',
        grams: 120,
        imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/11/screenshot_127.webp',
        imageCrop,
      }],
      nutrients: { energyKcal: 420, proteinG: 24, carbohydrateG: 48, fatG: 14, fiberG: 3 },
    }],
  };

  const screen = render(<MealPlanScreen profile={profile} initialPlan={croppedPlan} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  const hidden = { includeHiddenElements: true };
  const cardAvatar = screen.getByTestId('meal-avatar-vn-lunch-com-suon', hidden);
  expect(cardAvatar.props.style).toEqual(expect.arrayContaining([
    expect.objectContaining({ width: 112, height: 112, borderRadius: 56 }),
  ]));
  const cardMask = screen.getByTestId('meal-avatar-vn-lunch-com-suon-mask', hidden);
  const cardImage = screen.getByTestId('meal-avatar-vn-lunch-com-suon-image', hidden);
  expect(cardImage.props.source).toEqual({ uri: croppedPlan.plan[0].imageUrl });
  expect(cardMask.props.style).toEqual(expect.arrayContaining([
    expect.objectContaining({ width: expect.any(Number), height: expect.any(Number) }),
  ]));

  fireEvent.press(screen.getByRole('button', { name: 'Xem công thức Cơm sườn và rau cải' }));
  const heroAvatar = screen.getByTestId('recipe-hero-avatar');
  expect(heroAvatar.props.accessibilityLabel).toBe('Hình minh họa Cơm sườn và rau cải');
  expect(screen.getByTestId('recipe-hero-avatar-image').props.source).toEqual({ uri: croppedPlan.plan[0].imageUrl });
  expect(screen.getByTestId('ingredient-avatar-vietnam-nin:VPF-000013-420-image', hidden).props.source).toEqual({ uri: croppedPlan.plan[0].imageUrl });
});

test('adapts heuristic circular crop on image load when imageCrop is omitted and falls back to icon on error', async () => {
  const uncroppedPlan = {
    ...persistedPlan,
    plan: [{
      id: 'meal-wide-fallback',
      slot: 'Bữa tối',
      name: 'Bún cá hải sản',
      imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/10/22/bun_ca_cay_chu_kho.png',
      instructions: ['Dùng nóng.'],
      portions: [{ foodId: 'custom-fish', food: 'Cá', grams: 100 }],
      nutrients: { energyKcal: 380, proteinG: 22, carbohydrateG: 42, fatG: 12, fiberG: 2 },
    }],
  };

  const screen = render(<MealPlanScreen profile={profile} initialPlan={uncroppedPlan} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  const hidden = { includeHiddenElements: true };
  const beforeImage = screen.getByTestId('meal-avatar-meal-wide-fallback-image', hidden);
  const initialWidth = beforeImage.props.style[1].width;

  fireEvent(beforeImage, 'load', { nativeEvent: { source: { width: 938, height: 533 } } });
  const afterWidth = screen.getByTestId('meal-avatar-meal-wide-fallback-image', hidden).props.style[1].width;
  expect(afterWidth).toBeGreaterThan(initialWidth);

  fireEvent(screen.getByTestId('meal-avatar-meal-wide-fallback-image', hidden), 'error');
  expect(screen.queryByTestId('meal-avatar-meal-wide-fallback-image', hidden)).toBeNull();
  expect(screen.getByTestId('meal-avatar-meal-wide-fallback', hidden)).toBeTruthy();
});
