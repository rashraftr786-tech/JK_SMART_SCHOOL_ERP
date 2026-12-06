-- JK SMART SCHOOLS ERP: align student/admission schema with the current frontend.
-- Apply AFTER 0004_student_attendance.sql. Additive and safe for existing records.

alter table public.erp_students
  add column if not exists admission_number text,
  add column if not exists contact_email text,
  add column if not exists residential_address text,
  add column if not exists date_of_birth_in_words text,
  add column if not exists joining_class_id uuid,
  add column if not exists is_active boolean not null default true;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'erp_students_joining_class_school_fk'
      and conrelid = 'public.erp_students'::regclass
  ) then
    alter table public.erp_students
      add constraint erp_students_joining_class_school_fk
      foreign key (joining_class_id, school_id)
      references public.erp_school_classes(id, school_id)
      on delete restrict;
  end if;
end $$;

create unique index if not exists erp_students_school_admission_number_uk
  on public.erp_students (school_id, lower(admission_number))
  where admission_number is not null and btrim(admission_number) <> '';

alter table public.erp_student_admissions
  add column if not exists is_transfer_student boolean not null default false,
  add column if not exists transfer_certificate_number text,
  add column if not exists remarks text;

alter table public.erp_student_documents
  add column if not exists original_file_name text,
  add column if not exists mime_type text,
  add column if not exists file_size_bytes bigint,
  add column if not exists version_number integer not null default 1;

-- The UI's established labels are retained while the original migration labels
-- remain accepted for any records already entered by an administrator.
alter table public.erp_student_documents
  drop constraint if exists erp_student_documents_document_type_check;
alter table public.erp_student_documents
  add constraint erp_student_documents_document_type_check
  check (document_type in (
    'student_photo','student_photograph','birth_certificate','residence_proof',
    'aadhaar_card','student_aadhaar','ration_card_eticket','ration_card',
    'blood_group_report','bank_passbook','transfer_certificate','other'
  ));

create index if not exists erp_students_school_admission_number_idx
  on public.erp_students (school_id, admission_number);

comment on column public.erp_students.admission_number is
  'School-issued student admission identifier used by the student register.';
comment on column public.erp_students.is_active is
  'Operational active flag used by class allocation; historical student records are retained.';
comment on table public.erp_student_admissions is
  'Session-specific enrolment history; promotion creates a new row rather than overwriting prior sessions.';

-- Verification history is append-only. The actor must be the authenticated user.
drop policy if exists erp_school_update on public.erp_document_verification_events;\ndrop policy if exists erp_school_insert on public.erp_document_verification_events;
drop policy if exists erp_document_verification_events_insert_actor on public.erp_document_verification_events;
create policy erp_document_verification_events_insert_actor
  on public.erp_document_verification_events
  for insert to authenticated
  with check (
    public.erp_can_manage_school(school_id)
    and actor_id = (select auth.uid())
  );
revoke update, delete on public.erp_document_verification_events from authenticated;
grant select, insert on public.erp_document_verification_events to authenticated;
