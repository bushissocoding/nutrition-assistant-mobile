function parseMonth(value) {
  const match = String(value ?? '').match(/^(\d{4})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? { year, month } : null;
}

function parseDateKey(value) {
  const match = String(value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (month < 1 || month > 12 || date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function localDateKey(date) {
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function monthKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function formatWeekdayLabel(date, weekday = 'short') {
  return new Intl.DateTimeFormat('vi-VN', { weekday }).format(date);
}

function formatDateLabel(value) {
  const parsed = parseDateKey(value);
  if (!parsed) return '';
  const [year, month, day] = parsed.split('-').map(Number);
  return `${day} tháng ${month} năm ${year}`;
}

function monthLabel(key) {
  const [year, month] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('vi-VN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function getAccountMonthOptions(createdAt, today = new Date()) {
  const current = { year: today.getFullYear(), month: today.getMonth() + 1 };
  let start = parseMonth(createdAt) || current;
  if (start.year > current.year || (start.year === current.year && start.month > current.month)) start = current;

  const options = [];
  for (let year = start.year, month = start.month; year < current.year || (year === current.year && month <= current.month);) {
    const value = monthKey(year, month);
    options.push({ value, label: monthLabel(value) });
    if (month === 12) { year += 1; month = 1; }
    else month += 1;
  }
  return options;
}

function getMonthDateOptions(key, _createdAt, today = new Date()) {
  const selectedMonth = parseMonth(key);
  if (!selectedMonth) return [];
  const todayMonth = parseMonth(localDateKey(today));
  if (selectedMonth.year > todayMonth.year || (selectedMonth.year === todayMonth.year && selectedMonth.month > todayMonth.month)) return [];

  const monthLastDay = new Date(selectedMonth.year, selectedMonth.month, 0).getDate();
  const isCurrentMonth = selectedMonth.year === todayMonth.year && selectedMonth.month === todayMonth.month;
  const lastDay = isCurrentMonth ? Math.min(monthLastDay, today.getDate()) : monthLastDay;
  return Array.from({ length: lastDay }, (_, index) => `${key}-${String(index + 1).padStart(2, '0')}`);
}

function getDateInMonth(key, referenceDate, createdAt, today = new Date()) {
  const dates = getMonthDateOptions(key, createdAt, today);
  if (!dates.length) return null;
  const referenceParts = (parseDateKey(referenceDate) || localDateKey(today)).split('-').map(Number);
  const [year, month] = key.split('-').map(Number);
  const day = Math.min(referenceParts[2], new Date(year, month, 0).getDate());
  const candidate = `${key}-${String(day).padStart(2, '0')}`;
  if (candidate < dates[0]) return dates[0];
  const lastDate = dates[dates.length - 1];
  if (candidate > lastDate) return lastDate;
  return candidate;
}

module.exports = { formatDateLabel, formatWeekdayLabel, getAccountMonthOptions, getDateInMonth, getMonthDateOptions, monthLabel };
