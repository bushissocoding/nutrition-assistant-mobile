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
  api.getMyNutritionReport.mockImplementation(async query => query.month === currentMonth
    ? reportForMonth(query.month, spending(150000, 90000, 60000))
    : query.month === previousMonth ? reportForMonth(query.month, spending(100000, 50000, 50000)) : { days: [] });

  const screen = render(<DashboardScreen accountCreatedAt={accountCreatedAt} />);

  expect(screen.getByRole('header', { name: 'Báo cáo' })).toBeTruthy();
  const budgetHeading = screen.getByRole('header', { name: 'Ngân sách' });
  const chartHeading = screen.getByRole('header', { name: 'Dinh dưỡng 7 ngày gần nhất' });
  expect(StyleSheet.flatten(chartHeading.props.style).fontSize).toBe(StyleSheet.flatten(budgetHeading.props.style).fontSize);
  const monthPickerStyle = StyleSheet.flatten(screen.getByRole('button', { name: `Tháng ${now.getMonth() + 1}/${now.getFullYear()}` }).props.style);
  const metricPickerStyle = StyleSheet.flatten(screen.getByRole('button', { name: 'Chỉ số đang xem: Protein' }).props.style);
  expect(metricPickerStyle.minHeight).toBe(monthPickerStyle.minHeight);
  expect(metricPickerStyle.paddingHorizontal).toBe(monthPickerStyle.paddingHorizontal);
  expect(await screen.findByText(/Ngân sách 3\.000\.000 đồng/)).toBeTruthy();
  expect(screen.getByText('150.000 đồng')).toBeTruthy();
  expect(screen.getByText('Tăng 50.000 đồng so với tháng trước')).toBeTruthy();
  expect(screen.getByText('Tăng 50% so với tháng trước')).toBeTruthy();
  expect(screen.getByText('tăng 80%')).toBeTruthy();
  expect(screen.getByText('tăng 20%')).toBeTruthy();
  const upwardIndicators = screen.getAllByTestId('spending-trend-up');
  expect(upwardIndicators).toHaveLength(4);
  expect(upwardIndicators[0].props.children.props.color).toBe(colors.danger);
  expect(api.getMyNutritionReport).toHaveBeenCalledWith(expect.objectContaining({ month: currentMonth, timeZone: expect.any(String) }));
  expect(api.getMyNutritionReport).toHaveBeenCalledWith(expect.objectContaining({ month: previousMonth, timeZone: expect.any(String) }));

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

  expect(await screen.findByText('Giảm 100.000 đồng so với tháng trước')).toBeTruthy();
  expect(await screen.findByText(/Ngân sách 3\.000\.000 đồng/)).toBeTruthy();
  const downwardIndicators = screen.getAllByTestId('spending-trend-down');
  expect(downwardIndicators).toHaveLength(4);
  expect(downwardIndicators[0].props.children.props.color).toBe(colors.success);
  expect(screen.queryByTestId('spending-trend-up')).toBeNull();
});

test('uses a bounded adaptive scale, two-line dates, and selects a chart column with its value label', async () => {
  const today = new Date();
  const dateKey = formatLocalDateKey(today);
  const profile = { mode: 'patient', medicalLimitsConfirmed: true, hardLimits: { proteinG: { min: 20, max: 90 } } };
  const screen = render(<DashboardScreen profile={profile} diaryHasEntries diaryTotals={{ proteinG: 62 }} />);

  const label = `Protein ${dateKey}: 62 g · Trong khoảng bạn xác nhận`;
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

test('expands the chart to the available display height while preserving a minimum plot size', async () => {
  const screen = render(<DashboardScreen />);
  const expectedPlotHeight = Math.max(156, Math.min(340, Dimensions.get('window').height - 610)) + 34;
  const layoutStyle = StyleSheet.flatten(screen.getByTestId('chart-layout').props.style);

  expect(layoutStyle.height).toBe(expectedPlotHeight);
});

test('marks values outside the confirmed profile range and only exposes confirmed patient limits', async () => {
  const today = formatLocalDateKey(new Date());
  const profile = { mode: 'patient', medicalLimitsConfirmed: true, hardLimits: { proteinG: { max: 50 } } };
  const screen = render(<DashboardScreen profile={profile} diaryHasEntries diaryTotals={{ proteinG: 62 }} />);

  expect(await screen.findByRole('button', { name: new RegExp(`Protein ${today}: 62 g · Ngoài giới hạn đã xác nhận`) })).toBeTruthy();
  expect(screen.getByText(/Cột đỏ: vượt giới hạn đã xác nhận trong hồ sơ/)).toBeTruthy();
  expect(await screen.findByTestId('chart-bar-danger')).toBeTruthy();

  screen.rerender(<DashboardScreen profile={{ ...profile, medicalLimitsConfirmed: false }} diaryHasEntries diaryTotals={{ proteinG: 62 }} />);
  await waitFor(() => expect(screen.queryByText('Cột đỏ: vượt giới hạn đã xác nhận trong hồ sơ')).toBeNull());
});

test('does not warn about an unrecorded day that has no nutrient value', async () => {
  const profile = { mode: 'patient', medicalLimitsConfirmed: true, hardLimits: { proteinG: { min: 20 } } };
  const screen = render(<DashboardScreen profile={profile} />);

  expect(await screen.findByText(/Giới hạn chỉ được đối chiếu với ngày có dữ liệu nhật ký/)).toBeTruthy();
  expect(screen.queryByText(/Cột đỏ:/)).toBeNull();
  expect(screen.queryByTestId('chart-bar-danger')).toBeNull();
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

  const eatOutSlice = await screen.findByLabelText('Chi tiêu ăn ngoài');
  expect(eatOutSlice.props.d).toMatch(/^M 56 56 L 56 4/);
  fireEvent.press(eatOutSlice);
  expect(await screen.findByText('Ăn ngoài · 16.000 đồng')).toBeTruthy();
  const tooltip = screen.getByTestId('pie-value-tooltip');
  const tooltipStyle = StyleSheet.flatten(tooltip.props.style);
  expect(tooltipStyle).toEqual(expect.objectContaining({ position: 'absolute' }));
  expect(tooltipStyle.width).toBeLessThan(120);
  expect(tooltipStyle.left).toBeGreaterThan(0);
  expect(tooltipStyle.top).toBeGreaterThan(0);
  expect(Animated.timing.mock.calls.some(([, config]) => config.duration === motionDurations.chart * 2 && config.useNativeDriver === false)).toBe(true);
  expect(screen.getByTestId('expense-slice-eat_out').props.fillOpacity).toBeLessThan(1);
  expect(screen.getByLabelText('Chi tiêu tự nấu')).toBeTruthy();
  fireEvent(screen.getByTestId('report-screen'), 'touchStart');
  expect(screen.queryByTestId('pie-value-tooltip')).toBeNull();
  expect(screen.getByTestId('expense-slice-eat_out').props.fillOpacity).toBe(1);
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

  expect(await screen.findByText('Tăng 24.000 đồng so với tháng trước')).toBeTruthy();
  expect(screen.getByText('—% · tháng trước chưa có chi tiêu')).toBeTruthy();
  expect(screen.getByText('mới phát sinh')).toBeTruthy();
});
