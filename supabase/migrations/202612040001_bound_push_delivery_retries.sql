create or replace function public.claim_push_outbox(p_limit integer default 10, p_lease_seconds integer default 120)
returns table(outbox_id uuid, expo_push_token text, notification_id uuid, title text, body text, ticket_id text, status text, lease_token uuid)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_limit not between 1 and 10 or p_lease_seconds not between 30 and 300 then
    raise exception using errcode = '22023', message = 'INVALID_PUSH_CLAIM';
  end if;

  update public.push_outbox outbox
  set status = 'failed', lease_until = null, lease_token = null,
      last_error_code = 'PUSH_RETRY_LIMIT', updated_at = now()
  where outbox.attempts >= 10
    and ((outbox.status = 'queued' and outbox.next_attempt_at <= now())
      or (outbox.status = 'leased' and outbox.lease_until <= now() and outbox.delivery_started_at is null));

  return query
  with expired_uncertain as (
    update public.push_outbox outbox
    set status = 'delivery_unknown', lease_until = null, lease_token = null,
        last_error_code = 'PUSH_DELIVERY_UNKNOWN', updated_at = now()
    where outbox.status = 'leased'
      and outbox.lease_until <= now()
      and outbox.delivery_started_at is not null
    returning outbox.id
  ), picked as (
    select outbox.id
    from public.push_outbox outbox
    where outbox.attempts < 10
      and ((outbox.status = 'queued' and outbox.next_attempt_at <= now())
        or (outbox.status = 'leased' and outbox.lease_until <= now() and outbox.delivery_started_at is null))
    order by outbox.next_attempt_at, outbox.created_at, outbox.id
    limit p_limit for update skip locked
  ), claimed as (
    update public.push_outbox outbox
    set status = 'leased', lease_token = gen_random_uuid(),
        delivery_started_at = null,
        lease_until = now() + make_interval(secs => p_lease_seconds),
        attempts = outbox.attempts + 1, updated_at = now()
    from picked
    where outbox.id = picked.id
    returning outbox.*
  )
  select claimed.id, device.expo_push_token, notification.id,
         'Nutrition Assistant', 'Bạn có thông báo mới. Mở ứng dụng để xem.',
         null::text, claimed.status, claimed.lease_token
  from claimed
  join public.notification_devices device on device.id = claimed.device_id and device.status = 'active'
  join public.notifications notification on notification.id = claimed.notification_id;
end;
$$;
