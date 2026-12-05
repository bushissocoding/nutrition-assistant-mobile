import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import MotionPressable from '../../shared/components/MotionPressable';
import { api } from '../../services/api';
import { colors, radius, spacing } from '../../theme/tokens';
import { motionCurves, motionDurations, useReducedMotion } from '../../theme/motion';
import DropdownMenu from '../../shared/components/DropdownMenu';
import { formatLocalDateKey, getRecentLocalDays, loadDiaryHistory } from '../diary/diary-history.cjs';
import { aggregateMonthlySpending, compareAmounts, getBudgetAllocation, getMonthOptions, getNiceChartScale, getPreviousMonth, validateMonthlyReport } from './report-model.cjs';
import { NUTRIENTS } from '../profile/profile-model.cjs';

const MAX_BAR_HEIGHT = 132;
const CHART_LABEL_HEIGHT = 34;
const metrics = [
  { key: 'proteinG', label: 'Protein', unit: 'g', icon: 'leaf' },
  { key: 'fatG', label: 'Lipid', unit: 'g', icon: 'droplets' },
  { key: 'fiberG', label: 'Chất xơ', unit: 'g', icon: 'wheat' },
  { key: 'carbohydrateG', label: 'Glucid', unit: 'g', icon: 'chart-no-axes-column' },
  { key: 'energyKcal', label: 'Năng lượng', unit: 'kcal', icon: 'zap' },
];
const expenseColors = { eat_out: '#59BDF0', home_cooked: colors.primary };

const AnimatedChartBar = memo(function AnimatedChartBar({ height, chartHeight, reducedMotion, danger }) {
  const clamped = Math.min(chartHeight, Math.max(0, height));
  const targetTranslateY = chartHeight - clamped;
  const translateY = useRef(new Animated.Value(reducedMotion ? targetTranslateY : chartHeight)).current;

  useEffect(() => {
    if (reducedMotion) {
      translateY.setValue(targetTranslateY);
      return undefined;
    }
    const animation = Animated.timing(translateY, {
      toValue: targetTranslateY,
      duration: motionDurations.chart,
      easing: motionCurves.easeOut,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [reducedMotion, targetTranslateY, translateY]);

  return (
    <View style={[styles.chartBarMask, { height: chartHeight }]}>
      <Animated.View
        testID={danger ? 'chart-bar-danger' : 'chart-bar'}
        style={[styles.chartBar, danger && styles.chartBarDanger, { height: chartHeight, transform: [{ translateY }] }]}
      />
    </View>
  );
});

function rounded(value) {
  return Math.round(Number(value) || 0);
}

function formatMoney(value) {
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(value)} đồng`;
}

function formatMoneyAmount(value) {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(value);
}

function formatPercent(value) {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(Math.abs(value));
}

function formatWeekday(date) {
  return date.getDay() === 0 ? 'Chủ nhật' : `Thứ ${date.getDay() + 1}`;
}

function formatDayMonth(date) {
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function formatAxisValue(value) {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(value);
}

function getConfirmedRange(profile, metricKey) {
  if (profile?.mode !== 'patient' || profile.medicalLimitsConfirmed !== true) return null;
  const range = profile.hardLimits?.[metricKey];
  if (!range || (range.min === undefined && range.max === undefined)) return null;
  if ((range.min !== undefined && (!Number.isFinite(range.min) || range.min < 0))
    || (range.max !== undefined && (!Number.isFinite(range.max) || range.max < 0))
    || (range.min !== undefined && range.max !== undefined && range.min > range.max)) return null;
  return range;
}

function valueOutsideRange(value, range) {
  return range && Number.isFinite(value)
    && ((range.min !== undefined && value < range.min) || (range.max !== undefined && value > range.max));
}

function getSpendingTrend(current, previous) {
  const change = compareAmounts(current, previous);
  if (!change || change.difference === 0) return null;
  return change.difference > 0 ? 'up' : 'down';
}

function sectorPath(cx, cy, radiusValue, startAngle, endAngle) {
  const toPoint = angle => {
    const radians = (angle * Math.PI) / 180;
    return { x: cx + radiusValue * Math.cos(radians), y: cy + radiusValue * Math.sin(radians) };
  };
  const start = toPoint(startAngle);
  if (endAngle - startAngle >= 360) {
    const opposite = toPoint(startAngle + 180);
    return `M ${cx} ${cy} L ${start.x} ${start.y} A ${radiusValue} ${radiusValue} 0 1 1 ${opposite.x} ${opposite.y} A ${radiusValue} ${radiusValue} 0 1 1 ${start.x} ${start.y} Z`;
  }
  const end = toPoint(endAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${radiusValue} ${radiusValue} 0 ${largeArc} 1 ${end.x} ${end.y} Z`;
}

function PieSlice({ source, spending, startAngle, endAngle, reveal, selected, onSelect }) {
  const value = source === 'eat_out' ? spending.eatOutVnd : spending.homeCookedVnd;
  if (value <= 0) return null;
  const revealedEnd = Math.min(endAngle, -90 + 360 * reveal);
  if (revealedEnd <= startAngle) return null;
  const label = source === 'eat_out' ? 'Chi tiêu ăn ngoài' : 'Chi tiêu tự nấu';
  const common = {
    testID: `expense-slice-${source}`,
    accessible: true,
    accessibilityRole: 'button',
    accessibilityLabel: label,
    fill: expenseColors[source],
    fillOpacity: selected ? 0.5 : 1,
    onPress: onSelect,
  };
  return <Path {...common} d={sectorPath(56, 56, 52, startAngle, revealedEnd)} />;
}

function getPieTooltipPosition(source, spending) {
  const eatOutShare = spending.eatOutVnd / spending.totalVnd;
  const startAngle = source === 'eat_out' ? -90 : -90 + 360 * eatOutShare;
  const endAngle = source === 'eat_out' ? -90 + 360 * eatOutShare : 270;
  const middleRadians = ((startAngle + endAngle) / 2 * Math.PI) / 180;
  const chartScale = 108 / 112;
  const anchorX = (56 + 39 * Math.cos(middleRadians)) * chartScale;
  const anchorY = (56 + 39 * Math.sin(middleRadians)) * chartScale;
  return {
    left: Math.max(0, Math.min(24, anchorX - 48)),
    top: Math.max(0, Math.min(66, anchorY - 38)),
  };
}

function ExpensePie({ spending, selectedSource, reveal, onSelect }) {
  const hasSpending = spending && spending.totalVnd > 0;
  const eatOutShare = hasSpending ? spending.eatOutVnd / spending.totalVnd : 0;
  return (
    <View style={styles.pieColumn}>
      <View style={styles.pieChartFrame}>
        <Svg accessibilityLabel="Tỷ lệ chi tiêu" width={108} height={108} viewBox="0 0 112 112">
          {!hasSpending && <Circle cx={56} cy={56} r={52} fill={colors.softBlue} />}
          {hasSpending && <Circle cx={56} cy={56} r={52} fill={colors.softBlue} />}
          {hasSpending && <>
            <PieSlice source="eat_out" spending={spending} startAngle={-90} endAngle={-90 + 360 * eatOutShare} reveal={reveal} selected={selectedSource === 'eat_out'} onSelect={() => onSelect('eat_out')} />
            <PieSlice source="home_cooked" spending={spending} startAngle={-90 + 360 * eatOutShare} endAngle={270} reveal={reveal} selected={selectedSource === 'home_cooked'} onSelect={() => onSelect('home_cooked')} />
          </>}
        </Svg>
        {selectedSource && hasSpending && <View pointerEvents="none" testID="pie-value-tooltip" accessibilityLiveRegion="polite" style={[styles.pieTooltip, getPieTooltipPosition(selectedSource, spending)]}>
          <Text style={styles.pieTooltipText}>{selectedSource === 'eat_out' ? 'Ăn ngoài' : 'Tự nấu'} · {formatMoney(selectedSource === 'eat_out' ? spending.eatOutVnd : spending.homeCookedVnd)}</Text>
        </View>}
      </View>
      <View style={styles.pieLegend}>
        <View style={styles.legendRow}><View style={[styles.legendDot, { backgroundColor: expenseColors.eat_out }]} /><Text style={styles.legendText}>Ăn ngoài</Text></View>
        <View style={styles.legendRow}><View style={[styles.legendDot, { backgroundColor: expenseColors.home_cooked }]} /><Text style={styles.legendText}>Tự nấu</Text></View>
      </View>
      {!hasSpending && <Text style={styles.noExpenseText}>Chưa có chi tiêu</Text>}
    </View>
  );
}

function BudgetDonut({ spending, budgetVnd, budgetLoading, budgetError }) {
  const usedVnd = spending?.totalVnd ?? 0;
  const ratio = Number.isSafeInteger(budgetVnd) && budgetVnd > 0 ? Math.min(1, usedVnd / budgetVnd) : 0;
  const accessibilityValue = budgetVnd > 0 && spending
    ? { min: 0, max: 100, now: Math.round(ratio * 100) }
    : { text: budgetError ? 'Không tải được ngân sách tháng' : budgetLoading ? 'Đang tải ngân sách tháng' : budgetVnd === null ? 'Chưa đặt ngân sách tháng' : 'Chưa có dữ liệu chi tiêu tháng' };
  const circumference = 2 * Math.PI * 45;
  return <View
    testID="budget-progress"
    style={styles.budgetDonut}
    accessible
    accessibilityRole="progressbar"
    accessibilityLabel="Ngân sách đã sử dụng"
    accessibilityValue={accessibilityValue}
  >
    <Svg width={120} height={120} viewBox="0 0 120 120" accessibilityElementsHidden>
      <Circle cx={60} cy={60} r={45} fill="none" stroke={colors.trackBg} strokeWidth={8} />
      <Circle
        cx={60}
        cy={60}
        r={45}
        fill="none"
        stroke={ratio < 1 ? '#E0A34F' : colors.danger}
        strokeWidth={8}
        strokeLinecap="round"
        strokeDasharray={`${circumference} ${circumference}`}
        strokeDashoffset={circumference * (1 - ratio)}
        rotation={-90}
        origin="60, 60"
      />
    </Svg>
    <View pointerEvents="none" style={styles.budgetDonutCenter}>
      <Text style={styles.budgetDonutAmount}>{spending ? formatMoneyAmount(usedVnd) : '—'}</Text>
      <Text style={styles.budgetDonutCaption}>đã dùng</Text>
    </View>
  </View>;
}

function summarizeChange(current, previous, hasPrevious, previousError, includeComparedText = false) {
  if (!hasPrevious) return { amount: 'Chưa có tháng trước trong tài khoản', percent: '—% · chưa có dữ liệu tháng trước', category: 'chưa có tháng trước' };
  if (previousError) return { amount: 'Không tải được dữ liệu tháng trước', percent: '—% · không tải được tháng trước', category: 'chưa tải được' };
  const change = compareAmounts(current, previous);
  if (!change) return { amount: 'Chưa có dữ liệu chi tiêu', percent: '—%', category: 'chưa có dữ liệu' };
  if (change.percent === null) return {
    amount: `${includeComparedText ? 'Tăng ' : 'Mới phát sinh '}${formatMoney(change.difference)}${includeComparedText ? ' so với tháng trước' : ''}`,
    percent: '—% · tháng trước chưa có chi tiêu',
    category: 'mới phát sinh',
  };
  if (change.difference === 0) return { amount: 'Không đổi so với tháng trước', percent: 'Không đổi (0%) so với tháng trước', category: 'không đổi (0%)' };
  const direction = change.difference > 0 ? 'Tăng' : 'Giảm';
  const percentDirection = change.percent > 0 ? 'Tăng' : 'Giảm';
  const categoryDirection = change.percent > 0 ? 'tăng' : 'giảm';
  return {
    amount: `${direction} ${formatMoney(Math.abs(change.difference))} so với tháng trước`,
    percent: `${percentDirection} ${formatPercent(change.percent)}% so với tháng trước`,
    category: `${categoryDirection} ${formatPercent(change.percent)}%`,
  };
}

function SummaryRow({ label, value, emphasized = false, trend = null, tone = null }) {
  return <View style={styles.summaryRow}>
    <Text style={styles.summaryLabel}>{label}</Text>
    <View style={styles.summaryValueCell}>
      <Text style={[styles.summaryValue, emphasized && styles.summaryValueEmphasized, tone === 'danger' && styles.summaryValueDanger]} numberOfLines={2}>{value}</Text>
      {trend && <View testID={`spending-trend-${trend}`} style={styles.trendIcon}>
        <AppIcon name={trend === 'up' ? 'arrow-up' : 'arrow-down'} size={15} color={trend === 'up' ? colors.danger : colors.success} />
      </View>}
    </View>
  </View>;
}

export default function DashboardScreen({ profile, accountCreatedAt, diaryTotals = {}, diary = [], diaryHasEntries = false, diaryError = '', diaryLoading = false, onRetryDiary }) {
  const today = useMemo(() => new Date(), []);
  const { height: windowHeight } = useWindowDimensions();
  const todayKey = formatLocalDateKey(today);
  const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const [metricIndex, setMetricIndex] = useState(0);
  const [metricPickerVisible, setMetricPickerVisible] = useState(false);
  const [monthPickerVisible, setMonthPickerVisible] = useState(false);
  const [detailsVisible, setDetailsVisible] = useState(false);
  const monthPickerRef = useRef(null);
  const metricPickerRef = useRef(null);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [history, setHistory] = useState({ byDate: {}, errorsByDate: {} });
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyRetryVersion, setHistoryRetryVersion] = useState(0);
  const [monthRetryVersion, setMonthRetryVersion] = useState(0);
  const [personalization, setPersonalization] = useState({ monthlyBudgetVnd: null, loading: true, error: '' });
  const [monthReport, setMonthReport] = useState({ month: currentMonth, current: null, previous: null, loading: true, error: '', previousError: '', hasPrevious: false });
  const [selectedExpenseSource, setSelectedExpenseSource] = useState(null);
  const [selectedChartIndex, setSelectedChartIndex] = useState(null);
  const [pieReveal, setPieReveal] = useState(0);
  const pieRevealProgress = useRef(new Animated.Value(0)).current;
  const chartHeight = Math.max(MAX_BAR_HEIGHT, Math.min(300, windowHeight - 650));
  const activeMetric = metrics[metricIndex];
  const week = useMemo(() => getRecentLocalDays(today, 7), [today]);
  const timeZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', []);
  const monthOptions = useMemo(() => getMonthOptions(accountCreatedAt, today), [accountCreatedAt, today]);
  const selectedMonthOption = monthOptions.find(option => option.value === selectedMonth) || monthOptions.at(-1);
  const activeMonth = selectedMonthOption?.value || currentMonth;
  const selectedMonthIndex = monthOptions.findIndex(option => option.value === activeMonth);
  const previousMonth = selectedMonthIndex > 0 ? getPreviousMonth(activeMonth) : null;

  useEffect(() => {
    if (!monthOptions.some(option => option.value === selectedMonth)) setSelectedMonth(monthOptions.at(-1)?.value || currentMonth);
  }, [currentMonth, monthOptions, selectedMonth]);

  useEffect(() => {
    let active = true;
    const dates = week.slice(0, -1).map(day => day.date);
    setHistoryLoading(true);
    loadDiaryHistory(api, dates, timeZone).then(result => {
      if (active) setHistory(result);
    }).finally(() => {
      if (active) setHistoryLoading(false);
    });
    return () => { active = false; };
  }, [historyRetryVersion, timeZone, week]);

  useEffect(() => {
    let active = true;
    api.getMyPersonalization().then(result => {
      const value = result?.preferences?.monthlyBudgetVnd;
      if (active) setPersonalization({ monthlyBudgetVnd: Number.isSafeInteger(value) && value >= 0 ? value : null, loading: false, error: '' });
    }).catch(error => {
      if (active) setPersonalization({ monthlyBudgetVnd: null, loading: false, error: error?.message || 'Không tải được ngân sách tháng.' });
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setMonthReport({ month: activeMonth, current: null, previous: null, loading: true, error: '', previousError: '', hasPrevious: Boolean(previousMonth) });
    setSelectedExpenseSource(null);
    const currentRequest = api.getMyNutritionReport({ month: activeMonth, timeZone }).then(report => {
      if (!validateMonthlyReport(report, activeMonth)) throw new Error('Dữ liệu chi tiêu tháng chưa đúng định dạng.');
      return aggregateMonthlySpending(report.days);
    });
    const previousRequest = previousMonth
      ? api.getMyNutritionReport({ month: previousMonth, timeZone }).then(report => {
        if (!validateMonthlyReport(report, previousMonth)) throw new Error('Dữ liệu chi tiêu tháng trước chưa đúng định dạng.');
        return aggregateMonthlySpending(report.days);
      })
      : Promise.resolve(null);
    Promise.allSettled([currentRequest, previousRequest]).then(([currentResult, previousResult]) => {
      if (!active) return;
      setMonthReport({
        month: activeMonth,
        current: currentResult.status === 'fulfilled' ? currentResult.value : null,
        previous: previousResult.status === 'fulfilled' ? previousResult.value : null,
        loading: false,
        error: currentResult.status === 'rejected' ? currentResult.reason?.message || 'Không tải được chi tiêu tháng.' : '',
        previousError: previousResult.status === 'rejected' ? previousResult.reason?.message || 'Không tải được dữ liệu tháng trước.' : '',
        hasPrevious: Boolean(previousMonth),
      });
    });
    return () => { active = false; };
  }, [activeMonth, monthRetryVersion, previousMonth, timeZone]);

  const reducedMotion = useReducedMotion();
  const hasTodayEntries = diaryHasEntries || diary.length > 0;
  const chartReady = !historyLoading && !diaryLoading;
  const chartValues = week.map(day => {
    if (day.current) {
      if (diaryLoading || diaryError) return null;
      if (!hasTodayEntries) return 0;
      return Number.isFinite(diaryTotals[activeMetric.key]) ? diaryTotals[activeMetric.key] : null;
    }
    if (history.errorsByDate[day.date]) return null;
    if (history.byDate[day.date]) {
      const report = history.byDate[day.date];
      if (!report.hasEntries) return 0;
      return Number.isFinite(report.totals[activeMetric.key]) ? report.totals[activeMetric.key] : null;
    }
    return historyLoading ? null : 0;
  });
  const chartScale = getNiceChartScale(chartValues);
  const confirmedRange = getConfirmedRange(profile, activeMetric.key);
  const hasRecordedNutrientValue = chartValues.some((value, index) => {
    const day = week[index];
    const hasEntries = day.current ? hasTodayEntries : history.byDate[day.date]?.hasEntries === true;
    return hasEntries && Number.isFinite(value);
  });
  const hasOutOfRangeValue = chartValues.some((value, index) => {
    const day = week[index];
    const hasEntries = day.current ? hasTodayEntries : history.byDate[day.date]?.hasEntries === true;
    return hasEntries && valueOutsideRange(value, confirmedRange);
  });
  const historyFailedDays = Object.keys(history.errorsByDate).length + (diaryError ? 1 : 0);
  const hasAnyEntries = hasTodayEntries || week.slice(0, -1).some(day => history.byDate[day.date]?.hasEntries);
  const spending = monthReport.month === activeMonth ? monthReport.current : null;
  const previousSpending = monthReport.month === activeMonth ? monthReport.previous : null;
  const totalChange = spending && previousSpending
    ? summarizeChange(spending.totalVnd, previousSpending.totalVnd, monthReport.hasPrevious, monthReport.previousError, true)
    : summarizeChange(spending?.totalVnd || 0, previousSpending?.totalVnd || 0, monthReport.hasPrevious, monthReport.previousError, true);
  const eatOutChange = summarizeChange(spending?.eatOutVnd || 0, previousSpending?.eatOutVnd || 0, monthReport.hasPrevious, monthReport.previousError);
  const homeCookedChange = summarizeChange(spending?.homeCookedVnd || 0, previousSpending?.homeCookedVnd || 0, monthReport.hasPrevious, monthReport.previousError);
  const canCompareSpending = Boolean(spending && previousSpending && monthReport.hasPrevious && !monthReport.previousError);
  const totalTrend = canCompareSpending ? getSpendingTrend(spending.totalVnd, previousSpending.totalVnd) : null;
  const eatOutTrend = canCompareSpending ? getSpendingTrend(spending.eatOutVnd, previousSpending.eatOutVnd) : null;
  const homeCookedTrend = canCompareSpending ? getSpendingTrend(spending.homeCookedVnd, previousSpending.homeCookedVnd) : null;
  const budgetRemaining = spending && personalization.monthlyBudgetVnd !== null ? personalization.monthlyBudgetVnd - spending.totalVnd : null;
  const budgetAllocation = getBudgetAllocation(personalization.monthlyBudgetVnd, activeMonth);

  useEffect(() => {
    pieRevealProgress.stopAnimation();
    if (!spending || !detailsVisible || reducedMotion) {
      const reveal = spending && detailsVisible ? 1 : 0;
      pieRevealProgress.setValue(reveal);
      setPieReveal(reveal);
      return undefined;
    }

    setPieReveal(0);
    pieRevealProgress.setValue(0);
    const listenerId = pieRevealProgress.addListener(({ value }) => setPieReveal(value));
    const animation = Animated.timing(pieRevealProgress, {
      toValue: 1,
      duration: motionDurations.chart * 2,
      easing: motionCurves.easeOut,
      useNativeDriver: false,
    });
    animation.start();
    return () => {
      animation.stop();
      pieRevealProgress.removeListener(listenerId);
    };
  }, [detailsVisible, pieRevealProgress, reducedMotion, spending]);

  function retryReports() {
    setMonthRetryVersion(value => value + 1);
  }

  function resetChartSelections() {
    setSelectedExpenseSource(null);
    setSelectedChartIndex(null);
  }

  return <>
  <ScrollView testID="report-screen" style={styles.screen} contentContainerStyle={styles.content} onTouchStart={resetChartSelections}>
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>Báo cáo</Text>
    </View>

    <View style={styles.sectionHeading}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>Ngân sách</Text>
      <MotionPressable ref={monthPickerRef} accessibilityRole="button" accessibilityLabel={selectedMonthOption?.label || 'Chọn tháng báo cáo'} haptic="selection" pressScale={0.96} style={styles.monthPicker} onPress={() => setMonthPickerVisible(true)}>
        <Text style={styles.monthPickerLabel}>{selectedMonthOption?.label || 'Chọn tháng'}</Text>
        <AppIcon name="chevron-down" size={14} color={colors.muted} />
      </MotionPressable>
    </View>

    <View style={styles.budgetCard}>
      <BudgetDonut
        spending={spending}
        budgetVnd={personalization.monthlyBudgetVnd}
        budgetLoading={personalization.loading}
        budgetError={personalization.error}
      />
      <View testID="budget-summary" style={styles.spendingSummary}>
        <SummaryRow
          label="Ngân sách"
          value={personalization.loading ? 'Đang tải…' : personalization.error ? '—' : personalization.monthlyBudgetVnd === null ? 'Chưa đặt' : formatMoney(personalization.monthlyBudgetVnd)}
        />
        <SummaryRow label="Đã dùng" value={spending ? formatMoney(spending.totalVnd) : monthReport.loading ? 'Đang tải…' : '—'} emphasized />
        <SummaryRow
          label="Còn lại"
          value={budgetRemaining === null ? '—' : budgetRemaining >= 0 ? formatMoney(budgetRemaining) : `Vượt ${formatMoney(Math.abs(budgetRemaining))}`}
          tone={budgetRemaining !== null && budgetRemaining < 0 ? 'danger' : null}
        />
      </View>
    </View>
    <MotionPressable accessibilityRole="button" accessibilityLabel="Nhấn để xem chi tiết" haptic="light" pressScale={0.98} style={styles.detailLink} onPress={() => setDetailsVisible(true)}>
      <Text style={styles.detailLinkText}>Nhấn để xem chi tiết</Text>
    </MotionPressable>
    {(monthReport.error || monthReport.previousError || personalization.error) && <View style={styles.reportErrorBox}>
      {monthReport.error ? <Text accessibilityRole="alert" style={styles.reportError}>{monthReport.error}</Text> : null}
      {monthReport.previousError ? <Text accessibilityRole="alert" style={styles.reportError}>{monthReport.previousError}</Text> : null}
      {personalization.error ? <Text accessibilityRole="alert" style={styles.reportError}>{personalization.error}</Text> : null}
      <MotionPressable accessibilityRole="button" haptic="light" style={styles.retryButton} onPress={retryReports}><Text style={styles.retryText}>Tải lại chi tiêu</Text></MotionPressable>
    </View>}

    <View style={styles.chartHeading}>
      <Text accessibilityRole="header" style={styles.chartTitle}>Dinh dưỡng 7 ngày gần nhất</Text>
      <MotionPressable ref={metricPickerRef} accessibilityRole="button" accessibilityLabel={`Chỉ số đang xem: ${activeMetric.label}`} haptic="selection" pressScale={0.96} style={styles.metricPicker} onPress={() => setMetricPickerVisible(true)}>
        <Text style={styles.metricPickerLabel}>{activeMetric.label}</Text><AppIcon name="chevron-down" size={14} color={colors.muted} />
      </MotionPressable>
    </View>

    <View style={styles.chartCard}>
      <View testID="chart-layout" style={[styles.chartLayout, { height: chartHeight + CHART_LABEL_HEIGHT }]}>
        <View style={[styles.chartAxis, { height: chartHeight }]}>
          {chartScale.ticks.map((tick, index) => <Text key={`${tick}-${index}`} style={[styles.axisLabel, { top: index * (chartHeight / 4) - 8 }]}>{formatAxisValue(tick)}</Text>)}
        </View>
        <View style={[styles.chartPlot, { height: chartHeight + CHART_LABEL_HEIGHT }]}>
          {chartScale.ticks.map((tick, index) => <View key={`${tick}-${index}`} style={[styles.chartLine, { top: index * (chartHeight / 4) }]} />)}
          <View style={styles.chartColumns}>
            {week.map((day, index) => {
              const value = chartValues[index];
              const dayFailed = day.current ? Boolean(diaryError) : Boolean(history.errorsByDate[day.date]);
              const dayHasEntries = day.current ? hasTodayEntries : Boolean(history.byDate[day.date]?.hasEntries);
              const height = value !== null && value > 0 ? Math.max(5, value / chartScale.maximum * chartHeight) : 0;
              const outsideRange = dayHasEntries && valueOutsideRange(value, confirmedRange);
              const state = outsideRange ? ' · Ngoài giới hạn đã xác nhận' : confirmedRange && value !== null ? ' · Trong khoảng bạn xác nhận' : '';
              const dayDescription = `${activeMetric.label} ${day.date}: ${value === null ? dayFailed ? 'không tải được' : 'chưa có dữ liệu dưỡng chất' : !dayHasEntries ? 'chưa ghi món' : `${rounded(value)} ${activeMetric.unit}${state}`}`;
              const selected = selectedChartIndex === index;
              const selectedValue = value === null ? dayFailed ? 'Không tải được' : 'Chưa có dữ liệu' : dayHasEntries ? `${rounded(value)} ${activeMetric.unit}` : 'Chưa ghi món';
              return <MotionPressable
                key={day.key}
                accessibilityRole="button"
                accessibilityLabel={dayDescription}
                accessibilityHint="Chạm để xem giá trị của ngày này"
                haptic="selection"
                pressScale={0.96}
                style={styles.chartColumn}
                onPress={() => setSelectedChartIndex(index)}
              >
                {selected && <View testID="nutrient-value-tooltip" accessibilityLiveRegion="polite" style={[styles.chartValueLabel, { top: Math.max(0, chartHeight - height - 22) }]}><Text style={styles.chartValueText}>{selectedValue}</Text></View>}
                <View style={[styles.chartTrack, { height: chartHeight }]}>
                  {value === null && dayFailed ? <Text testID="chart-unavailable" style={styles.chartMissing}>!</Text> : null}
                  {value === null && !dayFailed ? <Text style={styles.chartMissing}>—</Text> : null}
                  {chartReady && !!height && <View style={[styles.chartBarOpacity, { opacity: selected ? 0.52 : 1 }]}>
                    <AnimatedChartBar height={height} chartHeight={chartHeight} reducedMotion={reducedMotion} danger={outsideRange} />
                  </View>}
                </View>
                <View style={[styles.dayLabel, day.current && styles.dayLabelCurrent]}>
                  <Text style={[styles.weekdayLabel, day.current && styles.dayLabelTextCurrent]}>{formatWeekday(day.dateObject)}</Text>
                  <Text style={[styles.dateLabel, day.current && styles.dayLabelTextCurrent]}>{formatDayMonth(day.dateObject)}</Text>
                </View>
              </MotionPressable>;
            })}
          </View>
        </View>
      </View>
      {confirmedRange && <Text style={hasOutOfRangeValue ? styles.rangeNoticeDanger : styles.rangeNotice}>
        {hasOutOfRangeValue ? 'Cột đỏ: vượt giới hạn đã xác nhận trong hồ sơ.' : hasRecordedNutrientValue ? 'Đang đối chiếu theo giới hạn bạn đã xác nhận trong hồ sơ.' : 'Giới hạn chỉ được đối chiếu với ngày có dữ liệu nhật ký.'}
        {profile?.hospitalDietCode ? ` Mã chế độ ăn: ${profile.hospitalDietCode}.` : ''} Đây là đối chiếu nhật ký, không phải đánh giá y tế.
      </Text>}
      {historyLoading || diaryLoading ? <Text accessibilityLiveRegion="polite" style={styles.chartNotice}>Đang tải nhật ký 7 ngày gần nhất…</Text> : null}
      {!historyLoading && !diaryLoading && historyFailedDays > 0 ? <View>
        <Text accessibilityRole="alert" style={styles.chartNotice}>Không tải được dữ liệu của {historyFailedDays} ngày. Các ngày đã tải vẫn được giữ lại.</Text>
        <MotionPressable accessibilityRole="button" haptic="light" style={styles.retryButton} onPress={() => { setHistoryRetryVersion(value => value + 1); if (diaryError) onRetryDiary?.(); }}><Text style={styles.retryText}>Tải lại lịch sử</Text></MotionPressable>
      </View> : null}
      {!historyLoading && !diaryLoading && historyFailedDays === 0 && !hasAnyEntries ? <Text style={styles.chartNotice}>Chưa có dữ liệu dinh dưỡng trong 7 ngày gần nhất.</Text> : null}
    </View>

    <DropdownMenu
      visible={metricPickerVisible}
      title="Chọn chỉ số"
      options={metrics.map(metric => ({ value: metric.key, label: metric.label }))}
      selectedValue={activeMetric.key}
      anchorRef={metricPickerRef}
      onSelect={key => { setMetricIndex(metrics.findIndex(metric => metric.key === key)); setSelectedChartIndex(null); }}
      onClose={() => setMetricPickerVisible(false)}
    />
    <DropdownMenu
      visible={monthPickerVisible}
      title="Chọn tháng báo cáo"
      options={monthOptions}
      selectedValue={activeMonth}
      anchorRef={monthPickerRef}
      onSelect={setSelectedMonth}
      onClose={() => setMonthPickerVisible(false)}
    />
  </ScrollView>
  <Modal visible={detailsVisible} transparent animationType="fade" onRequestClose={() => setDetailsVisible(false)}>
    <View testID="spending-details-overlay" style={styles.detailOverlay}>
      <Pressable accessibilityRole="button" accessibilityLabel="Đóng chi tiết chi tiêu" style={styles.detailBackdrop} onPress={() => setDetailsVisible(false)} />
      <View testID="spending-details-modal" accessibilityViewIsModal style={styles.detailModal} onTouchStart={resetChartSelections}>
        <View style={styles.detailHeader}>
          <View style={styles.detailHeaderCopy}>
            <Text accessibilityRole="header" style={styles.detailTitle}>Chi tiết chi tiêu</Text>
            <Text style={styles.detailMonth}>{selectedMonthOption?.label || 'Tháng báo cáo'}</Text>
          </View>
          <MotionPressable accessibilityRole="button" accessibilityLabel="Đóng chi tiết chi tiêu" haptic="light" style={styles.detailCloseButton} onPress={() => setDetailsVisible(false)}>
            <AppIcon name="x" size={18} color={colors.muted} />
          </MotionPressable>
        </View>
        <ScrollView style={styles.detailScroll} contentContainerStyle={styles.detailContent}>
          <View style={styles.detailOverview}>
            <ExpensePie spending={spending} selectedSource={selectedExpenseSource} reveal={1} onSelect={setSelectedExpenseSource} />
            <View style={styles.detailOverviewSummary}>
              <SummaryRow label="Ăn ngoài" value={spending ? formatMoney(spending.eatOutVnd) : '—'} />
              <SummaryRow label="Tự nấu" value={spending ? formatMoney(spending.homeCookedVnd) : '—'} />
              <SummaryRow label="Tổng chi tiêu" value={spending ? formatMoney(spending.totalVnd) : monthReport.loading ? 'Đang tải…' : '—'} emphasized />
            </View>
          </View>

          <View style={styles.detailSection}>
            <Text accessibilityRole="header" style={styles.detailSectionTitle}>So với tháng trước</Text>
            <SummaryRow label="Tổng chi tiêu" value={spending ? totalChange.amount : monthReport.loading ? 'Đang tải…' : '—'} trend={totalTrend} />
            <Text style={styles.detailPercent}>{spending ? totalChange.percent : '—'}</Text>
            <SummaryRow label="Ăn ngoài" value={spending ? formatMoney(spending.eatOutVnd) : '—'} trend={eatOutTrend} />
            <Text style={styles.detailPercent}>{spending ? eatOutChange.category : '—'}</Text>
            <SummaryRow label="Tự nấu" value={spending ? formatMoney(spending.homeCookedVnd) : '—'} trend={homeCookedTrend} />
            <Text style={styles.detailPercent}>{spending ? homeCookedChange.category : '—'}</Text>
          </View>

          <View style={styles.detailSection}>
            <Text accessibilityRole="header" style={styles.detailSectionTitle}>Mức chi theo ngân sách</Text>
            <SummaryRow label="Ngân sách tháng" value={personalization.monthlyBudgetVnd === null ? 'Chưa đặt' : formatMoney(personalization.monthlyBudgetVnd)} />
            <SummaryRow label="Tối đa gợi ý mỗi ngày" value={budgetAllocation ? formatMoney(budgetAllocation.dailyVnd) : '—'} />
            <SummaryRow label="Tối đa gợi ý mỗi bữa" value={budgetAllocation ? formatMoney(budgetAllocation.perMealVnd) : '—'} />
            <SummaryRow label="Ngày chi tiêu cao nhất" value={spending?.maxDailyVnd ? formatMoney(spending.maxDailyVnd) : 'Chưa có chi tiêu'} />
            <SummaryRow label="Ngày có chi tiêu" value={spending ? `${spending.spendingDays} ngày` : '—'} />
            <SummaryRow label="Món đã ghi giá" value={spending ? `${spending.pricedEntries} món` : '—'} />
          </View>
          <Text style={styles.detailDisclaimer}>Hạn mức mỗi ngày và mỗi bữa được chia đều từ ngân sách tháng, chỉ để tham khảo.</Text>
        </ScrollView>
      </View>
    </View>
  </Modal>
  </>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingTop: 4, paddingBottom: 8 },
  header: { minHeight: 36, alignItems: 'center', justifyContent: 'center', marginBottom: 3 },
  title: { color: colors.primary, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  sectionHeading: { minHeight: 43, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '600' },
  monthPicker: { minHeight: 38, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, backgroundColor: colors.surface },
  monthPickerLabel: { color: colors.text, fontSize: 13, fontWeight: '700' },
  budgetCard: { minHeight: 152, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderWidth: 1, borderColor: '#EDF0F5', borderRadius: 18, backgroundColor: 'white' },
  budgetDonut: { width: 120, height: 120, alignItems: 'center', justifyContent: 'center' },
  budgetDonutCenter: { position: 'absolute', width: 94, alignItems: 'center', justifyContent: 'center' },
  budgetDonutAmount: { color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '700', textAlign: 'center' },
  budgetDonutCaption: { color: colors.muted, fontSize: 10, lineHeight: 14, textAlign: 'center' },
  pieColumn: { width: 120, alignItems: 'center', justifyContent: 'center' },
  pieChartFrame: { width: 120, height: 108, alignItems: 'center', justifyContent: 'center' },
  pieLegend: { width: '100%', marginTop: 3, gap: 3 },
  legendRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  legendDot: { width: 7, height: 7, borderRadius: 4 },
  legendText: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  pieTooltip: { position: 'absolute', width: 96, paddingHorizontal: 5, paddingVertical: 3, borderRadius: 7, backgroundColor: colors.softBlue },
  pieTooltipText: { color: colors.primaryDark, fontSize: 10, lineHeight: 13, fontWeight: '800', textAlign: 'center' },
  noExpenseText: { color: colors.muted, fontSize: 9, textAlign: 'center' },
  spendingSummary: { flex: 1, justifyContent: 'center', minWidth: 0 },
  summaryRow: { minHeight: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5 },
  summaryLabel: { flex: 1, color: colors.muted, fontSize: 11, lineHeight: 15 },
  summaryValueCell: { flex: 1.25, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  trendIcon: { width: 15, alignItems: 'center', justifyContent: 'center' },
  summaryValue: { flex: 1, minWidth: 0, color: colors.text, fontSize: 11, lineHeight: 15, fontWeight: '700', textAlign: 'right' },
  summaryValueEmphasized: { color: colors.primaryDark, fontSize: 13, fontWeight: '900' },
  summaryValueDanger: { color: colors.danger },
  detailLink: { minHeight: 32, alignSelf: 'flex-end', justifyContent: 'center', paddingHorizontal: 4, marginBottom: 4 },
  detailLinkText: { color: colors.primary, fontSize: 11, fontWeight: '400', textDecorationLine: 'underline' },
  detailOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  detailBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.backdrop },
  detailModal: { width: '100%', maxWidth: 400, maxHeight: '88%', padding: 16, borderRadius: 22, backgroundColor: colors.surface, elevation: 8 },
  detailHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 },
  detailHeaderCopy: { flex: 1 },
  detailTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
  detailMonth: { color: colors.muted, fontSize: 11, marginTop: 2 },
  detailCloseButton: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceMuted },
  detailScroll: { flexShrink: 1 },
  detailContent: { gap: 12, paddingBottom: 4 },
  detailOverview: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 16 },
  detailOverviewSummary: { flex: 1, minWidth: 0 },
  detailSection: { padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 15, backgroundColor: colors.surfaceMuted },
  detailSectionTitle: { color: colors.text, fontSize: 13, fontWeight: '700', marginBottom: 6 },
  detailPercent: { alignSelf: 'flex-end', color: colors.muted, fontSize: 10, fontWeight: '600', marginTop: -1, marginBottom: 5 },
  detailDisclaimer: { color: colors.muted, fontSize: 10, lineHeight: 14, paddingHorizontal: 2 },
  reportErrorBox: { marginTop: 5, paddingHorizontal: 9, paddingVertical: 6, borderRadius: radius.sm, backgroundColor: colors.dangerSoft },
  reportError: { color: colors.danger, fontSize: 10, lineHeight: 14 },
  retryButton: { minHeight: 36, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 7 },
  retryText: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  chartHeading: { minHeight: 43, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 5, gap: 8 },
  chartTitle: { color: colors.text, fontSize: 18, fontWeight: '600', flex: 1 },
  metricPicker: { minHeight: 38, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, backgroundColor: colors.surface },
  metricPickerLabel: { color: colors.text, fontSize: 13, fontWeight: '700' },
  chartCard: { paddingHorizontal: 8, paddingTop: 8, paddingBottom: 8, borderRadius: 16, borderWidth: 1, borderColor: '#EDF0F5', backgroundColor: 'white' },
  chartLayout: { flexDirection: 'row', alignItems: 'flex-start' },
  chartAxis: { width: 36, position: 'relative' },
  axisLabel: { position: 'absolute', right: 4, color: colors.muted, fontSize: 9, lineHeight: 15, textAlign: 'right' },
  chartPlot: { flex: 1, position: 'relative' },
  chartLine: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: '#EEF0F4' },
  chartColumns: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, flexDirection: 'row', justifyContent: 'space-around' },
  chartColumn: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', minWidth: 0 },
  chartTrack: { width: 24, justifyContent: 'flex-end', alignItems: 'center' },
  chartBarOpacity: { flex: 1, width: 24 },
  chartBarMask: { width: 24, overflow: 'hidden', borderRadius: 8 },
  chartBar: { width: 24, borderRadius: 8, backgroundColor: '#56C1F5' },
  chartBarDanger: { backgroundColor: colors.danger },
  chartMissing: { color: colors.warning, fontSize: 15, fontWeight: '900' },
  chartValueLabel: { position: 'absolute', zIndex: 2, maxWidth: 88, paddingHorizontal: 5, paddingVertical: 3, borderRadius: 7, backgroundColor: colors.softBlue },
  chartValueText: { color: colors.primaryDark, fontSize: 9, lineHeight: 12, textAlign: 'center', fontWeight: '800' },
  dayLabel: { height: CHART_LABEL_HEIGHT, width: '100%', alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  dayLabelCurrent: { borderRadius: 7, backgroundColor: '#E7F5FC' },
  weekdayLabel: { color: colors.muted, fontSize: 9, lineHeight: 12, textAlign: 'center' },
  dateLabel: { color: colors.text, fontSize: 9, lineHeight: 12, fontWeight: '700', textAlign: 'center' },
  dayLabelTextCurrent: { color: colors.primaryDark, fontWeight: '800' },
  rangeNotice: { color: colors.muted, fontSize: 10, lineHeight: 14, marginTop: 7 },
  rangeNoticeDanger: { color: colors.danger, fontSize: 10, lineHeight: 14, fontWeight: '700', marginTop: 7 },
  chartNotice: { color: colors.muted, fontSize: 10, lineHeight: 14, marginTop: 7 },
});
