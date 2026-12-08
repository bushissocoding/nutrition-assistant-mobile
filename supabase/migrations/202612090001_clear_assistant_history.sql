create or replace function public.clear_assistant_history()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_deleted integer := 0;
begin
  if v_user is null then
    raise exception using errcode = '28000', message = 'AUTHENTICATION_REQUIRED';
  end if;
  perform public.assert_current_care_consent(v_user);
  delete from public.assistant_turns where user_id = v_user;
  get diagnostics v_deleted = row_count;
  update public.assistant_threads set updated_at = now() where user_id = v_user;
  return jsonb_build_object('deletedCount', v_deleted);
end;
$$;

revoke all on function public.clear_assistant_history() from public, anon;
grant execute on function public.clear_assistant_history() to authenticated;
