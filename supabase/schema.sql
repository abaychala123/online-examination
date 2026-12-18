-- REJI SENIOR SECONDARY SCHOOL
-- Run this entire file in Supabase SQL Editor for the NEW project.
-- IMPORTANT: Never expose the service_role key in browser code.

create extension if not exists pgcrypto;

do $$ begin
  create type public.user_role as enum ('admin','director','teacher','student');
exception when duplicate_object then null; end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  phone text,
  role public.user_role not null default 'student',
  status text not null default 'active' check (status in ('active','pending','suspended')),
  student_code text unique,
  teacher_code text unique,
  grade_level int check (grade_level between 9 and 12),
  stream text check (stream in ('General','Natural','Social')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint student_grade_stream_valid check (
    role <> 'student' or
    (grade_level is not null and
      ((grade_level in (9,10) and coalesce(stream,'General')='General') or
       (grade_level in (11,12) and stream in ('Natural','Social'))))
  )
);

create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  grade_level int not null check (grade_level between 9 and 12),
  stream text not null default 'General' check (stream in ('General','Natural','Social')),
  academic_year text not null,
  created_at timestamptz not null default now(),
  check ((grade_level in (9,10) and stream='General') or (grade_level in (11,12) and stream in ('Natural','Social')))
);

create table if not exists public.student_enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete restrict,
  academic_year text not null,
  enrolled_at timestamptz not null default now(),
  unique(student_id,academic_year)
);

create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  grade_level int not null check (grade_level between 9 and 12),
  stream text not null default 'General' check (stream in ('General','Natural','Social')),
  created_at timestamptz not null default now()
);

create table if not exists public.teachers (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles(id) on delete cascade,
  department text,
  created_at timestamptz not null default now()
);

create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  teacher_id uuid references public.teachers(id) on delete set null,
  title text not null,
  description text,
  created_at timestamptz not null default now(),
  unique(subject_id,class_id)
);

create table if not exists public.exams (
  id uuid primary key default gen_random_uuid(),
  course_id uuid references public.courses(id) on delete restrict,
  title text not null,
  instructions text,
  grade_level int not null check (grade_level between 9 and 12),
  stream text not null default 'General' check (stream in ('General','Natural','Social')),
  opens_at timestamptz not null,
  closes_at timestamptz not null,
  pass_mark numeric(5,2) not null default 50 check (pass_mark between 1 and 100),
  status text not null default 'draft' check (status in ('draft','published','closed','archived')),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  check (closes_at > opens_at),
  check ((grade_level in (9,10) and stream='General') or (grade_level in (11,12) and stream in ('Natural','Social')))
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams(id) on delete cascade,
  question_text text not null,
  option_a text not null,
  option_b text not null,
  option_c text not null,
  option_d text not null,
  correct_option char(1) not null check (correct_option in ('A','B','C','D')),
  points numeric(7,2) not null default 1 check (points > 0),
  explanation text not null,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists questions_exam_idx on public.questions(exam_id);

create table if not exists public.exam_attempts (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams(id) on delete restrict,
  student_id uuid not null references public.profiles(id) on delete restrict,
  status text not null default 'in_progress' check (status in ('in_progress','submitted')),
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  score numeric(5,2),
  passed boolean,
  unique(exam_id,student_id)
);
create index if not exists attempts_student_idx on public.exam_attempts(student_id);

create table if not exists public.exam_answers (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.exam_attempts(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete restrict,
  selected_option char(1) not null check (selected_option in ('A','B','C','D')),
  is_correct boolean not null,
  awarded_points numeric(7,2) not null default 0,
  unique(attempt_id,question_id)
);

create table if not exists public.certificates (
  id uuid primary key default gen_random_uuid(),
  certificate_no text not null unique,
  attempt_id uuid not null unique references public.exam_attempts(id) on delete restrict,
  student_id uuid not null references public.profiles(id) on delete restrict,
  exam_title text not null,
  student_name text not null,
  score numeric(5,2) not null,
  exam_date date not null,
  issued_at timestamptz not null default now()
);

-- Create a profile only from auth metadata. Role is ALWAYS student on public sign-up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public,auth as $$
declare
  v_grade int;
  v_stream text;
begin
  v_grade := nullif(new.raw_user_meta_data->>'grade_level','')::int;
  v_stream := coalesce(new.raw_user_meta_data->>'stream','General');
  insert into public.profiles(id,full_name,email,phone,role,status,student_code,grade_level,stream)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'full_name',''), split_part(new.email,'@',1)),
    new.email,
    nullif(new.raw_user_meta_data->>'phone',''),
    'student',
    'active',
    'REJI-'||to_char(now(),'YY')||'-'||upper(substr(replace(new.id::text,'-',''),1,8)),
    v_grade,
    case when v_grade in (11,12) then v_stream else 'General' end
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created_reji on auth.users;
create trigger on_auth_user_created_reji after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('admin','director') and p.status='active')
$$;
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin' and p.status='active')
$$;
create or replace function public.is_teacher()
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='teacher' and p.status='active')
$$;

-- Start an attempt only inside the exam window, for matching grade/stream, once only.
create or replace function public.start_exam_attempt(p_exam_id uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_exam public.exams; v_student public.profiles; v_attempt uuid;
begin
  select * into v_student from public.profiles where id=auth.uid() and role='student' and status='active';
  if not found then raise exception 'Active student account required'; end if;
  select * into v_exam from public.exams where id=p_exam_id and status='published';
  if not found then raise exception 'Examination is not published'; end if;
  if now() < v_exam.opens_at or now() > v_exam.closes_at then raise exception 'Examination is outside its scheduled time'; end if;
  if v_exam.grade_level <> v_student.grade_level or (v_exam.grade_level in (11,12) and v_exam.stream <> v_student.stream) then raise exception 'You are not assigned to this examination'; end if;
  if not exists(select 1 from public.questions where exam_id=p_exam_id) then raise exception 'No questions have been added'; end if;
  insert into public.exam_attempts(exam_id,student_id) values(p_exam_id,auth.uid()) returning id into v_attempt;
  return v_attempt;
exception when unique_violation then raise exception 'You have already started or submitted this examination'; end $$;

-- Students receive question text/options only, never correct answers or explanations before submission.
create or replace function public.get_exam_questions(p_attempt_id uuid)
returns table(id uuid,question_text text,option_a text,option_b text,option_c text,option_d text,points numeric)
language plpgsql security definer set search_path=public as $$
declare v_attempt public.exam_attempts;
begin
  select * into v_attempt from public.exam_attempts where exam_attempts.id=p_attempt_id and student_id=auth.uid() and status='in_progress';
  if not found then raise exception 'Active examination attempt not found'; end if;
  if now() > (select closes_at from public.exams where exams.id=v_attempt.exam_id) then raise exception 'Examination has closed'; end if;
  return query select q.id,q.question_text,q.option_a,q.option_b,q.option_c,q.option_d,q.points
  from public.questions q where q.exam_id=v_attempt.exam_id order by q.created_at,q.id;
end $$;

-- Server-side marking; client cannot submit scores or mark itself as passed.
create or replace function public.submit_exam_attempt(p_attempt_id uuid,p_answers jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_attempt public.exam_attempts; v_exam public.exams; v_total numeric; v_earned numeric; v_score numeric; v_passed boolean; v_count int; v_cert text; v_name text;
begin
  select * into v_attempt from public.exam_attempts where id=p_attempt_id and student_id=auth.uid() and status='in_progress' for update;
  if not found then raise exception 'Active attempt not found or already submitted'; end if;
  select * into v_exam from public.exams where id=v_attempt.exam_id;
  if now() > v_exam.closes_at then raise exception 'Examination has closed'; end if;
  if jsonb_typeof(p_answers)<>'array' then raise exception 'Answers must be an array'; end if;
  select count(*) into v_count from public.questions where exam_id=v_exam.id;
  if jsonb_array_length(p_answers)<>v_count then raise exception 'Please answer every question before submitting'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_answers) as a(question_id uuid,selected_option text)
    where a.selected_option not in ('A','B','C','D')
  ) then raise exception 'Invalid answer option'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_answers) as a(question_id uuid,selected_option text)
    where not exists(select 1 from public.questions q where q.id=a.question_id and q.exam_id=v_exam.id)
  ) then raise exception 'Answer contains a question outside this examination'; end if;
  if (select count(distinct x.question_id) from jsonb_to_recordset(p_answers) as x(question_id uuid,selected_option text))<>v_count then raise exception 'Duplicate or missing question answers'; end if;
  insert into public.exam_answers(attempt_id,question_id,selected_option,is_correct,awarded_points)
  select v_attempt.id,q.id,a.selected_option,(a.selected_option=q.correct_option),case when a.selected_option=q.correct_option then q.points else 0 end
  from jsonb_to_recordset(p_answers) as a(question_id uuid,selected_option text)
  join public.questions q on q.id=a.question_id and q.exam_id=v_exam.id;
  select coalesce(sum(points),0),coalesce(sum(case when a.is_correct then q.points else 0 end),0)
  into v_total,v_earned
  from public.questions q left join public.exam_answers a on a.question_id=q.id and a.attempt_id=v_attempt.id
  where q.exam_id=v_exam.id;
  if v_total<=0 then raise exception 'Examination has no scorable points'; end if;
  v_score:=round((v_earned/v_total)*100,2);v_passed:=v_score>=v_exam.pass_mark;
  update public.exam_attempts set status='submitted',submitted_at=now(),score=v_score,passed=v_passed where id=v_attempt.id;
  if v_passed then
    select full_name into v_name from public.profiles where id=auth.uid();
    v_cert:='REJI-'||to_char(now(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
    insert into public.certificates(certificate_no,attempt_id,student_id,exam_title,student_name,score,exam_date)
    values(v_cert,v_attempt.id,auth.uid(),v_exam.title,v_name,v_score,current_date);
  end if;
  return jsonb_build_object('score',v_score,'passed',v_passed,'certificate_no',v_cert);
end $$;

-- RLS
alter table public.profiles enable row level security;
alter table public.classes enable row level security;
alter table public.student_enrollments enable row level security;
alter table public.subjects enable row level security;
alter table public.teachers enable row level security;
alter table public.courses enable row level security;
alter table public.exams enable row level security;
alter table public.questions enable row level security;
alter table public.exam_attempts enable row level security;
alter table public.exam_answers enable row level security;
alter table public.certificates enable row level security;

drop policy if exists "profile read self or staff" on public.profiles;
create policy "profile read self or staff" on public.profiles for select to authenticated using (id=auth.uid() or public.is_staff());
drop policy if exists "profile update self safe fields" on public.profiles;
create policy "profile update self safe fields" on public.profiles for update to authenticated using (id=auth.uid()) with check (id=auth.uid() and role=(select p.role from public.profiles p where p.id=auth.uid()) and status=(select p.status from public.profiles p where p.id=auth.uid()));
drop policy if exists "staff manage profiles" on public.profiles;
create policy "staff manage profiles" on public.profiles for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "classes visible authenticated" on public.classes for select to authenticated using (true);
create policy "admin manage classes" on public.classes for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "subjects visible authenticated" on public.subjects for select to authenticated using (true);
create policy "admin manage subjects" on public.subjects for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "enrollment self or staff read" on public.student_enrollments for select to authenticated using (student_id=auth.uid() or public.is_staff());
create policy "admin manage enrollments" on public.student_enrollments for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "teachers visible staff" on public.teachers for select to authenticated using (public.is_staff() or profile_id=auth.uid());
create policy "admin manage teachers" on public.teachers for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "courses read authenticated" on public.courses for select to authenticated using (true);
create policy "admin manage courses" on public.courses for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "exams read published or staff" on public.exams for select to authenticated using (status='published' or public.is_staff() or public.is_teacher());
create policy "staff create exams" on public.exams for insert to authenticated with check ((public.is_staff() or public.is_teacher()) and created_by=auth.uid());
create policy "admin manage exams" on public.exams for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "questions read staff only" on public.questions for select to authenticated using (public.is_staff() or public.is_teacher());
create policy "staff insert questions" on public.questions for insert to authenticated with check ((public.is_staff() or public.is_teacher()) and created_by=auth.uid());
create policy "admin manage questions" on public.questions for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "attempts self or staff read" on public.exam_attempts for select to authenticated using (student_id=auth.uid() or public.is_staff() or public.is_teacher());
create policy "answers staff or owner after submit" on public.exam_answers for select to authenticated using (public.is_staff() or exists(select 1 from public.exam_attempts a where a.id=attempt_id and a.student_id=auth.uid() and a.status='submitted'));
create policy "certificates owner or staff read" on public.certificates for select to authenticated using (student_id=auth.uid() or public.is_staff());

grant usage on schema public to anon,authenticated;
grant select,update on public.profiles to authenticated;
grant select on public.classes,public.subjects,public.courses,public.exams,public.exam_attempts,public.exam_answers,public.certificates to authenticated;
grant insert on public.exams,public.questions to authenticated;
grant select on public.questions to authenticated;
grant execute on function public.start_exam_attempt(uuid) to authenticated;
grant execute on function public.get_exam_questions(uuid) to authenticated;
grant execute on function public.submit_exam_attempt(uuid,jsonb) to authenticated;

-- Promote the FIRST trusted administrator manually after registering its account:
-- 1. Sign up your own account in the portal.
-- 2. Run this query using your exact email in Supabase SQL Editor:
-- update public.profiles set role='admin' where email='YOUR-ADMIN-EMAIL';
-- Never expose service_role keys or allow public sign-up to select admin/teacher roles.
