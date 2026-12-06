-- JK SMART SCHOOLS ERP: school-scoped staff directory.
-- Additive migration. Does not create authentication accounts or alter existing records.
-- Apply only after reviewing the existing Phase 1/2 migrations. The policy block
-- detects the deployed private helper or the repository's public helper function.

create table if not exists public.erp_staff (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete restrict,
  employee_code text,
  full_name text not null check (length(btrim(full_name)) > 0),
  staff_category text not null check (staff_category in ('teaching','non_teaching')),
  designation text not null check (length(btrim(designation)) > 0),
  department text,
  qualification text,
  experience_years numeric(5,1) check (experience_years is null or experience_years >= 0),
  joining_date date,
  phone text,
  email text,
  employment_status text not null default 'active'
    check (employment_status in ('active','on_leave','transferred','relieved')),
  remarks text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists erp_staff_school_employee_code_uk
  on public.erp_staff (school_id, lower(employee_code))
  where employee_code is not null and btrim(employee_code) <> '';
create index if not exists erp_staff_school_name_idx
  on public.erp_staff (school_id, lower(full_name));
create index if not exists erp_staff_school_status_idx
  on public.erp_staff (school_id, employment_status, staff_category);

alter table public.erp_staff enable row level security;
drop policy if exists erp_staff_select on public.erp_staff;
drop policy if exists erp_staff_insert on public.erp_staff;
drop policy if exists erp_staff_update on public.erp_staff;
do $$
declare
  v_manage_function text;
begin
  if to_regprocedure('private.erp_can_manage_school_as_admin(uuid)') is not null then
    v_manage_function := 'private.erp_can_manage_school_as_admin';
  elsif to_regprocedure('private.erp_can_manage_school(uuid)') is not null then
    v_manage_function := 'private.erp_can_manage_school';
  elsif to_regprocedure('public.erp_can_manage_school(uuid)') is not null then
    v_manage_function := 'public.erp_can_manage_school';
  else
    raise exception 'No recognised school-scope authorization function is installed';
  end if;

  execute format('create policy erp_staff_select on public.erp_staff for select to authenticated using (%s(school_id))', v_manage_function);
  execute format('create policy erp_staff_insert on public.erp_staff for insert to authenticated with check (%s(school_id) and created_by = (select auth.uid()))', v_manage_function);
  execute format('create policy erp_staff_update on public.erp_staff for update to authenticated using (%s(school_id)) with check (%s(school_id))', v_manage_function, v_manage_function);
end $$;

grant select, insert, update on public.erp_staff to authenticated;
comment on table public.erp_staff is
  'School-scoped teaching and non-teaching staff directory. Staff login accounts and attendance are separate modules.';
