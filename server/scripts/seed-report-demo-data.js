'use strict';

const { createClient } = require('@supabase/supabase-js');
const {
  DEMO_MONTHLY_BUDGET_VND,
  DEMO_WINDOW_DAYS,
  SOURCE,
  buildReportDemoRows,
  getLocalDateKey,
  summarizeMonthlySpending,
} = require('./report-demo-data.cjs');

function parseArgs(argv) {
  const args = { dryRun: false, userId: '', asOfDate: getLocalDateKey() };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--dry-run') args.dryRun = true;
    else if (value === '--user-id') args.userId = argv[++index] || '';
    else if (value === '--as-of') args.asOfDate = argv[++index] || '';
    else throw new Error(`Không hỗ trợ tham số ${value}.`);
  }
  if (!args.userId) throw new Error('Cần truyền --user-id để tránh ghi dữ liệu vào nhầm tài khoản.');
  return args;
}

function getLocalSupabaseCredentials(env) {
  const rawUrl = env.SUPABASE_URL;
  const secretKey = env.SUPABASE_SECRET_KEY;
  if (typeof rawUrl !== 'string' || typeof secretKey !== 'string' || !secretKey) {
    throw new Error('Cần cấu hình SUPABASE_URL và SUPABASE_SECRET_KEY trong server/.env.');
  }
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error('SUPABASE_URL không hợp lệ.'); }
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname.toLowerCase())) {
    throw new Error('Từ chối chạy seeder ngoài Supabase loopback local.');
  }
  return { url: url.toString().replace(/\/$/, ''), secretKey };
}

async function seedReportDemoData({ client, userId, asOfDate, dryRun = false }) {
  const { data: userResult, error: userError } = await client.auth.admin.getUserById(userId);
  if (userError || !userResult?.user) throw new Error('Không tìm thấy tài khoản trong Supabase local.');
  const [profileResult, consentResult, preferencesResult] = await Promise.all([
    client.from('profiles').select('id').eq('id', userId).maybeSingle(),
    client.from('consent_records').select('id').eq('user_id', userId).order('accepted_at', { ascending: false }).limit(1),
    client.from('nutrition_preferences').select('dietary_variety,food_preferences,allergy_reminder,track_confirmed_targets').eq('user_id', userId).maybeSingle(),
  ]);
  if (profileResult.error || consentResult.error || preferencesResult.error) throw new Error('Không đọc được trạng thái hồ sơ local.');
  if (!profileResult.data || !consentResult.data?.length) throw new Error('Tài khoản cần có hồ sơ và consent trước khi mở báo cáo.');

  const rows = buildReportDemoRows({ userId, asOfDate });
  const monthlySpending = summarizeMonthlySpending(rows);
  if (dryRun) return { rows: rows.length, firstDate: rows[0].consumed_at.slice(0, 10), lastDate: rows.at(-1).consumed_at.slice(0, 10), monthlySpending };

  const requestKeys = rows.map(row => row.request_key);
  const { data: existingRows, error: existingError } = await client.from('meal_entries').select('request_key,source,notes')
    .eq('user_id', userId).in('request_key', requestKeys);
  if (existingError) throw new Error('Không kiểm tra được các khóa của nhật ký demo.');
  if ((existingRows || []).some(row => row.source?.id !== SOURCE.id || !row.notes?.startsWith('DỮ LIỆU DEMO'))) {
    throw new Error('Có nhật ký khác dùng khóa report-demo-v1; đã dừng để không ghi đè dữ liệu.');
  }

  const { error: entriesError } = await client.from('meal_entries').upsert(rows, { onConflict: 'user_id,request_key' });
  if (entriesError) throw new Error(`Không ghi được nhật ký demo (${entriesError.code || 'DATABASE_ERROR'}).`);

  const currentPreferences = preferencesResult.data || {};
  const { error: budgetError } = await client.from('nutrition_preferences').upsert({
    user_id: userId,
    dietary_variety: currentPreferences.dietary_variety || 'balanced',
    food_preferences: currentPreferences.food_preferences || ['Vietnamese'],
    allergy_reminder: currentPreferences.allergy_reminder ?? true,
    track_confirmed_targets: currentPreferences.track_confirmed_targets ?? false,
    monthly_budget_vnd: DEMO_MONTHLY_BUDGET_VND,
  }, { onConflict: 'user_id' });
  if (budgetError) throw new Error(`Không lưu được ngân sách demo (${budgetError.code || 'DATABASE_ERROR'}).`);

  return { rows: rows.length, firstDate: rows[0].consumed_at.slice(0, 10), lastDate: rows.at(-1).consumed_at.slice(0, 10), monthlySpending };
}

async function main(argv = process.argv.slice(2), env = process.env) {
  const args = parseArgs(argv);
  const { url, secretKey } = getLocalSupabaseCredentials(env);
  const client = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const result = await seedReportDemoData({ ...args, client });
  const label = args.dryRun ? 'Bản xem trước (chưa ghi dữ liệu)' : 'Đã tạo/cập nhật dữ liệu demo';
  console.log(JSON.stringify({
    message: label,
    generatedRows: result.rows,
    dateRange: { from: result.firstDate, through: result.lastDate, maximumDays: DEMO_WINDOW_DAYS },
    monthlySpending: result.monthlySpending,
    monthlyBudgetVnd: args.dryRun ? undefined : DEMO_MONTHLY_BUDGET_VND,
  }, null, 2));
}

if (require.main === module) main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});

module.exports = { getLocalSupabaseCredentials, main, parseArgs, seedReportDemoData };
