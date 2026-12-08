const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('chat migrations keep assistant data owner-scoped and drop removed appointment messaging', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/202611240007_chat_assistant_messaging.sql'), 'utf8');
  for (const table of ['assistant_ai_consents', 'assistant_threads', 'assistant_turns']) {
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
  }
  assert.match(sql, /assistant_threads_one_per_owner unique \(user_id\)/i);
  assert.match(sql, /assistant_turns_request_unique unique \(user_id, request_key\)/i);
  assert.match(sql, /user_id = \(select auth\.uid\(\)\)/i);
  assert.match(sql, /create or replace function public\.begin_assistant_turn/i);
  assert.match(sql, /assistant_ai_consents[\s\S]*?choice = 'accepted'/i);
  assert.doesNotMatch(sql, /grant\s+(insert|update|delete|all)\s+on\s+public\.(assistant_turns|appointment_messages)\s+to\s+authenticated/i);

  const removalSql = fs.readFileSync(
    path.join(__dirname, '../../supabase/migrations/202612080001_remove_doctor_and_payment_services.sql'),
    'utf8',
  );
  assert.match(removalSql, /drop table if exists public\.appointment_messages cascade/i);
  assert.match(removalSql, /drop function if exists public\.send_appointment_message\(uuid, uuid, text\) cascade/i);
  assert.doesNotMatch(removalSql, /drop function if exists public\.assert_current_care_consent/i);
  assert.doesNotMatch(removalSql, /drop function if exists public\.has_current_care_consent/i);

  const clearSql = fs.readFileSync(
    path.join(__dirname, '../../supabase/migrations/202612090001_clear_assistant_history.sql'),
    'utf8',
  );
  assert.match(clearSql, /create or replace function public\.clear_assistant_history/i);
  assert.match(clearSql, /security definer/i);
  assert.match(clearSql, /delete from public\.assistant_turns where user_id = v_user/i);
  assert.match(clearSql, /grant execute on function public\.clear_assistant_history\(\) to authenticated/i);
});
