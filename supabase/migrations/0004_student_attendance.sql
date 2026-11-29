-- Update 4.1: Student attendance records
-- Apply after 0003_student_admission_academics.sql.
-- School admins and higher school administrators can manage attendance.
-- Teachers are intentionally excluded until teacher/class assignment permissions are implemented.

create table if not exists public.erp_student_attendance (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references public.erp_students(id) on delete restrict,
  admission_id uuid not null references public.erp_student_admissions(id) on delete restrict,
  academic_session_id uuid not null references public.erp_academic_sessions(id) on delete restrict,
  class_id uuid not null references public.erp_school_classes(id) on delete restrict,
  attendance_date date not null,
  attendance_status text not null
    check (attendance_status in ('present','absent','leave')),
  remarks text,
  marked_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint erp_student_attendance_admission_date_uk unique (admission_id, attendance_date)
);

create index if not exists erp_student_attendance_school_date_class_idx
  on public.erp_student_attendance (school_id, attendance_date, class_id);
create index if not exists erp_student_attendance_admission_date_idx
  on public.erp_student_attendance (admission_id, attendance_date);

alter table public.erp_student_attendance enable row level security;

drop policy if exists erp_student_attendance_select on public.erp_student_attendance;
create policy erp_student_attendance_select
  on public.erp_student_attendance
  for select to authenticated
  using (private.erp_can_manage_school_as_admin(school_id));

drop policy if exists erp_student_attendance_insert on public.erp_student_attendance;
create policy erp_student_attendance_insert
  on public.erp_student_attendance
  for insert to authenticated
  with check (
    private.erp_can_manage_school_as_admin(school_id)
    and marked_by = (select auth.uid())
  );

drop policy if exists erp_student_attendance_update on public.erp_student_attendance;
create policy erp_student_attendance_update
  on public.erp_student_attendance
  for update to authenticated
  using (private.erp_can_manage_school_as_admin(school_id))
  with check (
    private.erp_can_manage_school_as_admin(school_id)
    and marked_by = (select auth.uid())
  );

grant select, insert, update on public.erp_student_attendance to authenticated;

comment on table public.erp_student_attendance is
  'Daily student attendance keyed uniquely by admission and attendance date. Access is restricted to school administrators and higher administrators.';
