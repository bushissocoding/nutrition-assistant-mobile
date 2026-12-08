-- Remove doctor booking, PayOS payment, and doctor-chat tables, triggers, RPCs,
-- and legacy appointment/payment/message notification preferences.
-- Note: public.has_current_care_consent(uuid) and public.assert_current_care_consent(uuid)
-- are intentionally preserved because assistant RPCs rely on them.

drop function if exists public.notify_incoming_appointment_message() cascade;
drop function if exists public.notify_payment_change() cascade;
drop function if exists public.notify_appointment_change() cascade;
drop function if exists public.send_appointment_message(uuid, uuid, text) cascade;

drop function if exists public.process_payos_payment_event(text, bigint, text, text, integer, text, text, boolean, text) cascade;
drop function if exists public.get_cancelled_appointment_payment_link(uuid) cascade;
drop function if exists public.mark_appointment_payment_reconciliation(uuid) cascade;
drop function if exists public.finish_appointment_payment_link(uuid, text, text, text) cascade;
drop function if exists public.expire_own_appointment_payment_hold(uuid) cascade;
drop function if exists public.create_appointment_payment_intent(uuid, text) cascade;
drop function if exists public.sync_appointment_payment_cancellation() cascade;
drop function if exists public.set_appointment_payment_updated_at() cascade;

drop function if exists public.complete_care_appointment(uuid) cascade;
drop function if exists public.cancel_care_appointment(uuid, text, text, text) cascade;
drop function if exists public.create_appointment_hold(uuid, uuid, text, text, text, text, text, boolean) cascade;
drop function if exists public.release_expired_appointment_holds(uuid) cascade;
drop function if exists public.validate_provider_availability_slot() cascade;
drop function if exists public.reset_provider_verification_on_credential_change() cascade;
drop function if exists public.set_care_booking_updated_at() cascade;

drop table if exists public.appointment_messages cascade;
drop table if exists public.payment_webhook_events cascade;
drop table if exists public.appointment_payments cascade;
drop table if exists public.appointments cascade;
drop table if exists public.provider_availability cascade;
drop table if exists public.care_provider_credentials cascade;
drop table if exists public.care_providers cascade;
drop sequence if exists public.appointment_payment_order_code_seq cascade;

delete from public.notifications where kind in ('appointment', 'payment', 'message');

alter table public.notifications
  drop constraint if exists notifications_kind_check;

alter table public.notifications
  add constraint notifications_kind_check check (kind in ('system', 'nutrition', 'assistant'));

alter table public.notification_preferences
  add column if not exists in_app_notifications boolean not null default true;

alter table public.notification_preferences
  drop column if exists in_app_appointments,
  drop column if exists in_app_payments,
  drop column if exists in_app_messages,
  drop column if exists push_appointments,
  drop column if exists push_payments,
  drop column if exists push_messages;

create or replace function public.save_notification_preferences(p_preferences jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_preferences public.notification_preferences%rowtype;
  v_key_count integer;
begin
  if v_user is null then raise exception using errcode = '28000', message = 'AUTHENTICATION_REQUIRED'; end if;
  if p_preferences is null or jsonb_typeof(p_preferences) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'INVALID_NOTIFICATION_PREFERENCES';
  end if;
  select count(*) into v_key_count from jsonb_object_keys(p_preferences);
  if v_key_count <> 2
    or not (p_preferences ?& array['inAppNotifications', 'pushEnabled'])
    or exists (select 1 from jsonb_each(p_preferences) where jsonb_typeof(value) <> 'boolean') then
    raise exception using errcode = '22023', message = 'INVALID_NOTIFICATION_PREFERENCES';
  end if;
  insert into public.notification_preferences (user_id, in_app_notifications, push_enabled)
  values (v_user, (p_preferences->>'inAppNotifications')::boolean, (p_preferences->>'pushEnabled')::boolean)
  on conflict (user_id) do update set
    in_app_notifications = excluded.in_app_notifications,
    push_enabled = excluded.push_enabled,
    updated_at = now()
  returning * into v_preferences;
  if not v_preferences.push_enabled then
    update public.notification_devices set status = 'disabled', updated_at = now() where user_id = v_user and status = 'active';
  end if;
  return jsonb_build_object(
    'inAppNotifications', v_preferences.in_app_notifications,
    'pushEnabled', v_preferences.push_enabled,
    'updatedAt', v_preferences.updated_at
  );
end;
$$;

create or replace function public.emit_notification(p_user_id uuid, p_event_key text, p_kind text, p_reference_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_preferences public.notification_preferences%rowtype;
  v_notification_id uuid;
begin
  if p_user_id is null or p_kind not in ('system', 'nutrition', 'assistant') then return; end if;
  select * into v_preferences from public.notification_preferences where user_id = p_user_id;
  if not coalesce(v_preferences.in_app_notifications, true) and not coalesce(v_preferences.push_enabled, false) then return; end if;
  insert into public.notifications (user_id, event_key, kind, reference_id, title, body)
  values (
    p_user_id,
    p_event_key,
    p_kind,
    p_reference_id,
    case p_kind
      when 'assistant' then 'Trợ lý ảo ViCi có cập nhật'
      when 'nutrition' then 'Cập nhật dinh dưỡng'
      else 'Thông báo tài khoản'
    end,
    'Mở ứng dụng để xem thông tin mới nhất.'
  )
  on conflict (user_id, event_key) do nothing returning id into v_notification_id;
  if v_notification_id is null then return; end if;
  if coalesce(v_preferences.push_enabled, false) then
    insert into public.push_outbox (notification_id, device_id)
      select v_notification_id, device.id from public.notification_devices device
      where device.user_id = p_user_id and device.status = 'active'
      on conflict (notification_id, device_id) do nothing;
  end if;
end;
$$;

revoke all on function public.save_notification_preferences(jsonb) from public, anon;
grant execute on function public.save_notification_preferences(jsonb) to authenticated;
revoke all on function public.emit_notification(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.emit_notification(uuid, text, text, uuid) to service_role;
