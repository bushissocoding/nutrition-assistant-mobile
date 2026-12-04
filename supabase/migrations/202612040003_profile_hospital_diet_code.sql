alter table public.profiles
  add column if not exists hospital_diet_code text;

alter table public.profiles
  drop constraint if exists profiles_hospital_diet_code_check;

alter table public.profiles
  add constraint profiles_hospital_diet_code_check
    check (hospital_diet_code is null or hospital_diet_code ~ '^[A-Z0-9-]{2,20}$');

grant insert (hospital_diet_code) on public.profiles to authenticated;
grant update (hospital_diet_code) on public.profiles to authenticated;
