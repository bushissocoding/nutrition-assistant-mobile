import React from 'react';
import { Animated, Dimensions, StyleSheet } from 'react-native';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import DashboardScreen from './DashboardScreen';
import { api } from '../../services/api';
import { formatLocalDateKey, getRecentLocalDays } from '../diary/diary-history.cjs';
import { colors } from '../../theme/tokens';
import { motionDurations } from '../../theme/motion';

jest.mock('../../services/api', () => ({ api: { getMyNutritionReport: jest.fn(), getMyPersonalization: jest.fn() } }));

function spending(totalVnd = 0, eatOutVnd = 0, homeCookedVnd = 0) {
  return { totalVnd, eatOutVnd, homeCookedVnd, pricedEntries: totalVnd ? 2 : 0 };
}

function reportForMonth(month, expense) {
  const [year, number] = month.split('-').map(Number);
  const count = new Date(year, number, 0).getDate();
  return { days: Array.from({ length: count }, (_, index) => ({
    date: `${month}-${String(index + 1).padStart(2, '0')}`,
    hasEntries: false,
    totals: null,
    spending: index === 0 ? expense : spending(),
  })) };
}

beforeEach(() => {
  api.getMyNutritionReport.mockReset();
  api.getMyPersonalization.mockReset();
  api.getMyPersonalization.mockResolvedValue({ preferences: { monthlyBudgetVnd: 3000000 } });
  api.getMyNutritionReport.mockImplementation(async query => query.month
    ? reportForMonth(query.month, spending())
    : { days: [] });
});

afterEach(() => jest.restoreAllMocks());

test('shows monthly budget and spending comparison, and limits month choices to account registration', async () => {
  const now = new Date();
  const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const monthBeforeRegistration = new Date(previous.getFullYear(), previous.getMonth() - 1, 1);
  const accountCreatedAt = new Date(previous.getFullYear(), previous.getMonth(), 12, 12).toISOString();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const previousMonth = `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, '0')}`;
  const unavailableMonth = `${monthBeforeRegistration.getFullYear()}-${String(monthBeforeRegistration.getMonth() + 1).padStart(2, '0')}`;
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const monthlyBudgetVnd = daysInMonth * 90000;
  api.getMyPersonalization.mockResolvedValue({ preferences: { monthlyBudgetVnd } });
  api.getMyNutritionReport.mockImplementation(async query => query.month === currentMonth
    ? reportForMonth(query.month, spending(150000, 90000, 60000))
    : query.month === previousMonth ? reportForMonth(query.month, spending(100000, 50000, 50000)) : { days: [] });

  const screen = render(<DashboardScreen accountCreatedAt={accountCreatedAt} />);

  expect(screen.getByRole('header', { name: 'Báo cáo' })).toBeTruthy();
  const budgetHeading = screen.getByRole('header', { name: 'Ngân sách' });
  const chartHeading = screen.getByRole('header', { name: 'Dinh dưỡng 7 ngày gần nhất' });
  expect(StyleSheet.flatten(budgetHeading.props.style).fontWeight).toBe('600');
  expect(StyleSheet.flatten(chartHeading.props.style).fontWeight).toBe('600');
  expect(StyleSheet.flatten(chartHeading.props.style).fontSize).toBe(StyleSheet.flatten(budgetHeading.props.style).fontSize);
  const monthPickerStyle = StyleSheet.flatten(screen.getByRole('button', { name: `Tháng ${now.getMonth() + 1}/${now.getFullYear()}` }).props.style);
  const metricPickerStyle = StyleSheet.flatten(screen.getByRole('button', { name: 'Chỉ số đang xem: Chất đạm (Protein)' }).props.style);
  expect(metricPickerStyle.minHeight).toBe(monthPickerStyle.minHeight);
  expect(metricPickerStyle.paddingHorizontal).toBe(monthPickerStyle.paddingHorizontal);
  const budgetSummary = within(screen.getByTestId('budget-summary'));
  expect(StyleSheet.flatten(screen.getByTestId('budget-progress').props.style).width).toBe(160);
  expect(screen.getByTestId('budget-icon-budget')).toBeTruthy();
  expect(screen.getByTestId('budget-icon-spent')).toBeTruthy();
  expect(screen.getByTestId('budget-icon-remaining')).toBeTruthy();
  expect(await budgetSummary.findByText('Ngân sách')).toBeTruthy();
  expect(budgetSummary.getByText('Đã dùng')).toBeTruthy();
  expect(budgetSummary.getByText('Còn lại')).toBeTruthy();
  expect(budgetSummary.getByText(`${monthlyBudgetVnd.toLocaleString('vi-VN')} đồng`)).toBeTruthy();
  expect(budgetSummary.getByText('150.000 đồng')).toBeTruthy();
  expect(budgetSummary.getByText(`${(monthlyBudgetVnd - 150000).toLocaleString('vi-VN')} đồng`)).toBeTruthy();
  expect(screen.getByTestId('budget-progress').props.accessibilityValue.now)
    .toBe(Math.round((150000 / monthlyBudgetVnd) * 100));
  expect(screen.queryByTestId('spending-details-modal')).toBeNull();
  expect(api.getMyNutritionReport).toHaveBeenCalledWith(expect.objectContaining({ month: currentMonth, timeZone: expect.any(String) }));
  expect(api.getMyNutritionReport).toHaveBeenCalledWith(expect.objectContaining({ month: previousMonth, timeZone: expect.any(String) }));

  const detailLink = screen.getByRole('button', { name: 'Nhấn để xem chi tiết' });
  expect(within(screen.getByTestId('budget-card')).getByRole('button', { name: 'Nhấn để xem chi tiết' })).toBeTruthy();
  expect(StyleSheet.flatten(screen.getByText('Nhấn để xem chi tiết').props.style).textDecorationLine).toBe('underline');
  fireEvent.press(detailLink);
  const details = await screen.findByTestId('spending-details-modal');
  const overlayStyle = StyleSheet.flatten(screen.getByTestId('spending-details-overlay').props.style);
  expect(overlayStyle.justifyContent).toBe('center');
  expect(within(details).getByRole('header', { name: 'Chi tiết chi tiêu' })).toBeTruthy();
  expect(within(details).getByLabelText('Chi phí cho bữa ăn bên ngoài')).toBeTruthy();
  expect(within(details).getByLabelText('Chi phí cho bữa ăn tự chuẩn bị tại nhà')).toBeTruthy();
  expect(within(details).getByText('Tăng 50.000đ').props.numberOfLines).toBe(1);
  expect(within(details).getByText('Tăng 50%').props.numberOfLines).toBe(1);
  expect(within(details).getByText('tăng 80%')).toBeTruthy();
  expect(within(details).getByText('tăng 20%')).toBeTruthy();
  expect(within(details).getByText('Tối đa/ngày').props.numberOfLines).toBe(1);
  expect(within(details).getByText('Tối đa/bữa').props.numberOfLines).toBe(1);
  expect(within(details).getAllByText('90.000đ')).toHaveLength(3);
  expect(within(details).getByText('30.000đ')).toBeTruthy();
  const upwardIndicators = within(details).getAllByTestId('spending-trend-up');
  expect(upwardIndicators).toHaveLength(3);
  expect(upwardIndicators[0].props.children.props.color).toBe(colors.danger);
  fireEvent.press(within(details).getByRole('button', { name: 'Đóng chi tiết chi tiêu' }));
  await waitFor(() => expect(screen.queryByTestId('spending-details-modal')).toBeNull());

  fireEvent.press(screen.getByRole('button', { name: `Tháng ${now.getMonth() + 1}/${now.getFullYear()}` }));
  const menu = within(screen.getByTestId('dropdown-menu'));
  expect(menu.getByRole('button', { name: `Tháng ${previous.getMonth() + 1}/${previous.getFullYear()}` })).toBeTruthy();
  expect(menu.queryByRole('button', { name: 'Tháng 1/2024' })).toBeNull();
  fireEvent.press(menu.getByRole('button', { name: `Tháng ${previous.getMonth() + 1}/${previous.getFullYear()}` }));
  expect(await screen.findByText('100.000 đồng')).toBeTruthy();
  expect(screen.getByRole('button', { name: `Tháng ${previous.getMonth() + 1}/${previous.getFullYear()}` })).toBeTruthy();
  expect(api.getMyNutritionReport).not.toHaveBeenCalledWith(expect.objectContaining({ month: unavailableMonth, timeZone: expect.any(String) }));
});

test('shows green downward arrows when monthly spending decreases', async () => {
  const now = new Date();
  const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const accountCreatedAt = new Date(previous.getFullYear(), previous.getMonth(), 1, 12).toISOString();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const previousMonth = `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, '0')}`;
  api.getMyNutritionReport.mockImplementation(async query => query.month === currentMonth
    ? reportForMonth(currentMonth, spending(100000, 40000, 60000))
    : query.month === previousMonth ? reportForMonth(previousMonth, spending(200000, 80000, 120000)) : { days: [] });

  const screen = render(<DashboardScreen accountCreatedAt={accountCreatedAt} />);

  expect(screen.queryByText('Giảm 100.000đ')).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Nhấn để xem chi tiết' }));
  const details = await screen.findByTestId('spending-details-modal');
  expect(within(details).getByText('Giảm 100.000đ').props.numberOfLines).toBe(1);
  const downwardIndicators = within(details).getAllByTestId('spending-trend-down');
  expect(downwardIndicators).toHaveLength(3);
  expect(downwardIndicators[0].props.children.props.color).toBe(colors.success);
  expect(within(details).queryByTestId('spending-trend-up')).toBeNull();
});

test('does not announce zero percent when no monthly budget is configured', async () => {
  api.getMyPersonalization.mockResolvedValue({ preferences: { monthlyBudgetVnd: null } });
  const screen = render(<DashboardScreen />);

  expect(await within(screen.getByTestId('budget-summary')).findByText('Chưa đặt')).toBeTruthy();
  expect(screen.getByTestId('budget-progress').props.accessibilityValue).toEqual({ text: 'Chưa đặt ngân sách tháng' });
});

test('animates the budget progress after spending loads', async () => {
  const chartAnimation = jest.spyOn(Animated, 'timing').mockImplementation((animatedValue, config) => ({
    start(callback) {
      animatedValue.setValue(config.toValue);
      callback?.({ finished: true });
    },
    stop() {},
  }));
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  api.getMyNutritionReport.mockImplementation(async query => query.month
    ? reportForMonth(month, spending(25000, 10000, 15000))
    : { days: [] });

  const screen = render(<DashboardScreen />);
  await waitFor(() => expect(screen.getByTestId('budget-progress').props.accessibilityValue.now).toBe(1));
  expect(screen.getByTestId('budget-progress').props.accessibilityLabel).toBe('Ngân sách đã sử dụng');
  expect(chartAnimation.mock.calls.some(([, config]) => config.duration === motionDurations.chart && config.useNativeDriver === false)).toBe(true);
});

test('uses a bounded adaptive scale, two-line dates, and selects a chart column with its value label', async () => {
  const today = new Date();
  const dateKey = formatLocalDateKey(today);
  const profile = { mode: 'patient', medicalLimitsConfirmed: true, hardLimits: { proteinG: { min: 20, max: 90 } } };
  const screen = render(<DashboardScreen profile={profile} diaryHasEntries diaryTotals={{ proteinG: 62 }} />);

  const label = `Chất đạm (Protein) ${dateKey}: 62 g · Trong khoảng bạn xác nhận`;
  await waitFor(() => expect(screen.getByRole('button', { name: label })).toBeTruthy());
  expect(screen.getByText('80')).toBeTruthy();
  expect(screen.getByText('60')).toBeTruthy();
  expect(screen.getByText('20')).toBeTruthy();
  expect(screen.getByText(`${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(2, '0')}`)).toBeTruthy();
  const weekday = today.getDay() === 0 ? 'Chủ nhật' : `Thứ ${today.getDay() + 1}`;
  expect(screen.getByText(weekday)).toBeTruthy();

  fireEvent.press(screen.getByRole('button', { name: label }));
  expect(await screen.findByText('62 g')).toBeTruthy();
  expect(screen.getByTestId('nutrient-value-tooltip')).toBeTruthy();
  fireEvent(screen.getByTestId('report-screen'), 'touchStart');
  expect(screen.queryByTestId('nutrient-value-tooltip')).toBeNull();
  expect(screen.queryByText('Giá trị lấy từ các snapshot')).toBeNull();
  expect(screen.queryByText('Nhật ký hôm nay')).toBeNull();
  expect(screen.queryByText('Chỉ số')).toBeNull();
});

test('enlarges the nutrient chart while preserving scrolling for smaller screens', async () => {
  const screen = render(<DashboardScreen />);
  const expectedPlotHeight = Math.max(220, Math.min(340, Math.round(Dimensions.get('window').height * 0.33))) + 34;
  const layoutStyle = StyleSheet.flatten(screen.getByTestId('chart-layout').props.style);

  expect(layoutStyle.height).toBe(expectedPlotHeight);
  expect(screen.getByTestId('report-screen').props.scrollEnabled).toBe(true);
});

test('marks values outside the confirmed profile range and only exposes confirmed patient limits', async () => {
  const today = formatLocalDateKey(new Date());
  const profile = { mode: 'patient', medicalLimitsConfirmed: true, hardLimits: { proteinG: { max: 50 } } };
  const screen = render(<DashboardScreen profile={profile} diaryHasEntries diaryTotals={{ proteinG: 62 }} />);

  expect(await screen.findByRole('button', { name: new RegExp(`Chất đạm \\(Protein\\) ${today}: 62 g · Ngoài giới hạn đã xác nhận`) })).toBeTruthy();
  expect(screen.getByText(/Cột vàng: vượt giới hạn đã xác nhận trong hồ sơ/)).toBeTruthy();
  const legend = screen.getByTestId('chart-legend');
  expect(within(legend).getByText('Trong giới hạn xác nhận')).toBeTruthy();
  expect(within(legend).getByText('Ngoài giới hạn đã xác nhận')).toBeTruthy();
  const rangeWarning = screen.getByTestId('chart-range-warning');
  expect(rangeWarning.props.accessibilityRole).toBe('alert');
  expect(StyleSheet.flatten(rangeWarning.props.style)).toMatchObject({ backgroundColor: '#FFF3D9', borderLeftWidth: 5 });
  expect(StyleSheet.flatten(screen.getByTestId('report-screen').props.contentContainerStyle).paddingBottom).toBeGreaterThanOrEqual(90);
  expect(StyleSheet.flatten(screen.getByText(/Cột vàng: vượt/).props.style)).toMatchObject({ fontSize: 13, fontWeight: '800' });
  const warningBar = await screen.findByTestId('chart-bar-warning');
  expect(StyleSheet.flatten(warningBar.props.style).backgroundColor).toBe(colors.warningChart);

  screen.rerender(<DashboardScreen profile={{ ...profile, medicalLimitsConfirmed: false }} diaryHasEntries diaryTotals={{ proteinG: 62 }} />);
  await waitFor(() => expect(screen.queryByTestId('chart-range-warning')).toBeNull());
});

test('shows the confirmed-range legend and readable notice without warnings', async () => {
  const profile = { mode: 'patient', medicalLimitsConfirmed: true, hardLimits: { proteinG: { max: 80 } } };
  const screen = render(<DashboardScreen profile={profile} diaryHasEntries diaryTotals={{ proteinG: 62 }} />);
  const legend = await screen.findByTestId('chart-legend');
  expect(within(legend).getByText('Trong giới hạn xác nhận')).toBeTruthy();
  expect(within(legend).getByText('Ngoài giới hạn đã xác nhận')).toBeTruthy();
  expect(screen.queryByTestId('chart-range-warning')).toBeNull();
  const rangeNotice = screen.getByText(/Đang đối chiếu theo giới hạn.*Đây là đối chiếu nhật ký, không phải đánh giá y tế\./);
  expect(StyleSheet.flatten(rangeNotice.props.style).fontSize).toBeGreaterThanOrEqual(13);

  screen.rerender(<DashboardScreen profile={{ ...profile, medicalLimitsConfirmed: false }} diaryHasEntries diaryTotals={{ proteinG: 62 }} />);
  const unconfirmedLegend = screen.getByTestId('chart-legend');
  expect(within(unconfirmedLegend).getByText('Lượng dinh dưỡng đã ghi nhận')).toBeTruthy();
  expect(within(unconfirmedLegend).queryByText('Ngoài giới hạn đã xác nhận')).toBeNull();
});

test('does not warn about an unrecorded day that has no nutrient value', async () => {
  const profile = { mode: 'patient', medicalLimitsConfirmed: true, hardLimits: { proteinG: { min: 20 } } };
  const screen = render(<DashboardScreen profile={profile} />);

  expect(await screen.findByText(/Giới hạn chỉ được đối chiếu với ngày có dữ liệu nhật ký/)).toBeTruthy();
  expect(screen.queryByText(/Cột vàng:/)).toBeNull();
  expect(screen.queryByTestId('chart-bar-warning')).toBeNull();
});

test('selects a pie slice, fades that segment, and shows its actual spending amount', async () => {
  jest.spyOn(Animated, 'timing').mockImplementation((animatedValue, config) => ({
    start(callback) {
      animatedValue.setValue(config.toValue);
      callback?.({ finished: true });
    },
    stop() {},
  }));
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  api.getMyNutritionReport.mockImplementation(async query => query.month
    ? reportForMonth(month, spending(24000, 16000, 8000))
    : { days: [] });
  const screen = render(<DashboardScreen />);

  fireEvent.press(screen.getByRole('button', { name: 'Nhấn để xem chi tiết' }));
  const details = await screen.findByTestId('spending-details-modal');
  const modal = within(details);
  const eatOutSlice = await modal.findByLabelText('Chi phí cho bữa ăn bên ngoài');
  expect(eatOutSlice.props.d).toMatch(/^M 56 56 L 56 4/);
  fireEvent.press(eatOutSlice);
  expect(await modal.findByText('Bên ngoài · 16.000đ')).toBeTruthy();
  const tooltip = modal.getByTestId('pie-value-tooltip');
  const tooltipStyle = StyleSheet.flatten(tooltip.props.style);
  expect(tooltipStyle).toEqual(expect.objectContaining({ position: 'absolute' }));
  expect(tooltipStyle.width).toBeLessThan(120);
  expect(tooltipStyle.left).toBeGreaterThan(0);
  expect(tooltipStyle.top).toBeGreaterThan(0);
  expect(Animated.timing.mock.calls.some(([, config]) => config.duration === motionDurations.chart * 2 && config.useNativeDriver === false)).toBe(true);
  expect(modal.getByTestId('expense-slice-eat_out').props.fillOpacity).toBeLessThan(1);
  expect(modal.getByLabelText('Chi phí cho bữa ăn tự chuẩn bị tại nhà')).toBeTruthy();
  fireEvent(details, 'touchStart');
  expect(modal.queryByTestId('pie-value-tooltip')).toBeNull();
  expect(modal.getByTestId('expense-slice-eat_out').props.fillOpacity).toBe(1);
});

test('waits for the 7-day history before mounting any animated nutrient columns', async () => {
  const chartAnimations = jest.spyOn(Animated, 'timing');
  let resolveHistory;
  api.getMyNutritionReport.mockImplementation(query => query.date
    ? new Promise(resolve => { resolveHistory = resolve; })
    : Promise.resolve(reportForMonth(query.month, spending())));
  const pastDays = getRecentLocalDays(new Date(), 7).slice(0, -1);
  const history = pastDays.map((day, index) => ({
    date: day.date,
    hasEntries: true,
    totals: { energyKcal: 250 + index, proteinG: 20 + index, carbohydrateG: 30, fatG: 10, fiberG: 4, sodiumMg: 100 },
  }));
  const screen = render(<DashboardScreen diaryHasEntries diaryTotals={{ proteinG: 55 }} />);

  expect(screen.queryAllByTestId('chart-bar')).toHaveLength(0);
  await act(async () => { resolveHistory({ days: history }); });
  expect(await screen.findAllByTestId('chart-bar')).toHaveLength(7);
  expect(chartAnimations.mock.calls.filter(([, config]) => config.useNativeDriver === true)).toHaveLength(7);
});

test('shows that percentage change has no baseline when the prior month has no spending', async () => {
  const now = new Date();
  const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const accountCreatedAt = new Date(previous.getFullYear(), previous.getMonth(), 1, 12).toISOString();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  api.getMyNutritionReport.mockImplementation(async query => query.month === month
    ? reportForMonth(month, spending(24000, 24000, 0))
    : reportForMonth(query.month, spending()));
  const screen = render(<DashboardScreen accountCreatedAt={accountCreatedAt} />);

  fireEvent.press(screen.getByRole('button', { name: 'Nhấn để xem chi tiết' }));
  const details = await screen.findByTestId('spending-details-modal');
  const newSpendAmount = await within(details).findByText('Mới 24.000đ');
  expect(newSpendAmount.props.numberOfLines).toBe(1);
  expect(within(details).getByText('Mới phát sinh').props.numberOfLines).toBe(1);
  expect(within(details).getByText('mới phát sinh')).toBeTruthy();
});

test('marks chart bars yellow when outside the hospital diet nutrient range from profile', async () => {
  const { cacheHospitalDiets, clearHospitalDietCache } = require('../profile/hospital-diet-display');
  clearHospitalDietCache();
  cacheHospitalDiets([{
    code: 'BT01-X',
    name: 'Chế độ ăn thông thường',
    ageGroup: 'adult',
    guidelines: {
      energyKcal: { min: 1800, max: 2000 },
      macros: { protein: { min: 55, max: 70 }, fat: { min: 40, max: 55 }, carbohydrate: { min: 220, max: 280 } },
      fiberG: { min: 20, max: 25 },
    },
  }]);
  try {
    const profile = { mode: 'healthy', hospitalDietCode: 'BT01-X', age: 30, weightKg: 60, heightCm: 170 };
    const screen = render(<DashboardScreen profile={profile} diaryHasEntries diaryTotals={{ proteinG: 120 }} />);
    const warningBar = await screen.findByTestId('chart-bar-warning');
    expect(StyleSheet.flatten(warningBar.props.style).backgroundColor).toBe(colors.warningChart);
    expect(screen.getByTestId('chart-range-warning')).toBeTruthy();
    const minLine = screen.getByTestId('chart-range-min-line');
    const maxLine = screen.getByTestId('chart-range-max-line');
    expect(StyleSheet.flatten(minLine.props.style).borderTopWidth).toBe(1.5);
    expect(StyleSheet.flatten(maxLine.props.style).borderTopWidth).toBe(1.5);
    expect(screen.getByTestId('chart-legend-range-line')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByTestId('chart-legend').props.style).justifyContent).toBe('center');

    // Even when logged protein is below the diet range (15g < 55-70g), both range lines still appear.
    screen.rerender(<DashboardScreen profile={profile} diaryHasEntries diaryTotals={{ proteinG: 15 }} />);
    expect(screen.getByTestId('chart-range-min-line')).toBeTruthy();
    expect(screen.getByTestId('chart-range-max-line')).toBeTruthy();
  } finally {
    clearHospitalDietCache();
  }
});

test('uses larger readable font sizes inside the budget spending details modal', async () => {
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  api.getMyNutritionReport.mockImplementation(async query => query.month === currentMonth
    ? reportForMonth(currentMonth, spending(150000, 90000, 60000))
    : { days: [] });
  const screen = render(<DashboardScreen />);
  fireEvent.press(screen.getByRole('button', { name: 'Nhấn để xem chi tiết' }));
  const details = await screen.findByTestId('spending-details-modal');
  expect(StyleSheet.flatten(within(details).getByText('Chi theo ngân sách').props.style).fontSize).toBeGreaterThanOrEqual(16);
  expect(StyleSheet.flatten(within(details).getByText('Tối đa/ngày').props.style).fontSize).toBeGreaterThanOrEqual(14);
  expect(StyleSheet.flatten(within(details).getByText('Mức tham khảo, chia đều từ ngân sách tháng.').props.style).fontSize).toBeGreaterThanOrEqual(13);
});
