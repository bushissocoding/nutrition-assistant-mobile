
import React from 'react';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import MealPlanScreen from './MealPlanScreen';
import { formatIngredientAmount } from './meal-display.cjs';
import { api } from '../../services/api';
import { dateInWeek, getMaximumVisibleWeekOffset, getWeekDates, weekdayIndex, toDateKey } from './menu-week-model.cjs';

jest.mock('../../services/api', () => ({
  api: {
    createMyMealPlan: jest.fn(),
    createMyMealPlanWeek: jest.fn(),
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
  goals: {
    energyKcal: { min: 1500, max: 2000 },
    proteinG: { min: 50, max: 100 },
    carbohydrateG: { min: 200, max: 300 },
    fatG: { min: 40, max: 80 },
    fiberG: { min: 20, max: 35 },
  },
  limitations: ['Gợi ý demo; không phải tư vấn điều trị.'],
  metadata: {
    catalogVersion: 'catalog-1',
    algorithmVersion: 'meal-planner-milp-v25',
    personalizationFingerprint: '{"dietaryVariety":"balanced","includeSnack":false,"specialDiets":[],"avoidedIngredients":[]}',
  },
};
const persistedPlan = {
  ...generatedPlan,
  savedPlan: { id: 'saved-plan-1', createdAt: '2026-11-24T00:00:00.000Z', catalogVersion: 'synthetic-test-v1' },
};

function savedPlanForDate(date) {
  return {
    ...generatedPlan,
    plan: [
      ...generatedPlan.plan.map((meal, index) => ({
        ...meal,
        id: `${date}-meal-${index}`,
        name: `${meal.name} ${date}`,
        portions: [{ foodId: `food-${date}-${index}`, food: `Thực phẩm ${date} ${index}`, grams: 100 }],
      })),
      {
        id: `${date}-dinner`,
        slot: 'Bữa tối',
        name: `Bữa tối ${date}`,
        portions: [{ foodId: `food-${date}-dinner`, food: `Thực phẩm tối ${date}`, grams: 100 }],
        nutrients: { energyKcal: 200, proteinG: 10, carbohydrateG: 20, fatG: 5, fiberG: 3 },
      },
    ],
    metadata: {
      ...generatedPlan.metadata,
      scheduledDate: date,
      excludedMealSignatures: [{ slot: 'Bữa sáng', foodIds: [`food-${date}-0`] }],
    },
    savedPlan: { id: `saved-${date}`, createdAt: '2026-12-01T00:00:00.000Z', catalogVersion: 'catalog-1' },
  };
}

function savedWeekResponse(mode = 'next') {
  const dates = getWeekDates(new Date(), mode).map(toDateKey);
  return {
    status: 'feasible',
    planFeasible: true,
    weekStart: dates[0],
    days: dates.map(date => ({ date, ...savedPlanForDate(date) })),
  };
}

function savedWeekResponseStartingAt(weekStart) {
  const [year, month, day] = weekStart.split('-').map(Number);
  const start = new Date(year, month - 1, day);
  const dates = Array.from({ length: 7 }, (_value, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return toDateKey(date);
  });
  return {
    status: 'feasible',
    planFeasible: true,
    weekStart,
    days: dates.map(date => ({ date, ...savedPlanForDate(date) })),
  };
}

function savedWeekMenus(mode = 'current', overrides = {}) {
  const menus = Object.fromEntries(getWeekDates(new Date(), mode).map(date => {
    const key = toDateKey(date);
    return [key, savedPlanForDate(key)];
  }));
  return { ...menus, ...overrides };
}

function replacementPlanForDate(date) {
  const replacement = savedPlanForDate(date);
  return {
    ...replacement,
    savedPlan: { ...replacement.savedPlan, id: `replanned-${date}` },
    plan: replacement.plan.map((meal, index) => ({
      ...meal,
      id: `replanned-meal-${index}`,
      name: `Món mới ${index + 1}`,
      portions: [{ foodId: `replacement-food-${date}-${index}`, food: `Nguyên liệu mới ${index + 1}`, grams: 90 }],
    })),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  api.getMyMealPlans.mockResolvedValue({ items: [] });
  api.createMyMealPlanWeek.mockImplementation(async payload => savedWeekResponseStartingAt(payload.weekStart));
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

async function waitForMenuEditing(screen) {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }).props.accessibilityState.disabled).toBe(false));
}

function expandMeal(screen, slot = 'Bữa sáng') {
  fireEvent.press(screen.getByTestId(`accordion-toggle-${slot}`));
}

test('matches the meal reference and opens the food detail layout', async () => {
  api.createMyMealPlanWeek.mockResolvedValueOnce({
    status: 'unavailable',
    planFeasible: false,
    plan: [],
    unavailability: { code: 'FOOD_SOURCE_UNAVAILABLE', message: 'Nguồn thực phẩm chưa sẵn sàng.' },
  });
  const screen = render(<MealPlanScreen profile={profile} />);
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Nguồn thực phẩm chưa sẵn sàng.'));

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
  expect(screen.getByText('TUẦN NÀY')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Tuần trước' }).props.accessibilityState.disabled).toBe(true);
  expandMeal(screen, 'Bữa sáng');
  expandMeal(screen, 'Bữa trưa');
  expect(screen.getByText('Trứng gà')).toBeTruthy();
  expect(screen.getByText('Bánh mì')).toBeTruthy();
  expect(screen.getByText('Cà chua')).toBeTruthy();
  expect(screen.getByText('Tô salad')).toBeTruthy();
  expect(screen.getByText('Tổng trong ngày (ước tính)')).toBeTruthy();
  expect(screen.getByText('Dưỡng chất chính')).toBeTruthy();
  expect(screen.getByText('Chất đạm (Protein)')).toBeTruthy();
  expect(screen.getByText('43 g')).toBeTruthy();
  expect(screen.getByText('Chất béo (Lipid)')).toBeTruthy();
  expect(screen.getByText('41 g')).toBeTruthy();
  expect(screen.getByText('Chất xơ')).toBeTruthy();
  expect(screen.getByText('5 g')).toBeTruthy();
  expect(screen.getByText('Tinh bột (Glucid)')).toBeTruthy();
  expect(screen.getByText('115 g')).toBeTruthy();
  expect(screen.queryByText('Thực đơn mẫu minh họa')).toBeNull();
  expect(screen.queryByText(/Các thanh chỉ dùng mốc/)).toBeNull();
  expect(screen.queryByText(/Số liệu minh họa,/)).toBeNull();
  expect(screen.queryByText(/Thông tin dinh dưỡng chỉ mang tính tham khảo/)).toBeNull();

  fireEvent.press(screen.getByRole('button', { name: 'Xem công thức Trứng gà' }));
  expect(screen.getByRole('header', { name: 'Chi tiết món ăn' })).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Nguyên liệu' })).toBeTruthy();
  expect(screen.getAllByText('Trứng gà').length).toBeGreaterThan(0);
  expect(screen.getByRole('header', { name: 'Hướng dẫn nấu' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại lịch ăn' }));
  expect(screen.getByRole('header', { name: 'Thực Đơn' })).toBeTruthy();
});

test('shows every meal in a vertical list with Vietnamese labels and short kitchen amounts', async () => {
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={savedWeekMenus()} />);
  expect(screen.getByTestId('meal-list')).toBeTruthy();
  expect(screen.queryByLabelText('Tiến độ danh sách món ăn')).toBeNull();
  expect(screen.queryByText(/Calories/)).toBeNull();
  expect(screen.queryByText(/\bTime\b/)).toBeNull();
  expect(formatIngredientAmount(13.152, 'g')).toBe('13 g');
  expect(formatIngredientAmount(0.175, 'g')).toBe('dưới 1 g');
  expect(formatIngredientAmount(1.4, 'g')).toBe('1 g');
  expect(screen.queryByText(/Các mốc so sánh|Mã tham khảo hồ sơ|Giá ước tính dùng|Trong khoảng tham khảo|Dưới khoảng tham khảo/)).toBeNull();
});

test('displays each dish separately within its meal section with portion mass', () => {
  const todayKey = toDateKey(new Date());
  const menu = savedPlanForDate(todayKey);
  menu.plan = menu.plan.map((meal, index) => index === 0 ? {
    ...meal,
    name: 'Cơm nắm · Đậu đũa',
    portions: [
      { foodId: 'rice-ball', food: 'Cơm nắm', grams: 195, portionMode: 'fixed' },
      { foodId: 'long-bean', food: 'Đậu đũa', grams: 100, portionMode: 'scalable' },
    ],
  } : meal);
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={savedWeekMenus('current', { [todayKey]: menu })} />);

  expandMeal(screen, 'Bữa sáng');
  expect(screen.getByRole('button', { name: 'Xem công thức Cơm nắm' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Xem công thức Đậu đũa' })).toBeTruthy();
  expect(screen.getByText('Khẩu phần 195 g')).toBeTruthy();
  expect(screen.getAllByText('Khẩu phần 100 g').length).toBeGreaterThan(0);
});

test('renders 3-4 meal accordion sections collapsed by default and reveals energy, time, price, and cooking mode when expanded', async () => {
  const onHomeCookedMealsChange = jest.fn();
  const todayKey = toDateKey(new Date());
  const screen = render(
    <MealPlanScreen
      profile={profile}
      weeklyMenus={savedWeekMenus()}
      onHomeCookedMealsChange={onHomeCookedMealsChange}
    />,
  );
  await waitFor(() => expect(screen.getByTestId('accordion-toggle-Bữa sáng')).toBeTruthy());
  expect(screen.getByTestId('accordion-toggle-Bữa trưa')).toBeTruthy();
  expect(screen.getByTestId('accordion-toggle-Bữa tối')).toBeTruthy();
  expect(screen.queryByTestId('accordion-toggle-Bữa phụ')).toBeNull();

  // Collapsed by default: cooking mode and meal-level facts are hidden
  expect(screen.queryByLabelText('Ăn ngoài Bữa sáng')).toBeNull();
  expect(screen.queryByLabelText('Tự nấu Bữa sáng')).toBeNull();

  expandMeal(screen, 'Bữa sáng');
  expect(screen.getByLabelText('Ăn ngoài Bữa sáng').props.accessibilityState.selected).toBe(true);
  expect(screen.getByLabelText('Tự nấu Bữa sáng').props.accessibilityState.selected).toBe(false);

  fireEvent.press(screen.getByLabelText('Tự nấu Bữa sáng'));
  expect(onHomeCookedMealsChange).toHaveBeenCalledWith({
    [todayKey]: { 'Bữa sáng': true },
  });
});

test('explains that fish preference is separate from shellfish preferences', async () => {
  api.getMyPersonalization.mockResolvedValueOnce({ preferences: { monthlyBudgetVnd: null, avoidedIngredients: ['fish'] } });
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={savedWeekMenus()} />);

  await waitFor(() => expect(screen.getByText(/Lọc “Cá” chỉ áp dụng nhóm cá/)).toBeTruthy());
  expect(screen.getByText(/tôm\/cua là giáp xác, ốc\/hến\/ngao là nhuyễn thể/)).toBeTruthy();
  expect(screen.getByText(/không xác nhận an toàn dị ứng/)).toBeTruthy();
});

test('hides unverified cooking text and internal record IDs from recipe details', async () => {
  const todayKey = toDateKey(new Date());
  const menu = savedPlanForDate(todayKey);
  menu.plan = [{ ...menu.plan[0], name: 'Ngô chiên', cookingInstructionsVerified: false,
    instructions: ['Ngô chiên: cho sầu riêng vào chảo.'],
    portions: [{ foodId: 'corn', food: 'Ngô chiên', grams: 140, recipeIngredientReviewStatus: 'source-image-ocr-demo-estimate', recipeIngredients: [
      { foodId: 'butter', name: 'Bơ', amount: 0.175, unit: 'g', source: { recordId: 'recipe-demo-1' } },
    ] }],
  }];
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={savedWeekMenus('current', { [todayKey]: menu })} />);
  expandMeal(screen, 'Bữa sáng');
  fireEvent.press(screen.getByRole('button', { name: 'Xem công thức Ngô chiên' }));
  expect(screen.getByRole('header', { name: 'Chi tiết món ăn' })).toBeTruthy();
  expect(screen.queryByText(/cho sầu riêng vào chảo/)).toBeNull();
  expect(screen.getByText(/Chưa có bước nấu đã được xác minh/)).toBeTruthy();
  expect(screen.queryByText(/Nguyên liệu chưa được xác minh/)).toBeNull();
  expect(screen.queryByText(/Khối lượng nguyên liệu/)).toBeNull();
  expect(screen.queryByText(/recipe-demo-1/)).toBeNull();
  expect(screen.getByText('dưới 1 g')).toBeTruthy();
});

test('labels generated cooking steps and time as estimates', () => {
  const todayKey = toDateKey(new Date());
  const menu = savedPlanForDate(todayKey);
  menu.plan = [{
    ...menu.plan[0],
    name: 'Rau cải chíp xào nấm',
    cookingInstructionsVerified: false,
    cookingInstructionBasis: 'generated-reference',
    preparationTimeMinutes: 20,
    preparationTimeEstimate: { status: 'estimated', confidence: 'low' },
    instructions: ['Gợi ý tham khảo: Rau cải chíp xào nấm: sơ chế rau và nấm rồi xào chín.'],
    portions: [{
      foodId: 'bok-choy-mushroom', food: 'Rau cải chíp xào nấm', grams: 150, portionMode: 'scalable',
      recipeIngredientReviewStatus: 'unverified',
      recipeIngredients: [{ foodId: 'bok-choy', name: 'Cải chíp', amount: 100, unit: 'g' }, { foodId: 'mushroom', name: 'Nấm', amount: 50, unit: 'g' }],
    }],
  }];
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={savedWeekMenus('current', { [todayKey]: menu })} />);

  expandMeal(screen, 'Bữa sáng');
  expect(screen.getByText('Thời gian ~20 phút')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Xem công thức Rau cải chíp xào nấm' }));
  expect(screen.getByRole('header', { name: 'Cách làm tham khảo' })).toBeTruthy();
  expect(screen.queryByText('Khẩu phần 150 g')).toBeNull();
  expect(within(screen.getByTestId('recipe-facts')).getAllByText(/Năng lượng|Thời gian|Giá tham khảo/).map(node => [].concat(node.props.children).join(''))).toEqual([
    'Năng lượng 130 kcal',
    'Thời gian ~20 phút',
    'Giá tham khảo —',
  ]);
  expect(screen.queryByText(/chưa được xác minh hoặc thử nghiệm/)).toBeNull();
  expect(screen.queryByText(/Gợi ý tham khảo: Rau cải chíp xào nấm/)).toBeNull();
  expect(screen.queryByText(/^1\.\s/)).toBeNull();
  expect(screen.getByText('Sơ chế rau và nấm rồi xào chín.')).toBeTruthy();
});

test('shows fixed prepared meals as ready to serve without an invented cooking time', () => {
  const todayKey = toDateKey(new Date());
  const menu = savedPlanForDate(todayKey);
  menu.plan = [{
    ...menu.plan[0],
    name: 'Cơm sườn',
    cookingInstructionsVerified: false,
    cookingInstructionBasis: 'prepared-serving',
    preparationTimeMinutes: null,
    instructions: [],
    portions: [{ foodId: 'pork-rice', food: 'Cơm sườn', grams: 415, portionMode: 'fixed' }],
  }];
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={savedWeekMenus('current', { [todayKey]: menu })} />);

  expandMeal(screen, 'Bữa sáng');
  expect(screen.queryByText(/Thời gian/)).toBeNull();
  expect(screen.getByText('Khẩu phần 415 g')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Xem công thức Cơm sườn' }));
  expect(screen.getByRole('header', { name: 'Cách dùng khẩu phần' })).toBeTruthy();
  expect(within(screen.getByTestId('recipe-facts')).getAllByText(/Năng lượng|Thời gian|Giá tham khảo/).map(node => [].concat(node.props.children).join(''))).toEqual([
    'Năng lượng 130 kcal',
    'Thời gian —',
    'Giá tham khảo —',
  ]);
  expect(screen.getByText(/Dùng theo khẩu phần đã ghi; không chia nhỏ/)).toBeTruthy();
});

test('does not call a food without recipe ingredients a draft recipe', () => {
  const todayKey = toDateKey(new Date());
  const menu = savedPlanForDate(todayKey);
  const mealName = menu.plan[0].name;
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={savedWeekMenus('current', { [todayKey]: menu })} />);

  expandMeal(screen, 'Bữa sáng');
  fireEvent.press(screen.getByRole('button', { name: 'Xem công thức ' + mealName }));

  expect(screen.queryByText(/Nguyên liệu là bản nháp/)).toBeNull();
});

test('hides the hospital diet code notice and scales progress bars to 90% at the diet maximum', async () => {
  const todayKey = toDateKey(new Date());
  const maxPlan = {
    ...savedPlanForDate(todayKey),
    dailyTotals: { energyKcal: 2000, proteinG: 100, carbohydrateG: 150, fatG: 80, fiberG: 35 },
  };
  const screen = render(<MealPlanScreen profile={{ ...profile, hospitalDietCode: 'DD01-X' }} weeklyMenus={savedWeekMenus('current', { [todayKey]: maxPlan })} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  expect(screen.queryByText(/Mã tham khảo hồ sơ/)).toBeNull();
  expect(screen.getByTestId('metric-fill-energyKcal').props.style).toEqual(expect.arrayContaining([
    expect.objectContaining({ width: '90%' }),
  ]));
  expect(screen.getByTestId('metric-fill-proteinG').props.style).toEqual(expect.arrayContaining([
    expect.objectContaining({ width: '90%' }),
  ]));
  expect(screen.getByTestId('metric-fill-carbohydrateG').props.style).toEqual(expect.arrayContaining([
    expect.objectContaining({ width: '45%' }),
  ]));
});

test('renders the meal list above the daily nutrition tracker and centers the header title', () => {
  const todayKey = toDateKey(new Date());
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={savedWeekMenus('current', { [todayKey]: savedPlanForDate(todayKey) })} />);
  const tree = JSON.stringify(screen.toJSON());

  expect(tree.indexOf('"testID":"meal-list"')).toBeLessThan(tree.indexOf('"testID":"nutrition-tracker"'));
  expect(screen.getByTestId('screen-header-left-spacer').props.style || screen.getByRole('header', { name: 'Thực Đơn' })).toBeTruthy();
});

test('switches between generated weeks while preserving the weekday', async () => {
  const today = new Date();
  const nextDate = dateInWeek(today, 'next', weekdayIndex(today));
  const onWeeklyMenusChange = jest.fn();
  const generatedWeeks = Array.from({ length: getMaximumVisibleWeekOffset(today) + 1 }, (_value, offset) => savedWeekResponse(offset));
  api.createMyMealPlanWeek.mockImplementation(async () => generatedWeeks.shift());
  const screen = render(<MealPlanScreen onWeeklyMenusChange={onWeeklyMenusChange} />);
  await waitFor(() => expect(api.createMyMealPlanWeek).toHaveBeenCalledTimes(getMaximumVisibleWeekOffset(today) + 1));
  await waitFor(() => expect(screen.getByText('Đã tạo và lưu đề xuất cho các tuần có thể xem.')).toBeTruthy());

  await pressButton(screen, 'Tuần sau');
  expect(screen.getByRole('button', { name: 'Tuần trước' })).toBeTruthy();
  expect(screen.getByText('TUẦN SAU')).toBeTruthy();
  expandMeal(screen, 'Bữa sáng');
  expect(screen.getByText(savedPlanForDate(toDateKey(nextDate)).plan[0].name)).toBeTruthy();
  expect(screen.queryByText('Thực đơn mẫu minh họa')).toBeNull();
  expect(screen.queryByText('Chưa có thực đơn cho ngày này')).toBeNull();
  expect(screen.queryByText('Tạo thực đơn')).toBeNull();
  expect(api.createMyMealPlan).not.toHaveBeenCalled();
  expect(api.createMyMealPlanWeek).toHaveBeenCalledTimes(getMaximumVisibleWeekOffset(today) + 1);
  const nextWeekRequest = api.createMyMealPlanWeek.mock.calls[1];
  expect(nextWeekRequest[0].weekStart).toBe(toDateKey(getWeekDates(today, 'next')[0]));
  expect(nextWeekRequest[0].recentDays).toHaveLength(13);
  expect(nextWeekRequest[0].recentDays.filter(day => day.meals.length === 3)).toHaveLength(7);

  for (const date of getWeekDates(today, 'next')) {
    const accessibleDate = date.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' });
    await pressButton(screen, accessibleDate);
    const dateKey = toDateKey(date);
    expect(screen.getByRole('button', { name: 'Xem công thức ' + savedPlanForDate(dateKey).plan[0].name })).toBeTruthy();
  }

  fireEvent.press(screen.getByRole('button', {
    name: nextDate.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }),
  }));
  const selectedDay = screen.getAllByRole('button').find(button =>
    button.props.accessibilityState?.selected
    && button.props.accessibilityLabel?.includes(String(nextDate.getDate()))
    && button.props.accessibilityLabel?.includes('tháng'));
  expect(selectedDay).toBeTruthy();

  await pressButton(screen, 'Tuần trước');
  expect(screen.getByText('TUẦN NÀY')).toBeTruthy();
  expect(screen.getByText(savedPlanForDate(toDateKey(dateInWeek(today, 'current', weekdayIndex(today)))).plan[0].name)).toBeTruthy();
  await pressButton(screen, 'Tuần sau');
  expect(api.createMyMealPlanWeek).toHaveBeenCalledTimes(getMaximumVisibleWeekOffset(today) + 1);
});

test('replaces cached week plans created by an older meal-planner algorithm version', async () => {
  const today = new Date();
  const currentWeekDates = getWeekDates(today, 0).map(toDateKey);
  const visibleMenus = Object.fromEntries(Array.from(
    { length: getMaximumVisibleWeekOffset(today) + 1 },
    (_value, offset) => getWeekDates(today, offset).map(date => {
      const dateKey = toDateKey(date);
      const plan = savedPlanForDate(dateKey);
      return [dateKey, offset === 0
        ? { ...plan, metadata: { ...plan.metadata, algorithmVersion: 'meal-planner-milp-v22' } }
        : plan];
    }),
  ).flat());

  render(<MealPlanScreen weeklyMenus={visibleMenus} />);

  await waitFor(() => expect(api.createMyMealPlanWeek).toHaveBeenCalledTimes(1));
  expect(api.createMyMealPlanWeek.mock.calls[0][0].weekStart).toBe(currentWeekDates[0]);
  expect(api.createMyMealPlanWeek.mock.calls[0][1]).toContain('meal-planner-milp-v25');
});

test('limits meal plan navigation and generation to the current week and the next week', async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 10, 13, 12));
  const visibleWeekCount = getMaximumVisibleWeekOffset(new Date()) + 1;
  expect(visibleWeekCount).toBe(2);
  api.createMyMealPlanWeek.mockImplementation(async () => savedWeekResponse(api.createMyMealPlanWeek.mock.calls.length - 1));

  const screen = render(<MealPlanScreen profile={profile} />);
  await waitFor(() => expect(api.createMyMealPlanWeek).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByText('Đã tạo và lưu đề xuất cho các tuần có thể xem.')).toBeTruthy());

  expect(api.createMyMealPlanWeek.mock.calls.map(([payload]) => payload.weekStart)).toEqual(['2026-11-09', '2026-11-16']);
  const nextWeekCall = api.createMyMealPlanWeek.mock.calls[1];
  expect(nextWeekCall[0].recentDays.filter(day => day.meals.length === 3)).toHaveLength(7);
  await pressButton(screen, 'Tuần sau');
  expect(screen.getByText('TUẦN SAU')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Tuần sau' }).props.accessibilityState.disabled).toBe(true);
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
  expandMeal(screen, 'Bữa sáng');
  expect(screen.getByText('Cơm trứng và bắp cải')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }).props.accessibilityState.disabled).toBe(true);
  expect(screen.queryByRole('checkbox')).toBeNull();
});

test('shows a clear warning when a soft food preference had to be relaxed', async () => {
  const todayKey = toDateKey(new Date());
  const warning = 'Không tìm được thực đơn khả thi khi giữ đủ sở thích; thực đơn này có món cá.';
  const plan = { ...savedPlanForDate(todayKey), warnings: [{ code: 'SOFT_PREFERENCES_RELAXED', message: warning }] };
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={savedWeekMenus('current', { [todayKey]: plan })} />);

  expect(await screen.findByText(warning)).toBeTruthy();
});

test('normal menu actions enter an edit mode with meal checkboxes, counted deletion and grocery navigation', async () => {
  const onWeeklyMenusChange = jest.fn();
  const onOpenGrocery = jest.fn();
  const todayKey = toDateKey(new Date());
  const replacement = replacementPlanForDate(todayKey);
  const multiDishPlan = {
    ...persistedPlan,
    plan: persistedPlan.plan.map((meal, index) => index === 0 ? {
      ...meal,
      name: 'Cơm trắng · Trứng',
      portions: [
        { foodId: 'rice-steamed', food: 'Cơm trắng', grams: 120, nutrients: { energyKcal: 82, proteinG: 1.7, carbohydrateG: 17.8, fatG: 0.2, fiberG: 0.7, sodiumMg: 1 } },
        { foodId: 'egg-boiled', food: 'Trứng', grams: 50, nutrients: { energyKcal: 48, proteinG: 1, carbohydrateG: 10.4, fatG: 0.1, fiberG: 0.5, sodiumMg: 0 } },
      ],
    } : meal),
  };
  api.createMyMealPlan.mockResolvedValue(replacement);
  const screen = render(
    <MealPlanScreen
      profile={profile}
      initialPlan={generatedPlan}
      weeklyMenus={savedWeekMenus('current', { [todayKey]: multiDishPlan })}
      onWeeklyMenusChange={onWeeklyMenusChange}
      onOpenGrocery={onOpenGrocery}
    />,
  );

  await waitForMenuEditing(screen);
  expandMeal(screen, 'Bữa sáng');
  expandMeal(screen, 'Bữa trưa');
  expect(screen.getAllByTestId('meal-card')).toHaveLength(3);
  expect(screen.getByRole('button', { name: 'Xem công thức Cơm trắng' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Xem công thức Trứng' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Xem công thức Cơm trắng' }));
  expect(screen.getByRole('header', { name: 'Chi tiết món ăn' })).toBeTruthy();
  expect(screen.getAllByText('Cơm trắng').length).toBeGreaterThan(0);
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại lịch ăn' }));
  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Đi chợ' }));
  expect(onOpenGrocery).toHaveBeenCalledTimes(1);

  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));
  expect(screen.getByRole('button', { name: 'Hủy thay đổi' })).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Cơm trắng' }).props.accessibilityState.checked).toBe(false);
  expect(screen.getByRole('button', { name: 'Xóa (0)' }).props.accessibilityState.disabled).toBe(true);
  expect(screen.getByRole('button', { name: 'Xác nhận thực đơn' })).toBeTruthy();
  expect(screen.getByTestId('edit-actions').props.children.map(button => button.props.accessibilityLabel)).toEqual([
    'Hủy thay đổi', 'Xóa (0)', 'Xác nhận thực đơn',
  ]);

  const draftPreview = {
    ...replacement,
    savedPlan: undefined,
    plan: [
      { ...replacement.plan[0], id: 'draft-1', name: 'Phở gà', portions: [{ foodId: 'pho-ga', food: 'Phở gà', grams: 300 }] },
      { ...replacement.plan[1], id: 'draft-2', name: 'Bún cá', portions: [{ foodId: 'bun-ca', food: 'Bún cá', grams: 300 }] },
    ],
  };
  const secondDraftPreview = {
    ...replacement,
    savedPlan: undefined,
    plan: [
      { ...replacement.plan[0], id: 'draft-1', name: 'Phở gà', portions: [{ foodId: 'pho-ga', food: 'Phở gà', grams: 300 }] },
      { ...replacement.plan[1], id: 'draft-2-b', name: 'Cơm rang', portions: [{ foodId: 'com-rang', food: 'Cơm rang', grams: 300 }] },
    ],
  };
  api.createMyMealPlan
    .mockResolvedValueOnce(draftPreview)
    .mockResolvedValueOnce(secondDraftPreview)
    .mockResolvedValueOnce(replacement);

  fireEvent.press(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Cơm trắng' }));
  expect(screen.getByRole('button', { name: 'Xóa (1)' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Xóa (1)' }));
  expect(screen.getByRole('header', { name: 'Lập lại thực đơn ngày này?' })).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: 'Bữa sáng · Cơm trắng' }).props.accessibilityState.checked).toBe(true);
  expect(screen.getByRole('checkbox', { name: 'Bữa sáng · Trứng' }).props.accessibilityState.checked).toBe(false);
  expect(screen.getByRole('checkbox', { name: 'Bữa trưa · Cà chua' })).toBeTruthy();
  await pressButton(screen, 'Lập lại thực đơn ngày này');

  await waitFor(() => expect(screen.getByText(/Thực đơn dự kiến \(chưa lưu\)/)).toBeTruthy());
  expect(screen.getByRole('button', { name: 'Xem công thức Phở gà' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Xem công thức Bún cá' })).toBeTruthy();
  // Stays in edit mode and does not persist to weeklyMenus before user confirms.
  expect(screen.getByRole('button', { name: 'Xác nhận thực đơn' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Chỉnh sửa thực đơn' })).toBeNull();
  expect(onWeeklyMenusChange.mock.calls.some(([menus]) => menus?.[todayKey]?.savedPlan?.id === replacement.savedPlan.id)).toBe(false);
  expect(api.createMyMealPlan).toHaveBeenCalledTimes(1);
  expect(api.createMyMealPlan.mock.calls[0][0].previewOnly).toBe(true);
  expect(api.createMyMealPlan.mock.calls[0][0].scheduledDate).toBe(todayKey);
  expect(api.createMyMealPlan.mock.calls[0][0].fixedMeals).toEqual([
    { slot: 'Bữa sáng', portions: [{ foodId: 'egg-boiled', grams: 50 }] },
    { slot: 'Bữa trưa', portions: [{ foodId: 'tomato', grams: 80 }] },
  ]);
  expect(api.createMyMealPlan.mock.calls[0][0].excludedMealSignatures).toContainEqual({
    slot: 'Bữa sáng',
    foodIds: ['rice-steamed'],
  });

  // Continue deleting another dish on the preview draft while still in edit mode.
  fireEvent.press(screen.getByRole('checkbox', { name: 'Chọn món Bữa trưa · Bún cá' }));
  fireEvent.press(screen.getByRole('button', { name: 'Xóa (1)' }));
  await pressButton(screen, 'Lập lại thực đơn ngày này');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Xem công thức Cơm rang' })).toBeTruthy());
  expect(api.createMyMealPlan).toHaveBeenCalledTimes(2);
  expect(api.createMyMealPlan.mock.calls[1][0].previewOnly).toBe(true);
  expect(api.createMyMealPlan.mock.calls[1][0].excludedMealSignatures).toEqual([
    { slot: 'Bữa sáng', foodIds: ['rice-steamed'] },
    { slot: 'Bữa trưa', foodIds: ['bun-ca'] },
  ]);

  // Press "Xác nhận thực đơn" to commit and exit edit mode.
  await pressButton(screen, 'Xác nhận thực đơn');
  await waitFor(() => expect(screen.getByText('Đã lưu thực đơn mới cho ngày đã chọn.')).toBeTruthy());
  expect(api.createMyMealPlan).toHaveBeenCalledTimes(3);
  expect(api.createMyMealPlan.mock.calls[2][0].previewOnly).toBeUndefined();
  expect(api.createMyMealPlan.mock.calls[2][0].fixedMeals).toEqual([
    { slot: 'Bữa sáng', portions: [{ foodId: 'pho-ga', grams: 300 }] },
    { slot: 'Bữa trưa', portions: [{ foodId: 'com-rang', grams: 300 }] },
  ]);
  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' })).toBeTruthy();
  await waitFor(() => expect(onWeeklyMenusChange.mock.calls.some(([menus]) => menus?.[todayKey]?.savedPlan?.id === replacement.savedPlan.id)).toBe(true));
});

test('header back remains pressable after entering edit mode', async () => {
  const onBack = jest.fn();
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={savedWeekMenus()} onBack={onBack} />);

  await waitForMenuEditing(screen);
  expandMeal(screen, 'Bữa sáng');
  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));

  expect(screen.getByRole('header', { name: 'Thực Đơn' }).props.pointerEvents).toBe('none');
  expect(screen.getByRole('header', { name: 'Thực Đơn' }).props.style.position).not.toBe('absolute');
  fireEvent.press(screen.getByRole('button', { name: 'Quay lại trang chủ' }));

  expect(onBack).toHaveBeenCalledTimes(1);
});

test('back cancels a pending delete before any day plan is generated', async () => {
  const onWeeklyMenusChange = jest.fn();
  const todayKey = toDateKey(new Date());
  const screen = render(<MealPlanScreen
    profile={profile}
    weeklyMenus={savedWeekMenus('current', { [todayKey]: persistedPlan })}
    onWeeklyMenusChange={onWeeklyMenusChange}
  />);
  await waitForMenuEditing(screen);
  expandMeal(screen, 'Bữa sáng');
  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));
  fireEvent.press(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Cơm trắng' }));
  fireEvent.press(screen.getByRole('button', { name: 'Xóa (1)' }));
  fireEvent.press(screen.getByRole('button', { name: 'Hủy xóa món' }));
  fireEvent.press(screen.getByRole('button', { name: 'Hủy thay đổi' }));
  expect(screen.getByRole('button', { name: 'Xem công thức Cơm trứng và bắp cải' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' })).toBeTruthy();
  expect(api.createMyMealPlan).not.toHaveBeenCalled();
  expect(onWeeklyMenusChange.mock.calls.some(([menus]) => menus?.[todayKey]?.savedPlan?.id === 'saved-plan-1')).toBe(true);
});

test('cancel button reverts unsaved preview deletions back to the original menu', async () => {
  const onWeeklyMenusChange = jest.fn();
  const todayKey = toDateKey(new Date());
  api.createMyMealPlan.mockResolvedValueOnce({
    ...replacementPlanForDate(todayKey),
    savedPlan: undefined,
    plan: [
      { ...replacementPlanForDate(todayKey).plan[0], id: 'preview-1', name: 'Món dự kiến 1', portions: [{ foodId: 'p1', food: 'Món dự kiến 1', grams: 250 }] },
      { ...replacementPlanForDate(todayKey).plan[1], id: 'preview-2', name: 'Món dự kiến 2', portions: [{ foodId: 'p2', food: 'Món dự kiến 2', grams: 250 }] },
    ],
  });
  const screen = render(<MealPlanScreen
    profile={profile}
    weeklyMenus={savedWeekMenus('current', { [todayKey]: persistedPlan })}
    onWeeklyMenusChange={onWeeklyMenusChange}
  />);
  await waitForMenuEditing(screen);
  expandMeal(screen, 'Bữa sáng');
  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));
  fireEvent.press(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Cơm trắng' }));
  fireEvent.press(screen.getByRole('button', { name: 'Xóa (1)' }));
  await pressButton(screen, 'Lập lại thực đơn ngày này');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Xem công thức Món dự kiến 1' })).toBeTruthy());

  fireEvent.press(screen.getByRole('button', { name: 'Hủy thay đổi' }));
  expect(screen.getByRole('button', { name: 'Xem công thức Cơm trứng và bắp cải' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Xem công thức Món dự kiến 1' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' })).toBeTruthy();
  expect(api.createMyMealPlan).toHaveBeenCalledTimes(1);
});

test.each([
  ['allergies', { ...profile, allergies: ['sữa'] }],
  ['patient mode', { ...profile, mode: 'patient' }],
  ['hard limits', { ...profile, hardLimits: { energyKcal: { max: 500 } } }],
])('reruns the server planner and preserves the day when %s cannot be satisfied', async (_constraint, constrainedProfile) => {
  const todayKey = toDateKey(new Date());
  api.createMyMealPlan.mockResolvedValue({
    status: 'infeasible',
    planFeasible: false,
    plan: [],
    infeasibility: { code: 'HARD_CONSTRAINTS_UNSATISFIABLE', message: 'Không có tổ hợp món phù hợp với giới hạn.' },
  });
  const screen = render(<MealPlanScreen
    profile={constrainedProfile}
    weeklyMenus={savedWeekMenus('current', { [todayKey]: persistedPlan })}
  />);
  await waitForMenuEditing(screen);
  expandMeal(screen, 'Bữa sáng');
  fireEvent.press(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }));
  fireEvent.press(screen.getByRole('checkbox', { name: 'Chọn món Bữa sáng · Cơm trắng' }));
  fireEvent.press(screen.getByRole('button', { name: 'Xóa (1)' }));
  await pressButton(screen, 'Lập lại thực đơn ngày này');

  expect(screen.getAllByRole('alert').some(alert => alert.props.children === 'Không có tổ hợp món phù hợp với giới hạn.')).toBe(true);
  expect(screen.getByRole('button', { name: 'Xem công thức Cơm trứng và bắp cải' })).toBeTruthy();
  expect(api.createMyMealPlan).toHaveBeenCalledTimes(1);
  expect(api.createMyMealPlan.mock.calls[0][0].scheduledDate).toBe(todayKey);
  expect(api.createMyMealPlan.mock.calls[0][0].recentMealSignatures.length).toBeGreaterThan(0);
});

test('restores the latest saved plan into today when the screen opens', async () => {
  api.getMyMealPlans.mockResolvedValue({
    items: [{ ...persistedPlan.savedPlan, plan: generatedPlan }],
  });
  const screen = render(<MealPlanScreen profile={profile} />);

  await waitFor(() => expect(screen.getByTestId('accordion-toggle-Bữa sáng')).toBeTruthy());
  expandMeal(screen, 'Bữa sáng');
  expect(screen.getByRole('button', { name: 'Xem công thức Cơm trứng và bắp cải' })).toBeTruthy();
  expect(api.getMyMealPlans).toHaveBeenCalledWith({ limit: 50, offset: 0 });
  expect(screen.queryByText('Thực đơn mẫu minh họa')).toBeNull();
});

test('generates visible weeks automatically and removes manual create-and-save action', async () => {
  const onWeeklyMenusChange = jest.fn();
  api.createMyMealPlanWeek.mockImplementation(async () => savedWeekResponse(api.createMyMealPlanWeek.mock.calls.length - 1));
  const screen = render(<MealPlanScreen profile={profile} onWeeklyMenusChange={onWeeklyMenusChange} />);
  const visibleWeekCount = getMaximumVisibleWeekOffset(new Date()) + 1;

  await waitFor(() => expect(api.createMyMealPlanWeek).toHaveBeenCalledTimes(visibleWeekCount));
  expect(await screen.findByText('Đã tạo và lưu đề xuất cho các tuần có thể xem.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Tạo và lưu thực đơn' })).toBeNull();
  expect(screen.queryByText('Tạo và lưu thực đơn')).toBeNull();
  expect(api.createMyMealPlan).not.toHaveBeenCalled();
  const todayKey = toDateKey(new Date());
  expect(onWeeklyMenusChange.mock.calls.some(([menus]) => menus?.[todayKey]?.savedPlan?.id === `saved-${todayKey}`)).toBe(true);
});

test('does not generate or enable edits until saved personalization has loaded', async () => {
  api.getMyPersonalization.mockRejectedValueOnce(new Error('Không tải được lựa chọn cá nhân hóa.'));
  const screen = render(<MealPlanScreen profile={profile} weeklyMenus={savedWeekMenus()} />);

  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Không tải được lựa chọn cá nhân hóa.'));
  expect(api.createMyMealPlanWeek).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Chỉnh sửa thực đơn' }).props.accessibilityState.disabled).toBe(true);
});

test('regenerates a cached week when saved dietary preferences change', async () => {
  api.getMyPersonalization.mockResolvedValueOnce({
    preferences: { monthlyBudgetVnd: null, specialDiets: ['vegetarian'] },
  });
  api.createMyMealPlanWeek.mockResolvedValueOnce({
    status: 'infeasible',
    planFeasible: false,
    plan: [],
    infeasibility: { message: 'Chưa tìm thấy thực đơn phù hợp.' },
  });
  render(<MealPlanScreen profile={profile} weeklyMenus={savedWeekMenus('current')} />);

  await waitFor(() => expect(api.createMyMealPlanWeek).toHaveBeenCalled());
  expect(api.createMyMealPlanWeek.mock.calls[0][0]).toMatchObject({ specialDiets: ['vegetarian'] });
});

test('uses API-provided nutrient goals for generated plan progress bars', async () => {
  const planWithGoals = {
    ...generatedPlan,
    goals: {
      energyKcal: { min: 1500, max: 2100 },
      proteinG: { min: 50, max: 85 },
      carbohydrateG: { min: 180, max: 260 },
      fatG: { min: 40, max: 70 },
      fiberG: { min: 25, max: 32 },
    },
  };
  api.getMyMealPlans.mockResolvedValue({
    items: [{ ...persistedPlan.savedPlan, plan: planWithGoals }],
  });
  const screen = render(<MealPlanScreen profile={profile} />);

  await waitFor(() => expect(screen.getByTestId('accordion-toggle-Bữa sáng')).toBeTruthy());
  expandMeal(screen, 'Bữa sáng');
  expect(screen.getByRole('button', { name: 'Xem công thức Cơm trứng và bắp cải' })).toBeTruthy();

  expect(screen.getByLabelText('Tổng năng lượng, mốc chung, không phải mục tiêu cá nhân').props.accessibilityValue.max).toBe(2100);
  expect(screen.getByLabelText('Chất đạm (Protein), mốc chung, không phải mục tiêu cá nhân').props.accessibilityValue.max).toBe(85);
  expect(screen.queryByLabelText(/mốc minh họa/)).toBeNull();
});

test('applies the saved monthly budget to each automatically generated week', async () => {
  api.getMyPersonalization.mockResolvedValue({ preferences: { monthlyBudgetVnd: 3100000 } });
  api.createMyMealPlanWeek.mockImplementation(async () => savedWeekResponse(api.createMyMealPlanWeek.mock.calls.length - 1));
  const screen = render(<MealPlanScreen profile={profile} />);
  await waitFor(() => expect(api.createMyMealPlanWeek).toHaveBeenCalledWith(
    expect.objectContaining({
      contractVersion: 1,
      dietaryVariety: 'balanced',
      budgetVnd: expect.any(Number),
      weekStart: toDateKey(getWeekDates(new Date(), 0)[0]),
    }),
    expect.any(String),
  ));
});

test('forwards saved dietary modes and avoided ingredients when automatically generating weeks', async () => {
  api.getMyPersonalization.mockResolvedValueOnce({
    preferences: {
      dietaryVariety: 'varied',
      monthlyBudgetVnd: null,
      specialDiets: ['vegetarian'],
      avoidedIngredients: ['beef', 'mushroom'],
    },
  });
  api.createMyMealPlanWeek.mockImplementation(async payload => savedWeekResponseStartingAt(payload.weekStart));
  render(<MealPlanScreen profile={profile} />);

  await waitFor(() => expect(api.createMyMealPlanWeek).toHaveBeenCalled());
  expect(api.createMyMealPlanWeek.mock.calls[0][0]).toMatchObject({
    dietaryVariety: 'varied',
    specialDiets: ['vegetarian'],
    avoidedIngredients: ['beef', 'mushroom'],
  });
});

test('retries the first incomplete week with the same payload and idempotency key after a network error', async () => {
  api.createMyMealPlanWeek.mockRejectedValueOnce(new Error('Mạng bị ngắt.'))
    .mockImplementation(async () => savedWeekResponse(api.createMyMealPlanWeek.mock.calls.length - 2));
  const screen = render(<MealPlanScreen profile={profile} />);
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Mạng bị ngắt.'));
  await pressButton(screen, 'Thử lại đề xuất các tuần còn thiếu');

  const expectedCalls = getMaximumVisibleWeekOffset(new Date()) + 2;
  await waitFor(() => expect(api.createMyMealPlanWeek).toHaveBeenCalledTimes(expectedCalls));
  expect(await screen.findByText('Đã tạo và lưu đề xuất cho các tuần có thể xem.')).toBeTruthy();
  expect(api.createMyMealPlanWeek.mock.calls[1]).toEqual(api.createMyMealPlanWeek.mock.calls[0]);
});

test('shows sourced reference prices on generated meals and their recipe details', async () => {
  const planWithReferencePrice = {
    ...persistedPlan,
    estimatedCostVnd: 82500,
    plan: [{
      ...persistedPlan.plan[0],
      preparationTimeMinutes: 25,
      referencePriceSummary: { lowVnd: 15000, midpointVnd: 20500, highVnd: 26000, unit: 'VND', budgetEligible: true },
      portions: [{
        foodId: 'vietnam-nin:recipe-with-16-ingredients',
        food: 'Món có 16 nguyên liệu',
        grams: 320,
        recipeIngredients: Array.from({ length: 16 }, (_item, index) => ({
          foodId: `ingredient:nguyen-lieu-${index + 1}-a1b2c3d4e5f6`,
          name: `Nguyên liệu ${index + 1}`,
          amount: index + 1,
          unit: index === 15 ? 'ml' : 'g',
        })),
      }],
    }],
  };
  const todayKey = toDateKey(new Date());
  const screen = render(<MealPlanScreen
    profile={profile}
    weeklyMenus={savedWeekMenus('current', { [todayKey]: planWithReferencePrice })}
  />);
  await waitFor(() => expect(screen.getByTestId('accordion-toggle-Bữa sáng')).toBeTruthy());
  expandMeal(screen, 'Bữa sáng');
  await waitFor(() => expect(screen.getAllByText('Giá tham khảo ~21.000 ₫').length).toBeGreaterThan(0));
  expect(screen.getByText('Chi phí trong ngày (tham khảo): ~83.000 ₫')).toBeTruthy();
  expect(screen.queryByText(/Giá ước tính dùng trung bình hai đầu khoảng/)).toBeNull();

  const mealName = planWithReferencePrice.plan[0].name;
  fireEvent.press(screen.getByRole('button', { name: `Xem công thức ${mealName}` }));
  expect(screen.getByLabelText(`Hình minh họa ${mealName}`)).toBeTruthy();
  expect(screen.getByText('Giá tham khảo ~21.000 ₫')).toBeTruthy();
  expect(screen.getByText(/Năng lượng/)).toBeTruthy();
  expect(screen.getByText('Thời gian 25 phút')).toBeTruthy();
  for (let index = 1; index <= 16; index += 1) {
    expect(screen.getByText(`Nguyên liệu ${index}`)).toBeTruthy();
  }
  expect(screen.getByText('16 ml')).toBeTruthy();
});

test('keeps the sample labeled when a weekly proposal is unavailable', async () => {
  api.createMyMealPlanWeek.mockResolvedValueOnce({
    status: 'unavailable',
    planFeasible: false,
    plan: [],
    unavailability: { code: 'FOOD_SOURCE_UNAVAILABLE', message: 'Nguồn thực phẩm chưa sẵn sàng.' },
  });
  const screen = render(<MealPlanScreen profile={profile} />);
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Nguồn thực phẩm chưa sẵn sàng.'));
  expect(screen.getByText('Thực đơn đang xem chỉ là minh họa trên thiết bị; hệ thống sẽ tự tạo và lưu đề xuất khi tuần có thể xem.')).toBeTruthy();
  expect(screen.getByText(/Dữ liệu dị ứng của bản demo là dữ liệu tổng hợp/)).toBeTruthy();
  expandMeal(screen, 'Bữa sáng');
  expect(screen.getByRole('button', { name: 'Xem công thức Trứng gà' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Tạo và lưu thực đơn' })).toBeNull();
});

test('shows the planner reason when a weekly proposal is infeasible', async () => {
  api.createMyMealPlanWeek.mockResolvedValueOnce({
    status: 'infeasible',
    planFeasible: false,
    plan: [],
    infeasibility: { code: 'HARD_CONSTRAINTS_UNSATISFIABLE', message: 'Không có tổ hợp món phù hợp với các giới hạn đã khai báo.' },
  });
  const screen = render(<MealPlanScreen profile={profile} />);
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Không có tổ hợp món phù hợp với các giới hạn đã khai báo.'));
  expect(screen.getByText('Thực đơn đang xem chỉ là minh họa trên thiết bị; hệ thống sẽ tự tạo và lưu đề xuất khi tuần có thể xem.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Tạo và lưu thực đơn' })).toBeNull();
});

test('renders smart-cropped circular food avatars on meal cards and recipe hero', async () => {
  const imageCrop = { width: 938, height: 533, cx: 0.2562, cy: 0.4286, diameterW: 0.4817, safe: [0, 0.1099, 0.5125, 0.6374] };
  const sideCrop = { width: 658, height: 567, cx: 0.5969, cy: 0.3406, diameterW: 0.6991, safe: [0.225, 0.0435, 0.7438, 0.5942] };
  const todayKey = toDateKey(new Date());
  const croppedPlan = {
    ...persistedPlan,
    plan: [{
      id: 'vn-lunch-com-suon',
      slot: 'Bữa trưa',
      name: 'Cơm sườn · Canh rau cải',
      imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/11/screenshot_127.webp',
      imageCrop,
      instructions: ['Dùng nóng.'],
      portions: [
        {
          foodId: 'vietnam-nin:VPF-000013-420',
          food: 'Cơm sườn',
          grams: 120,
          imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/11/screenshot_127.webp',
          imageCrop,
        },
        {
          foodId: 'vietnam-nin:VPF-000014-421',
          food: 'Canh rau cải',
          grams: 150,
          imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/12/screenshot_289.webp',
          imageCrop: sideCrop,
        },
      ],
      nutrients: { energyKcal: 420, proteinG: 24, carbohydrateG: 48, fatG: 14, fiberG: 3 },
    }],
  };

  const screen = render(
    <MealPlanScreen
      profile={profile}
      weeklyMenus={savedWeekMenus('current', { [todayKey]: croppedPlan })}
    />,
  );
  await waitForMenuEditing(screen);
  expandMeal(screen, 'Bữa trưa');

  const hidden = { includeHiddenElements: true };
  const mainDishId = 'vn-lunch-com-suon:vietnam-nin:VPF-000013-420';
  const sideDishId = 'vn-lunch-com-suon:vietnam-nin:VPF-000014-421';

  const cardAvatar = screen.getByTestId(`meal-avatar-${mainDishId}`, hidden);
  expect(cardAvatar.props.style).toEqual(expect.arrayContaining([
    expect.objectContaining({ width: 58, height: 58, borderRadius: 29 }),
  ]));
  const cardMask = screen.getByTestId(`meal-avatar-${mainDishId}-mask`, hidden);
  const cardImage = screen.getByTestId(`meal-avatar-${mainDishId}-image`, hidden);
  expect(cardImage.props.source).toEqual({ uri: croppedPlan.plan[0].portions[0].imageUrl });
  expect(cardMask.props.style).toEqual(expect.arrayContaining([
    expect.objectContaining({ width: expect.any(Number), height: expect.any(Number) }),
  ]));

  const sideAvatar = screen.getByTestId(`meal-avatar-${sideDishId}`, hidden);
  expect(sideAvatar.props.style).toEqual(expect.arrayContaining([
    expect.objectContaining({ width: 58, height: 58, borderRadius: 29 }),
  ]));
  expect(screen.getByTestId(`meal-avatar-${sideDishId}-image`, hidden).props.source).toEqual({
    uri: croppedPlan.plan[0].portions[1].imageUrl,
  });

  fireEvent.press(screen.getByRole('button', { name: 'Xem công thức Cơm sườn' }));
  const heroAvatar = screen.getByTestId('recipe-hero-avatar');
  expect(heroAvatar.props.accessibilityLabel).toBe('Hình minh họa Cơm sườn');
  expect(heroAvatar.props.style).toEqual(expect.arrayContaining([
    expect.objectContaining({ width: 190, height: 190, borderRadius: 95 }),
  ]));
  expect(screen.getByTestId('recipe-hero-avatar-image').props.source).toEqual({ uri: croppedPlan.plan[0].portions[0].imageUrl });

  fireEvent.press(screen.getByRole('button', { name: 'Quay lại lịch ăn' }));
  fireEvent.press(screen.getByRole('button', { name: 'Xem công thức Canh rau cải' }));
  expect(screen.getByTestId('recipe-hero-avatar').props.accessibilityLabel).toBe('Hình minh họa Canh rau cải');
  expect(screen.getByTestId('recipe-hero-avatar-image').props.source).toEqual({ uri: croppedPlan.plan[0].portions[1].imageUrl });
});

test('adapts heuristic circular crop on image load when imageCrop is omitted and falls back to icon on error', async () => {
  const todayKey = toDateKey(new Date());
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

  const screen = render(
    <MealPlanScreen
      profile={profile}
      weeklyMenus={savedWeekMenus('current', { [todayKey]: uncroppedPlan })}
    />,
  );
  await waitForMenuEditing(screen);
  expandMeal(screen, 'Bữa tối');

  const hidden = { includeHiddenElements: true };
  const avatarId = 'meal-avatar-meal-wide-fallback:custom-fish';
  const beforeImage = screen.getByTestId(`${avatarId}-image`, hidden);
  const initialWidth = beforeImage.props.style[1].width;

  fireEvent(beforeImage, 'load', { nativeEvent: { source: { width: 938, height: 533 } } });
  const afterWidth = screen.getByTestId(`${avatarId}-image`, hidden).props.style[1].width;
  expect(afterWidth).toBeGreaterThan(initialWidth);

  fireEvent(screen.getByTestId(`${avatarId}-image`, hidden), 'error');
  expect(screen.queryByTestId(`${avatarId}-image`, hidden)).toBeNull();
  expect(screen.getByTestId(avatarId, hidden)).toBeTruthy();
});

test('refreshes imageCrop on an already-loaded saved plan when getMyMealPlans returns updated crops for the same savedPlan id', async () => {
  const todayKey = toDateKey(new Date());
  const oldCrop = { width: 668, height: 536, cx: 0.5, cy: 0.35, diameterW: 0.6, safe: [0.1, 0.05, 0.8, 0.65] };
  const newCrop = { width: 668, height: 536, cx: 0.32, cy: 0.42, diameterW: 0.3, safe: [0, 0, 1, 1] };
  const baseMeal = {
    id: 'vn-live-crop-meal',
    slot: 'Bữa trưa',
    name: 'Cơm sườn',
    imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/11/screenshot_127.webp',
    instructions: ['Dùng nóng.'],
    portions: [{
      foodId: 'vietnam-nin:VPF-000013-420',
      food: 'Cơm sườn',
      grams: 120,
      imageUrl: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/11/screenshot_127.webp',
    }],
    nutrients: { energyKcal: 420, proteinG: 24, carbohydrateG: 48, fatG: 14, fiberG: 3 },
  };
  const initialSavedPlan = {
    ...persistedPlan,
    savedPlan: { id: 'saved-live-1', createdAt: '2026-12-08T01:00:00.000Z', catalogVersion: 'v1', profileUpdatedAt: null },
    metadata: { ...persistedPlan.metadata, scheduledDate: todayKey },
    plan: [{
      ...baseMeal,
      imageCrop: oldCrop,
      portions: [{ ...baseMeal.portions[0], imageCrop: oldCrop }],
    }],
  };
  const refreshedSavedPlan = {
    ...initialSavedPlan,
    plan: [{
      ...baseMeal,
      imageCrop: newCrop,
      portions: [{ ...baseMeal.portions[0], imageCrop: newCrop }],
    }],
  };
  api.getMyMealPlans.mockResolvedValueOnce({
    items: [{
      id: 'saved-live-1',
      createdAt: '2026-12-08T01:00:00.000Z',
      catalogVersion: 'v1',
      profileUpdatedAt: null,
      plan: refreshedSavedPlan,
    }],
  });

  const screen = render(
    <MealPlanScreen
      profile={profile}
      weeklyMenus={savedWeekMenus('current', { [todayKey]: initialSavedPlan })}
    />,
  );
  await waitForMenuEditing(screen);
  expandMeal(screen, 'Bữa trưa');

  const hidden = { includeHiddenElements: true };
  // With diameterW=0.3 on size=58, imageWidth = 58 / 0.3 ~= 193.33 (vs 58 / 0.6 ~= 96.67 before refresh)
  await waitFor(() => {
    const imgWidth = screen.getByTestId('meal-avatar-vn-live-crop-meal:vietnam-nin:VPF-000013-420-image', hidden).props.style[1].width;
    expect(imgWidth).toBeGreaterThan(180);
  });
});
