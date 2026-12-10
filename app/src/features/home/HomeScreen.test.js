import React from 'react';
import { fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import HomeScreen from './HomeScreen';
import { api } from '../../services/api';
import { formatLocalDateKey, getLocalWeek } from '../diary/diary-history.cjs';
import { formatDateLabel, formatWeekdayLabel, monthLabel } from './home-calendar.cjs';

jest.mock('../../services/api', () => ({ api: { getMyMealEntries: jest.fn() } }));

const totals = { energyKcal: 195, proteinG: 9, carbohydrateG: 22, fatG: 4, fiberG: 3, sodiumMg: 100 };
const calendarToday = new Date(2026, 10, 25, 12);

beforeEach(() => {
  api.getMyMealEntries.mockReset();
  api.getMyMealEntries.mockImplementation(async ({ date }) => ({ date, items: [], hasEntries: false, totals: null }));
});

test('groups six illustrated shortcuts by priority and routes them to matching features', () => {
  const onNavigate = jest.fn();
  const screen = render(<HomeScreen onNavigate={onNavigate} />);

  expect(screen.queryByRole('button', { name: 'Đặt khám' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Lịch hẹn' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Hồ sơ y tế' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Thực đơn' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Quét XN máu' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Kho dữ liệu' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Nhật ký' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Đi chợ' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Cá nhân hóa' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Trợ lý AI' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Hướng dẫn' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Bác sĩ' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Báo cáo' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Thông báo' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Cài đặt' })).toBeTruthy();
  expect(screen.queryByLabelText('Tìm món ăn và ghi nhật ký')).toBeNull();
  expect(screen.getByRole('button', { name: 'Mở báo cáo tổng quát' })).toBeTruthy();
  expect(within(screen.getByTestId('primary-shortcuts')).getAllByRole('button').map(button => button.props.accessibilityLabel)).toEqual(['Thực đơn', 'Nhật ký', 'Đi chợ']);
  expect(within(screen.getByTestId('secondary-shortcuts')).getAllByRole('button').map(button => button.props.accessibilityLabel)).toEqual(['Hồ sơ y tế', 'Quét XN máu', 'Trợ lý AI', 'Hướng dẫn']);
  for (const target of ['planner', 'diary', 'grocery', 'medical-record', 'blood-scan', 'chat', 'settings-help']) {
    const iconContainer = screen.getByTestId(`shortcut-icon-${target}`);
    const svg = iconContainer.findByProps({ testID: `home-feature-icon-${target}` });
    expect(svg.props.viewBox).toBe('0 0 40 40');
    expect(svg.props.accessibilityElementsHidden).toBe(true);
    expect(svg.props.importantForAccessibility).toBe('no-hide-descendants');
  }
  expect(StyleSheet.flatten(screen.getByTestId('shortcut-section').props.style).backgroundColor).toBe('#EEF4FF');
  expect(screen.getByTestId('home-dashboard-icon')).toBeTruthy();

  fireEvent.press(screen.getByRole('button', { name: 'Quét XN máu' }));
  expect(onNavigate).toHaveBeenCalledWith('blood-scan');

  fireEvent.press(screen.getByRole('button', { name: 'Đi chợ' }));
  expect(onNavigate).toHaveBeenCalledWith('grocery');

  fireEvent.press(screen.getByRole('button', { name: 'Trợ lý AI' }));
  expect(onNavigate).toHaveBeenCalledWith('chat');
});

test('opens the help center from the Home guide shortcut', () => {
  const onNavigate = jest.fn();
  const screen = render(<HomeScreen onNavigate={onNavigate} />);

  fireEvent.press(screen.getByRole('button', { name: 'Hướng dẫn' }));
  expect(onNavigate).toHaveBeenCalledWith('settings-help');
});

test('keeps the month day selector visible on Home with a bounded horizontal strip', () => {
  const screen = render(<HomeScreen onNavigate={jest.fn()} />);
  const today = new Date();
  const weekday = formatWeekdayLabel(today);
  const dayStrip = screen.UNSAFE_getByProps({ accessibilityLabel: 'Các ngày trong tháng' });

  expect(StyleSheet.flatten(dayStrip.props.style)).toMatchObject({ height: 72, flexGrow: 0, flexShrink: 0 });
  expect(dayStrip.props).toMatchObject({
    horizontal: true,
    nestedScrollEnabled: true,
    directionalLockEnabled: true,
    accessibilityHint: 'Vuốt ngang để xem các ngày khác trong tháng',
  });
  expect(screen.getByRole('tab', { name: `${weekday} ${today.getDate()}` })).toBeTruthy();
});

test('opens account-bounded month options and changes Home month without navigating away', () => {
  const onNavigate = jest.fn();
  const screen = render(<HomeScreen onNavigate={onNavigate} account={{ createdAt: '2024-03-18T08:30:00.000Z' }} />);
  const currentDate = new Date();
  const currentMonth = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`;
  const currentLabel = monthLabel(currentMonth);

  expect(screen.getByText(currentLabel)).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Tháng đang chọn' }));
  expect(screen.getByRole('button', { name: 'Tháng 3/2024' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Tháng 2/2024' })).toBeNull();

  fireEvent.press(screen.getByRole('button', { name: 'Tháng 3/2024' }));
  expect(screen.getByText('Tháng 3/2024')).toBeTruthy();
  expect(screen.getByRole('tab', { name: `${formatWeekdayLabel(new Date(2024, 2, 1, 12))} 1` })).toBeTruthy();
  expect(screen.getByRole('tab', { name: `${formatWeekdayLabel(new Date(2024, 2, 17, 12))} 17` })).toBeTruthy();
  const lastDay = `${formatWeekdayLabel(new Date(2024, 2, 31, 12))} 31`;
  expect(screen.getByRole('tab', { name: lastDay })).toBeTruthy();
  expect(screen.getAllByRole('tab')).toHaveLength(31);
  fireEvent.press(screen.getByRole('tab', { name: lastDay }));
  expect(screen.getByRole('tab', { name: lastDay }).props.accessibilityState).toMatchObject({ selected: true });
  expect(onNavigate).not.toHaveBeenCalled();
});

test('does not offer future days in the current month on Home', () => {
  const screen = render(<HomeScreen onNavigate={jest.fn()} today={calendarToday} />);

  expect(screen.getByRole('tab', { name: `${formatWeekdayLabel(new Date(2026, 10, 25, 12))} 25` })).toBeTruthy();
  expect(screen.queryByRole('tab', { name: `${formatWeekdayLabel(new Date(2026, 10, 26, 12))} 26` })).toBeNull();
});

test('closes the month list when tapping outside it', () => {
  const screen = render(<HomeScreen onNavigate={jest.fn()} />);

  fireEvent.press(screen.getByRole('button', { name: 'Tháng đang chọn' }));
  expect(screen.getByTestId('dropdown-menu').props.accessibilityLabel).toBe('Chọn tháng');
  fireEvent.press(screen.getByRole('button', { name: 'Đóng danh sách lựa chọn' }));

  expect(screen.queryByTestId('dropdown-menu')).toBeNull();
});

test('uses the signed-in profile name instead of a fixed sample identity', () => {
  const screen = render(<HomeScreen onNavigate={jest.fn()} profile={{ username: 'Linh Nguyen' }} account={{ email: 'sample@example.test' }} />);
  expect(screen.getByText('Linh Nguyen')).toBeTruthy();
  expect(screen.queryByText('Kiên Phạm')).toBeNull();
  expect(screen.queryByText('Thực đơn demo đã sẵn sàng')).toBeNull();
});

test('loads the selected local calendar date and shows its API diary response', async () => {
  const screen = render(<HomeScreen onNavigate={jest.fn()} today={calendarToday} diary={[
    { id: 'meal-1', mealType: 'BREAKFAST', foodName: 'Cơm gạo lứt', nutrients: { energyKcal: 195 } },
  ]} />);

  expect(screen.getByText('Cơm gạo lứt')).toBeTruthy();
  expect(screen.getByText('195 kcal')).toBeTruthy();
  expect(screen.getAllByText('Chưa ghi món ăn')).toHaveLength(3);

  const now = calendarToday;
  const target = getLocalWeek(now).find(day => day.date !== formatLocalDateKey(now));
  api.getMyMealEntries.mockResolvedValueOnce({ date: target.date, hasEntries: true, items: [
    { id: 'history-entry', mealType: 'LUNCH', foodName: 'Canh bí đỏ', nutrients: { energyKcal: 85 } },
  ], totals });
  fireEvent.press(screen.getByRole('tab', { name: `${formatWeekdayLabel(target.dateObject)} ${target.dateObject.getDate()}` }));

  await waitFor(() => expect(screen.getByText('Canh bí đỏ')).toBeTruthy());
  expect(screen.getByText('85 kcal')).toBeTruthy();
  expect(api.getMyMealEntries).toHaveBeenCalledWith({ date: target.date, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
});

test('shows every meal slot for a historical day with no diary entries', async () => {
  const todayKey = formatLocalDateKey(calendarToday);
  const target = getLocalWeek(calendarToday).find(day => day.date < todayKey);
  const screen = render(<HomeScreen onNavigate={jest.fn()} today={calendarToday} />);

  fireEvent.press(screen.getByRole('tab', { name: `${formatWeekdayLabel(target.dateObject)} ${target.dateObject.getDate()}` }));

  await waitFor(() => expect(api.getMyMealEntries).toHaveBeenLastCalledWith({
    date: target.date,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  }));
  expect(screen.getByText('Bữa sáng')).toBeTruthy();
  expect(screen.getByText('Bữa trưa')).toBeTruthy();
  expect(screen.getByText('Bữa phụ')).toBeTruthy();
  expect(screen.getByText('Bữa tối')).toBeTruthy();
  expect(screen.getAllByText('Chưa ghi món ăn')).toHaveLength(4);
});

test('uses distinct icons for lunch, snack, and dinner', () => {
  const screen = render(<HomeScreen onNavigate={jest.fn()} today={calendarToday} />);

  expect(screen.getByTestId('home-meal-icon-lunch-salad')).toBeTruthy();
  expect(screen.getByTestId('home-meal-icon-snack-apple')).toBeTruthy();
  expect(screen.getByTestId('home-meal-icon-dinner-moon')).toBeTruthy();
});

test('keeps timeline rails within their meal rows instead of expanding to full height', () => {
  const screen = render(<HomeScreen onNavigate={jest.fn()} today={calendarToday} />);
  const rails = screen.getAllByTestId(/^home-timeline-rail-/);
  const lines = screen.getAllByTestId(/^home-timeline-line-/);

  expect(rails).toHaveLength(4);
  expect(lines).toHaveLength(4);
  for (const rail of rails) {
    const style = StyleSheet.flatten(rail.props.style);
    expect(style.height).toBeUndefined();
    expect(style.alignSelf).toBe('stretch');
  }
  expect(StyleSheet.flatten(lines[0].props.style)).toMatchObject({ top: '50%', bottom: 0 });
  expect(StyleSheet.flatten(lines[1].props.style)).toMatchObject({ top: 0, bottom: 0 });
  expect(StyleSheet.flatten(lines[3].props.style)).toMatchObject({ top: 0, height: '50%' });
});

test('shows a recorded snack in its slot without an extra empty snack row', () => {
  const screen = render(<HomeScreen onNavigate={jest.fn()} today={calendarToday} diary={[
    { id: 'snack-1', mealType: 'SNACK', foodName: 'Sữa chua', nutrients: { energyKcal: 95 } },
  ]} />);

  expect(screen.getByText('Sữa chua')).toBeTruthy();
  expect(screen.queryByText('Bữa phụ')).toBeNull();
});

test('shows an error instead of empty state and retries the selected historical date', async () => {
  const screen = render(<HomeScreen onNavigate={jest.fn()} today={calendarToday} />);
  const now = calendarToday;
  const target = getLocalWeek(now).find(day => day.date !== formatLocalDateKey(now));
  api.getMyMealEntries.mockRejectedValueOnce(new Error('API đang ngoại tuyến.'));
  fireEvent.press(screen.getByRole('tab', { name: `${formatWeekdayLabel(target.dateObject)} ${target.dateObject.getDate()}` }));

  await waitFor(() => expect(screen.getByText(new RegExp(`Không tải được nhật ký ngày ${formatDateLabel(target.date)}`))).toBeTruthy());
  api.getMyMealEntries.mockResolvedValueOnce({ date: target.date, hasEntries: true, items: [
    { id: 'retry-entry', mealType: 'DINNER', foodName: 'Đậu hũ sốt cà', nutrients: { energyKcal: 120 } },
  ], totals });
  fireEvent.press(screen.getByRole('button', { name: 'Thử lại' }));
  await waitFor(() => expect(screen.getByText('Đậu hũ sốt cà')).toBeTruthy());
});

test('ignores a late response after the user selects a different calendar day', async () => {
  jest.useFakeTimers({ now: new Date(2026, 10, 25, 12) });
  try {
    const now = new Date();
    const targets = getLocalWeek(now).filter(day => day.date !== formatLocalDateKey(now)).slice(0, 2);
    let resolveFirst;
    api.getMyMealEntries.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
      .mockImplementationOnce(async ({ date }) => ({ date, items: [
        { id: 'newest-entry', mealType: 'LUNCH', foodName: 'Ngày vừa chọn', nutrients: { energyKcal: 110 } },
      ], totals }));
    const screen = render(<HomeScreen onNavigate={jest.fn()} />);

    fireEvent.press(screen.getByRole('tab', { name: `${formatWeekdayLabel(targets[0].dateObject)} ${targets[0].dateObject.getDate()}` }));
    fireEvent.press(screen.getByRole('tab', { name: `${formatWeekdayLabel(targets[1].dateObject)} ${targets[1].dateObject.getDate()}` }));
    await waitFor(() => expect(screen.getByText('Ngày vừa chọn')).toBeTruthy());

    resolveFirst({ date: targets[0].date, hasEntries: true, items: [
      { id: 'stale-entry', mealType: 'LUNCH', foodName: 'Ngày cũ', nutrients: { energyKcal: 90 } },
    ], totals });
    await waitFor(() => expect(screen.queryByText('Ngày cũ')).toBeNull());
    expect(screen.getByText('Ngày vừa chọn')).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});

test('passes the selected calendar date when opening diary from a timeline slot, and opens today from the shortcut', async () => {
  const onNavigate = jest.fn();
  const target = getLocalWeek(calendarToday).find(day => day.date < formatLocalDateKey(calendarToday));
  const screen = render(<HomeScreen onNavigate={onNavigate} today={calendarToday} />);

  fireEvent.press(screen.getByRole('button', { name: 'Nhật ký' }));
  expect(onNavigate).toHaveBeenLastCalledWith('diary');

  fireEvent.press(screen.getByRole('tab', { name: `${formatWeekdayLabel(target.dateObject)} ${target.dateObject.getDate()}` }));
  await waitFor(() => expect(api.getMyMealEntries).toHaveBeenLastCalledWith({
    date: target.date,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  }));
  fireEvent.press(screen.getByText('Bữa sáng'));
  expect(onNavigate).toHaveBeenLastCalledWith('diary', { date: target.date });
});

test('displays configured meal reminder times for unlogged meals on Home', () => {
  const screen = render(<HomeScreen
    onNavigate={jest.fn()}
    today={calendarToday}
    diary={[
      { id: 'meal-1', mealType: 'LUNCH', foodName: 'Cơm tấm', nutrients: { energyKcal: 450 } },
    ]}
    mealReminders={{
      enabled: true,
      meals: {
        BREAKFAST: { enabled: true, time: '07:15' },
        LUNCH: { enabled: true, time: '12:45' },
        SNACK: { enabled: true, time: '16:10' },
        DINNER: { enabled: true, time: '19:20' },
      },
    }}
  />);

  expect(screen.getByText('07:15')).toBeTruthy();
  expect(screen.getByText('16:10')).toBeTruthy();
  expect(screen.getByText('19:20')).toBeTruthy();
  // Logged meal keeps its slot time
  expect(screen.getByText('12:00')).toBeTruthy();
});
