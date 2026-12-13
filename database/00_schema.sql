-- Deutsch Master: A1-B2.1 + Goethe B2 + FSP Bridge
-- Supabase/PostgreSQL normalized schema
-- Designed for: 310 atomic learning objectives, PDF generation, adaptive tutor, SRS, Goethe/FSP practice

begin;

-- -----------------------------------------------------------------------------
-- 0) Extensions / helper functions
-- -----------------------------------------------------------------------------
create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1) Controlled vocabularies / lookup tables
-- -----------------------------------------------------------------------------
create table public.cefr_levels (
  id            smallint generated always as identity primary key,
  code          text not null unique,
  rank_order    smallint not null unique,
  label         text not null,
  check (code in ('A1','A2','B1','B2','C1','C2'))
);

create table public.skills (
  id            smallint generated always as identity primary key,
  code          text not null unique,
  label         text not null,
  description   text
);

create table public.content_types (
  id            smallint generated always as identity primary key,
  code          text not null unique,
  label         text not null,
  description   text
);

create table public.objective_relation_types (
  id            smallint generated always as identity primary key,
  code          text not null unique,
  label         text not null,
  is_directional boolean not null default true
);

create table public.application_domains (
  id            smallint generated always as identity primary key,
  code          text not null unique,
  label         text not null,
  description   text
);

create table public.exercise_types (
  id            smallint generated always as identity primary key,
  code          text not null unique,
  label         text not null,
  productive    boolean not null default false,
  description   text
);

create table public.content_item_types (
  id            smallint generated always as identity primary key,
  code          text not null unique,
  label         text not null,
  description   text
);

create table public.error_types (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  label         text not null,
  description   text,
  parent_id     uuid references public.error_types(id) on delete set null
);

-- -----------------------------------------------------------------------------
-- 2) Curriculum hierarchy
-- -----------------------------------------------------------------------------
create table public.curricula (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  name          text not null,
  version       text not null,
  description   text,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.curriculum_phases (
  id                    uuid primary key default gen_random_uuid(),
  curriculum_id         uuid not null references public.curricula(id) on delete cascade,
  code                  text not null,
  name                  text not null,
  phase_order           smallint not null,
  cefr_min_level_id     smallint references public.cefr_levels(id),
  cefr_target_level_id  smallint references public.cefr_levels(id),
  description           text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (curriculum_id, code),
  unique (curriculum_id, phase_order)
);

create table public.modules (
  id            uuid primary key default gen_random_uuid(),
  phase_id      uuid not null references public.curriculum_phases(id) on delete cascade,
  code          text not null,
  name          text not null,
  module_order  smallint not null,
  description   text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (phase_id, code),
  unique (phase_id, module_order)
);

-- -----------------------------------------------------------------------------
-- 3) Atomic learning objectives (the 310 objectives live here)
-- -----------------------------------------------------------------------------
create table public.learning_objectives (
  id                    uuid primary key default gen_random_uuid(),
  topic_code            text not null unique,
  module_id             uuid not null references public.modules(id) on delete cascade,
  objective_order       smallint not null,
  title                 text not null,
  description           text,
  cefr_min_level_id     smallint not null references public.cefr_levels(id),
  cefr_target_level_id  smallint not null references public.cefr_levels(id),
  estimated_minutes     smallint,
  is_active             boolean not null default true,
  version               integer not null default 1,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (module_id, objective_order),
  check (estimated_minutes is null or estimated_minutes > 0)
);

-- An objective can involve more than one skill: e.g. Sprechen + Schreiben.
create table public.objective_skills (
  objective_id  uuid not null references public.learning_objectives(id) on delete cascade,
  skill_id      smallint not null references public.skills(id),
  is_primary    boolean not null default false,
  primary key (objective_id, skill_id)
);

-- An objective can use more than one pedagogical content type.
create table public.objective_content_types (
  objective_id    uuid not null references public.learning_objectives(id) on delete cascade,
  content_type_id smallint not null references public.content_types(id),
  is_primary      boolean not null default false,
  primary key (objective_id, content_type_id)
);

-- General German / Goethe B2 / Medical-FSP, etc.
create table public.objective_domains (
  objective_id  uuid not null references public.learning_objectives(id) on delete cascade,
  domain_id     smallint not null references public.application_domains(id),
  is_primary    boolean not null default false,
  primary key (objective_id, domain_id)
);

-- N:M prerequisites; supports multiple prerequisite objectives.
create table public.objective_prerequisites (
  objective_id               uuid not null references public.learning_objectives(id) on delete cascade,
  prerequisite_objective_id  uuid not null references public.learning_objectives(id) on delete restrict,
  is_required                boolean not null default true,
  weight                     numeric(4,3) not null default 1.000,
  notes                      text,
  primary key (objective_id, prerequisite_objective_id),
  check (objective_id <> prerequisite_objective_id),
  check (weight > 0 and weight <= 1)
);

-- Spiral / contrast / reinforces / transfer relationships.
create table public.objective_relations (
  source_objective_id  uuid not null references public.learning_objectives(id) on delete cascade,
  target_objective_id  uuid not null references public.learning_objectives(id) on delete cascade,
  relation_type_id     smallint not null references public.objective_relation_types(id),
  strength             numeric(4,3) not null default 1.000,
  notes                text,
  primary key (source_objective_id, target_objective_id, relation_type_id),
  check (source_objective_id <> target_objective_id),
  check (strength > 0 and strength <= 1)
);

-- -----------------------------------------------------------------------------
-- 4) Review / spaced repetition model
-- -----------------------------------------------------------------------------
create table public.review_profiles (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  name          text not null,
  description   text,
  adaptive      boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.review_profile_steps (
  id                  uuid primary key default gen_random_uuid(),
  review_profile_id   uuid not null references public.review_profiles(id) on delete cascade,
  step_no             smallint not null,
  day_offset          integer not null,
  activity_mode       text not null,
  min_mastery_to_skip numeric(5,4),
  notes               text,
  unique (review_profile_id, step_no),
  unique (review_profile_id, day_offset),
  check (day_offset >= 0),
  check (min_mastery_to_skip is null or (min_mastery_to_skip >= 0 and min_mastery_to_skip <= 1))
);

create table public.objective_review_profiles (
  objective_id      uuid not null references public.learning_objectives(id) on delete cascade,
  review_profile_id uuid not null references public.review_profiles(id) on delete restrict,
  is_primary        boolean not null default true,
  primary key (objective_id, review_profile_id)
);

-- -----------------------------------------------------------------------------
-- 5) Goethe/FSP assessment mapping
-- -----------------------------------------------------------------------------
create table public.assessment_systems (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  name          text not null,
  description   text,
  official_url  text,
  version_label text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.assessment_sections (
  id                    uuid primary key default gen_random_uuid(),
  assessment_system_id  uuid not null references public.assessment_systems(id) on delete cascade,
  code                  text not null,
  name                  text not null,
  section_order         smallint not null,
  duration_minutes      smallint,
  passing_score_percent numeric(5,2),
  description           text,
  unique (assessment_system_id, code),
  unique (assessment_system_id, section_order),
  check (duration_minutes is null or duration_minutes > 0),
  check (passing_score_percent is null or (passing_score_percent >= 0 and passing_score_percent <= 100))
);

create table public.objective_assessment_sections (
  objective_id          uuid not null references public.learning_objectives(id) on delete cascade,
  assessment_section_id uuid not null references public.assessment_sections(id) on delete cascade,
  relevance_weight      numeric(4,3) not null default 1.000,
  primary key (objective_id, assessment_section_id),
  check (relevance_weight > 0 and relevance_weight <= 1)
);

-- -----------------------------------------------------------------------------
-- 6) Reusable source-of-truth content for both PDF and web tutor
-- -----------------------------------------------------------------------------
create table public.content_items (
  id                    uuid primary key default gen_random_uuid(),
  content_item_type_id  smallint not null references public.content_item_types(id),
  code                  text unique,
  title                 text,
  body_markdown         text,
  structured_body       jsonb,
  language_code         text not null default 'de',
  cefr_level_id         smallint references public.cefr_levels(id),
  estimated_minutes     smallint,
  status                text not null default 'draft',
  version               integer not null default 1,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (status in ('draft','review','published','archived')),
  check (estimated_minutes is null or estimated_minutes > 0),
  check (body_markdown is not null or structured_body is not null)
);

create table public.objective_content_items (
  objective_id    uuid not null references public.learning_objectives(id) on delete cascade,
  content_item_id uuid not null references public.content_items(id) on delete cascade,
  relation_role   text not null default 'teaches',
  display_order   smallint not null default 1,
  primary key (objective_id, content_item_id),
  check (relation_role in ('teaches','explains','example','error_trap','b2_upgrade','practice','reference'))
);

create table public.source_documents (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  publisher     text,
  url           text,
  publication_date date,
  accessed_at   timestamptz,
  source_type   text not null default 'web',
  notes         text,
  unique (url)
);

create table public.content_item_sources (
  id                 uuid primary key default gen_random_uuid(),
  content_item_id    uuid not null references public.content_items(id) on delete cascade,
  source_document_id uuid not null references public.source_documents(id) on delete cascade,
  locator            text,
  notes              text
);

create unique index uq_content_item_source_locator
  on public.content_item_sources(content_item_id, source_document_id, coalesce(locator, ''));

-- -----------------------------------------------------------------------------
-- 7) Lexicon / vocabulary / collocations
-- -----------------------------------------------------------------------------
create table public.parts_of_speech (
  id      smallint generated always as identity primary key,
  code    text not null unique,
  label   text not null
);

create table public.grammatical_genders (
  id      smallint generated always as identity primary key,
  code    text not null unique,
  article text not null unique,
  label   text not null,
  check (code in ('M','F','N')),
  check (article in ('der','die','das'))
);

create table public.lexemes (
  id                  uuid primary key default gen_random_uuid(),
  lemma               text not null,
  normalized_lemma    text not null,
  part_of_speech_id   smallint not null references public.parts_of_speech(id),
  gender_id           smallint references public.grammatical_genders(id),
  plural_form         text,
  separable_prefix    text,
  auxiliary_verb      text,
  register_label      text,
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (auxiliary_verb is null or auxiliary_verb in ('haben','sein','haben/sein'))
);

create unique index uq_lexeme_identity
  on public.lexemes(normalized_lemma, part_of_speech_id, coalesce(gender_id, 0));

create table public.lexeme_forms (
  id          uuid primary key default gen_random_uuid(),
  lexeme_id   uuid not null references public.lexemes(id) on delete cascade,
  form_type   text not null,
  form_value  text not null,
  notes       text,
  unique (lexeme_id, form_type, form_value)
);

create table public.lexeme_senses (
  id            uuid primary key default gen_random_uuid(),
  lexeme_id     uuid not null references public.lexemes(id) on delete cascade,
  sense_no      smallint not null,
  definition_de text,
  meaning_tr    text,
  usage_note    text,
  unique (lexeme_id, sense_no)
);

create table public.collocations (
  id            uuid primary key default gen_random_uuid(),
  head_lexeme_id uuid references public.lexemes(id) on delete cascade,
  phrase        text not null,
  meaning_tr    text,
  example_de    text,
  register_label text,
  unique (head_lexeme_id, phrase)
);

create table public.objective_lexemes (
  objective_id uuid not null references public.learning_objectives(id) on delete cascade,
  lexeme_id    uuid not null references public.lexemes(id) on delete cascade,
  importance   smallint not null default 3,
  primary key (objective_id, lexeme_id),
  check (importance between 1 and 5)
);

-- -----------------------------------------------------------------------------
-- 8) Exercise / question bank
-- -----------------------------------------------------------------------------
create table public.exercises (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique,
  exercise_type_id  smallint not null references public.exercise_types(id),
  prompt_markdown   text not null,
  instructions_tr   text,
  difficulty        smallint not null default 3,
  cefr_level_id     smallint references public.cefr_levels(id),
  time_limit_seconds integer,
  is_published      boolean not null default false,
  version           integer not null default 1,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (difficulty between 1 and 5),
  check (time_limit_seconds is null or time_limit_seconds > 0)
);

create table public.exercise_objectives (
  exercise_id  uuid not null references public.exercises(id) on delete cascade,
  objective_id uuid not null references public.learning_objectives(id) on delete cascade,
  weight       numeric(4,3) not null default 1.000,
  primary key (exercise_id, objective_id),
  check (weight > 0 and weight <= 1)
);

create table public.exercise_options (
  id            uuid primary key default gen_random_uuid(),
  exercise_id   uuid not null references public.exercises(id) on delete cascade,
  option_order  smallint not null,
  option_text   text not null,
  unique (exercise_id, option_order)
);

-- Server-only answer keys. RLS is enabled later with no client policy;
-- Supabase service_role can access them from trusted server code.
create table public.exercise_solutions (
  exercise_id        uuid primary key references public.exercises(id) on delete cascade,
  solution_markdown  text,
  solution_json      jsonb,
  explanation_tr     text,
  check (solution_markdown is not null or solution_json is not null)
);

create table public.exercise_option_keys (
  option_id      uuid primary key references public.exercise_options(id) on delete cascade,
  is_correct     boolean not null default false,
  feedback_tr    text
);

-- -----------------------------------------------------------------------------
-- 9) Generic rubrics (Goethe writing/speaking, FSP stations, etc.)
-- -----------------------------------------------------------------------------
create table public.rubrics (
  id                    uuid primary key default gen_random_uuid(),
  code                  text not null unique,
  name                  text not null,
  assessment_section_id uuid references public.assessment_sections(id) on delete set null,
  description           text,
  max_score             numeric(7,2) not null,
  version               integer not null default 1,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (max_score > 0)
);

create table public.rubric_criteria (
  id            uuid primary key default gen_random_uuid(),
  rubric_id     uuid not null references public.rubrics(id) on delete cascade,
  code          text not null,
  name          text not null,
  criterion_order smallint not null,
  max_score     numeric(7,2) not null,
  description   text,
  unique (rubric_id, code),
  unique (rubric_id, criterion_order),
  check (max_score > 0)
);

-- -----------------------------------------------------------------------------
-- 10) Supabase users / learner preferences
-- -----------------------------------------------------------------------------
create table public.profiles (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  display_name  text,
  timezone      text not null default 'Europe/Istanbul',
  locale        text not null default 'tr-TR',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.study_preferences (
  user_id                 uuid primary key references public.profiles(user_id) on delete cascade,
  curriculum_id           uuid not null references public.curricula(id) on delete restrict,
  daily_minutes_target    smallint not null default 180,
  preferred_study_time    time,
  tutor_language          text not null default 'tr',
  exam_target_date        date,
  mastery_target          numeric(5,4) not null default 0.8000,
  adaptive_reviews        boolean not null default true,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  check (daily_minutes_target between 10 and 720),
  check (mastery_target > 0 and mastery_target <= 1)
);

-- -----------------------------------------------------------------------------
-- 11) User mastery / SRS state
-- -----------------------------------------------------------------------------
create table public.user_objective_state (
  user_id               uuid not null references public.profiles(user_id) on delete cascade,
  objective_id          uuid not null references public.learning_objectives(id) on delete cascade,
  status                text not null default 'locked',
  mastery_score         numeric(5,4) not null default 0,
  confidence_score      numeric(5,4),
  attempts_count        integer not null default 0,
  correct_count         integer not null default 0,
  streak_correct        integer not null default 0,
  first_seen_at         timestamptz,
  last_attempt_at       timestamptz,
  last_review_at        timestamptz,
  next_review_at        timestamptz,
  current_review_step   smallint,
  ease_factor           numeric(6,3) not null default 2.500,
  interval_days         integer not null default 0,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  primary key (user_id, objective_id),
  check (status in ('locked','available','learning','review','mastered','suspended')),
  check (mastery_score between 0 and 1),
  check (confidence_score is null or confidence_score between 0 and 1),
  check (attempts_count >= 0 and correct_count >= 0 and correct_count <= attempts_count),
  check (streak_correct >= 0),
  check (interval_days >= 0)
);

create table public.review_events (
  id                      bigint generated always as identity primary key,
  user_id                 uuid not null references public.profiles(user_id) on delete cascade,
  objective_id            uuid not null references public.learning_objectives(id) on delete cascade,
  review_profile_step_id  uuid references public.review_profile_steps(id) on delete set null,
  scheduled_for           timestamptz,
  reviewed_at             timestamptz not null default now(),
  outcome                 smallint not null,
  mastery_before          numeric(5,4),
  mastery_after           numeric(5,4),
  response_ms             integer,
  notes                   text,
  check (outcome between 0 and 5),
  check (mastery_before is null or mastery_before between 0 and 1),
  check (mastery_after is null or mastery_after between 0 and 1),
  check (response_ms is null or response_ms >= 0)
);

-- -----------------------------------------------------------------------------
-- 12) Exercise attempts / error bank
-- -----------------------------------------------------------------------------
create table public.exercise_attempts (
  id                bigint generated always as identity primary key,
  user_id           uuid not null references public.profiles(user_id) on delete cascade,
  exercise_id       uuid not null references public.exercises(id) on delete cascade,
  attempt_no        integer not null default 1,
  started_at        timestamptz not null default now(),
  submitted_at      timestamptz,
  response_text     text,
  response_json     jsonb,
  is_correct        boolean,
  score             numeric(7,3),
  confidence        smallint,
  response_ms       integer,
  feedback_markdown text,
  model_provider    text,
  model_name        text,
  created_at        timestamptz not null default now(),
  unique (user_id, exercise_id, attempt_no),
  check (attempt_no > 0),
  check (confidence is null or confidence between 1 and 4),
  check (response_ms is null or response_ms >= 0)
);

create table public.attempt_errors (
  id               bigint generated always as identity primary key,
  attempt_id       bigint not null references public.exercise_attempts(id) on delete cascade,
  error_type_id    uuid not null references public.error_types(id) on delete restrict,
  objective_id     uuid references public.learning_objectives(id) on delete set null,
  excerpt          text,
  correction       text,
  explanation_tr   text,
  severity         smallint not null default 2,
  check (severity between 1 and 3)
);

create index idx_attempt_errors_attempt on public.attempt_errors(attempt_id);

create table public.user_error_state (
  user_id          uuid not null references public.profiles(user_id) on delete cascade,
  error_type_id    uuid not null references public.error_types(id) on delete cascade,
  objective_id     uuid not null references public.learning_objectives(id) on delete cascade,
  occurrence_count integer not null default 0,
  last_seen_at     timestamptz,
  resolved_at      timestamptz,
  mastery_score    numeric(5,4) not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  primary key (user_id, error_type_id, objective_id),
  check (occurrence_count >= 0),
  check (mastery_score between 0 and 1)
);

-- -----------------------------------------------------------------------------
-- 13) Study sessions / daily tutor plan
-- -----------------------------------------------------------------------------
create table public.study_sessions (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.profiles(user_id) on delete cascade,
  started_at        timestamptz not null default now(),
  ended_at          timestamptz,
  planned_minutes   smallint,
  actual_minutes    smallint,
  session_type      text not null default 'daily',
  summary           text,
  created_at        timestamptz not null default now(),
  check (planned_minutes is null or planned_minutes > 0),
  check (actual_minutes is null or actual_minutes >= 0)
);

create table public.daily_study_plans (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.profiles(user_id) on delete cascade,
  plan_date         date not null,
  curriculum_id     uuid not null references public.curricula(id) on delete restrict,
  target_minutes    smallint not null default 180,
  generated_by      text not null default 'algorithm',
  status            text not null default 'planned',
  rationale         text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (user_id, plan_date),
  check (target_minutes > 0),
  check (generated_by in ('algorithm','tutor','manual')),
  check (status in ('planned','active','completed','skipped'))
);

create table public.daily_study_plan_items (
  id                uuid primary key default gen_random_uuid(),
  plan_id           uuid not null references public.daily_study_plans(id) on delete cascade,
  item_order        smallint not null,
  activity_type     text not null,
  objective_id      uuid references public.learning_objectives(id) on delete set null,
  exercise_id       uuid references public.exercises(id) on delete set null,
  planned_minutes   smallint not null,
  status            text not null default 'pending',
  rationale         text,
  completed_at      timestamptz,
  unique (plan_id, item_order),
  check (planned_minutes > 0),
  check (activity_type in ('review','learn','grammar_production','vocabulary','reading','listening','writing','speaking','exam','fsp_roleplay','error_bank')),
  check (status in ('pending','active','completed','skipped'))
);

-- -----------------------------------------------------------------------------
-- 14) Tutor conversation log (the database, not the LLM context, is memory)
-- -----------------------------------------------------------------------------
create table public.tutor_threads (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(user_id) on delete cascade,
  title         text,
  context_type  text not null default 'study',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  archived_at   timestamptz,
  check (context_type in ('study','grammar','writing','speaking','goethe_exam','fsp'))
);

create table public.tutor_messages (
  id              bigint generated always as identity primary key,
  thread_id       uuid not null references public.tutor_threads(id) on delete cascade,
  user_id         uuid not null references public.profiles(user_id) on delete cascade,
  role            text not null,
  message_text    text,
  message_json    jsonb,
  objective_id    uuid references public.learning_objectives(id) on delete set null,
  created_at      timestamptz not null default now(),
  model_provider  text,
  model_name      text,
  input_tokens    integer,
  output_tokens   integer,
  latency_ms      integer,
  check (role in ('user','assistant','system','tool')),
  check (message_text is not null or message_json is not null),
  check (input_tokens is null or input_tokens >= 0),
  check (output_tokens is null or output_tokens >= 0),
  check (latency_ms is null or latency_ms >= 0)
);

-- -----------------------------------------------------------------------------
-- 15) Goethe/FSP mock runs and rubric scores
-- -----------------------------------------------------------------------------
create table public.assessment_runs (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references public.profiles(user_id) on delete cascade,
  assessment_system_id  uuid not null references public.assessment_systems(id) on delete restrict,
  assessment_section_id uuid references public.assessment_sections(id) on delete restrict,
  started_at            timestamptz not null default now(),
  finished_at           timestamptz,
  raw_score             numeric(8,3),
  percentage_score      numeric(5,2),
  passed                boolean,
  timed                 boolean not null default true,
  notes                 text,
  created_at            timestamptz not null default now(),
  check (percentage_score is null or (percentage_score >= 0 and percentage_score <= 100))
);

create table public.assessment_run_scores (
  assessment_run_id uuid not null references public.assessment_runs(id) on delete cascade,
  rubric_criterion_id uuid not null references public.rubric_criteria(id) on delete restrict,
  score             numeric(7,2) not null,
  feedback          text,
  primary key (assessment_run_id, rubric_criterion_id),
  check (score >= 0)
);

-- -----------------------------------------------------------------------------
-- 16) Useful indexes
-- -----------------------------------------------------------------------------
create index idx_phases_curriculum_order
  on public.curriculum_phases(curriculum_id, phase_order);

create index idx_modules_phase_order
  on public.modules(phase_id, module_order);

create index idx_objectives_module_order
  on public.learning_objectives(module_id, objective_order);

create index idx_objectives_cefr_target
  on public.learning_objectives(cefr_target_level_id);

create index idx_objective_prereq_reverse
  on public.objective_prerequisites(prerequisite_objective_id, objective_id);

create index idx_objective_relations_target
  on public.objective_relations(target_objective_id, relation_type_id);

create index idx_objective_skills_skill
  on public.objective_skills(skill_id, objective_id);

create index idx_objective_domains_domain
  on public.objective_domains(domain_id, objective_id);

create index idx_content_items_type_status
  on public.content_items(content_item_type_id, status);

create index idx_objective_content_items_objective_order
  on public.objective_content_items(objective_id, display_order);

create index idx_lexemes_normalized
  on public.lexemes(normalized_lemma);

create index idx_exercise_objectives_objective
  on public.exercise_objectives(objective_id, exercise_id);

create index idx_user_objective_due
  on public.user_objective_state(user_id, next_review_at)
  where status in ('learning','review');

create index idx_user_objective_mastery
  on public.user_objective_state(user_id, mastery_score);

create index idx_review_events_user_objective_date
  on public.review_events(user_id, objective_id, reviewed_at desc);

create index idx_attempts_user_date
  on public.exercise_attempts(user_id, created_at desc);

create index idx_user_errors_open
  on public.user_error_state(user_id, last_seen_at desc)
  where resolved_at is null;

create index idx_plan_items_plan_order
  on public.daily_study_plan_items(plan_id, item_order);

create index idx_tutor_messages_thread_date
  on public.tutor_messages(thread_id, created_at);

create index idx_assessment_runs_user_date
  on public.assessment_runs(user_id, started_at desc);

-- -----------------------------------------------------------------------------
-- 17) updated_at triggers
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'curricula','curriculum_phases','modules','learning_objectives','review_profiles',
    'assessment_systems','content_items','lexemes','exercises','rubrics','profiles',
    'study_preferences','user_objective_state','user_error_state','daily_study_plans',
    'tutor_threads'
  ]
  loop
    execute format('drop trigger if exists trg_%I_updated_at on public.%I', t, t);
    execute format(
      'create trigger trg_%I_updated_at before update on public.%I for each row execute function public.set_updated_at()',
      t, t
    );
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 18) Convenience view for PDF generation / curriculum navigation
-- PostgreSQL 15+ security_invoker view is appropriate for Supabase.
-- -----------------------------------------------------------------------------
create or replace view public.objective_catalog
with (security_invoker = true)
as
select
  lo.id,
  lo.topic_code,
  c.code as curriculum_code,
  cp.code as phase_code,
  cp.name as phase_name,
  cp.phase_order,
  m.code as module_code,
  m.name as module_name,
  m.module_order,
  lo.objective_order,
  lo.title,
  min_cefr.code as cefr_min,
  target_cefr.code as cefr_target,
  coalesce(string_agg(distinct s.code, ',' order by s.code), '') as skills,
  coalesce(string_agg(distinct ct.code, ',' order by ct.code), '') as content_types,
  coalesce(string_agg(distinct ad.code, ',' order by ad.code), '') as domains
from public.learning_objectives lo
join public.modules m on m.id = lo.module_id
join public.curriculum_phases cp on cp.id = m.phase_id
join public.curricula c on c.id = cp.curriculum_id
join public.cefr_levels min_cefr on min_cefr.id = lo.cefr_min_level_id
join public.cefr_levels target_cefr on target_cefr.id = lo.cefr_target_level_id
left join public.objective_skills osk on osk.objective_id = lo.id
left join public.skills s on s.id = osk.skill_id
left join public.objective_content_types oct on oct.objective_id = lo.id
left join public.content_types ct on ct.id = oct.content_type_id
left join public.objective_domains od on od.objective_id = lo.id
left join public.application_domains ad on ad.id = od.domain_id
group by
  lo.id, lo.topic_code, c.code,
  cp.code, cp.name, cp.phase_order,
  m.code, m.name, m.module_order,
  lo.objective_order, lo.title,
  min_cefr.code, target_cefr.code;

-- -----------------------------------------------------------------------------
-- 19) Explicit Supabase Data API grants
-- 2026+ Supabase projects may not auto-expose new public tables.
-- Revoke/grant only objects owned by this schema; do not globally change unrelated tables.
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'cefr_levels','skills','content_types','objective_relation_types','application_domains',
    'exercise_types','content_item_types','error_types','curricula','curriculum_phases','modules',
    'learning_objectives','objective_skills','objective_content_types','objective_domains',
    'objective_prerequisites','objective_relations','review_profiles','review_profile_steps',
    'objective_review_profiles','assessment_systems','assessment_sections',
    'objective_assessment_sections','content_items','objective_content_items','source_documents',
    'content_item_sources','parts_of_speech','grammatical_genders','lexemes','lexeme_forms',
    'lexeme_senses','collocations','objective_lexemes','exercises','exercise_objectives',
    'exercise_options','rubrics','rubric_criteria'
  ]
  loop
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select on table public.%I to anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;

  foreach t in array array[
    'profiles','study_preferences','user_objective_state','review_events','exercise_attempts',
    'attempt_errors','user_error_state','study_sessions','daily_study_plans','daily_study_plan_items',
    'tutor_threads','tutor_messages','assessment_runs','assessment_run_scores'
  ]
  loop
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated, service_role', t);
  end loop;

  foreach t in array array['exercise_solutions','exercise_option_keys']
  loop
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
end $$;

-- Identity sequences needed by authenticated inserts on user-owned event tables.
grant usage, select on sequence public.review_events_id_seq to authenticated, service_role;
grant usage, select on sequence public.exercise_attempts_id_seq to authenticated, service_role;
grant usage, select on sequence public.attempt_errors_id_seq to authenticated, service_role;
grant usage, select on sequence public.tutor_messages_id_seq to authenticated, service_role;

-- Lookup-table identity sequences are server-managed.
grant usage, select on sequence public.cefr_levels_id_seq to service_role;
grant usage, select on sequence public.skills_id_seq to service_role;
grant usage, select on sequence public.content_types_id_seq to service_role;
grant usage, select on sequence public.objective_relation_types_id_seq to service_role;
grant usage, select on sequence public.application_domains_id_seq to service_role;
grant usage, select on sequence public.exercise_types_id_seq to service_role;
grant usage, select on sequence public.content_item_types_id_seq to service_role;
grant usage, select on sequence public.parts_of_speech_id_seq to service_role;
grant usage, select on sequence public.grammatical_genders_id_seq to service_role;

grant select on public.objective_catalog to anon, authenticated, service_role;

-- Trigger helper is internal; clients do not need direct EXECUTE permission.
revoke execute on function public.set_updated_at() from anon, authenticated;
grant execute on function public.set_updated_at() to service_role;

-- -----------------------------------------------------------------------------
-- 20) RLS: static curriculum/content is readable; user runtime data is owner-only.
-- -----------------------------------------------------------------------------

-- Static/read-only content tables
alter table public.cefr_levels enable row level security;
alter table public.skills enable row level security;
alter table public.content_types enable row level security;
alter table public.objective_relation_types enable row level security;
alter table public.application_domains enable row level security;
alter table public.exercise_types enable row level security;
alter table public.content_item_types enable row level security;
alter table public.error_types enable row level security;
alter table public.curricula enable row level security;
alter table public.curriculum_phases enable row level security;
alter table public.modules enable row level security;
alter table public.learning_objectives enable row level security;
alter table public.objective_skills enable row level security;
alter table public.objective_content_types enable row level security;
alter table public.objective_domains enable row level security;
alter table public.objective_prerequisites enable row level security;
alter table public.objective_relations enable row level security;
alter table public.review_profiles enable row level security;
alter table public.review_profile_steps enable row level security;
alter table public.objective_review_profiles enable row level security;
alter table public.assessment_systems enable row level security;
alter table public.assessment_sections enable row level security;
alter table public.objective_assessment_sections enable row level security;
alter table public.content_items enable row level security;
alter table public.objective_content_items enable row level security;
alter table public.source_documents enable row level security;
alter table public.content_item_sources enable row level security;
alter table public.parts_of_speech enable row level security;
alter table public.grammatical_genders enable row level security;
alter table public.lexemes enable row level security;
alter table public.lexeme_forms enable row level security;
alter table public.lexeme_senses enable row level security;
alter table public.collocations enable row level security;
alter table public.objective_lexemes enable row level security;
alter table public.exercises enable row level security;
alter table public.exercise_objectives enable row level security;
alter table public.exercise_options enable row level security;
alter table public.exercise_solutions enable row level security;
alter table public.exercise_option_keys enable row level security;
alter table public.rubrics enable row level security;
alter table public.rubric_criteria enable row level security;

-- Public curriculum can be read by anon + authenticated clients.
do $$
declare
  t text;
begin
  foreach t in array array[
    'cefr_levels','skills','content_types','objective_relation_types','application_domains',
    'exercise_types','content_item_types','error_types','curricula','curriculum_phases','modules',
    'learning_objectives','objective_skills','objective_content_types','objective_domains',
    'objective_prerequisites','objective_relations','review_profiles','review_profile_steps',
    'objective_review_profiles','assessment_systems','assessment_sections',
    'objective_assessment_sections','objective_content_items','source_documents',
    'content_item_sources','parts_of_speech','grammatical_genders','lexemes','lexeme_forms',
    'lexeme_senses','collocations','objective_lexemes','exercise_objectives',
    'exercise_options','rubrics','rubric_criteria'
  ]
  loop
    execute format(
      'create policy %I on public.%I for select to anon, authenticated using (true)',
      'read_' || t, t
    );
  end loop;
end $$;

create policy read_published_content_items on public.content_items
for select to anon, authenticated
using (status = 'published');

create policy read_published_exercises on public.exercises
for select to anon, authenticated
using (is_published = true);

-- No anon/authenticated SELECT policy is intentionally created for
-- exercise_solutions or exercise_option_keys. Trusted server-side service_role
-- access bypasses RLS; never expose that key to the browser.

-- User-owned tables
alter table public.profiles enable row level security;
alter table public.study_preferences enable row level security;
alter table public.user_objective_state enable row level security;
alter table public.review_events enable row level security;
alter table public.exercise_attempts enable row level security;
alter table public.attempt_errors enable row level security;
alter table public.user_error_state enable row level security;
alter table public.study_sessions enable row level security;
alter table public.daily_study_plans enable row level security;
alter table public.daily_study_plan_items enable row level security;
alter table public.tutor_threads enable row level security;
alter table public.tutor_messages enable row level security;
alter table public.assessment_runs enable row level security;
alter table public.assessment_run_scores enable row level security;

create policy profiles_own_all on public.profiles
for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy study_preferences_own_all on public.study_preferences
for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy user_objective_state_own_all on public.user_objective_state
for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy review_events_own_all on public.review_events
for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy exercise_attempts_own_all on public.exercise_attempts
for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy attempt_errors_own_select on public.attempt_errors
for select to authenticated
using (
  exists (
    select 1 from public.exercise_attempts ea
    where ea.id = attempt_id and ea.user_id = (select auth.uid())
  )
);

create policy attempt_errors_own_insert on public.attempt_errors
for insert to authenticated
with check (
  exists (
    select 1 from public.exercise_attempts ea
    where ea.id = attempt_id and ea.user_id = (select auth.uid())
  )
);

create policy attempt_errors_own_update on public.attempt_errors
for update to authenticated
using (
  exists (
    select 1 from public.exercise_attempts ea
    where ea.id = attempt_id and ea.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.exercise_attempts ea
    where ea.id = attempt_id and ea.user_id = (select auth.uid())
  )
);

create policy attempt_errors_own_delete on public.attempt_errors
for delete to authenticated
using (
  exists (
    select 1 from public.exercise_attempts ea
    where ea.id = attempt_id and ea.user_id = (select auth.uid())
  )
);

create policy user_error_state_own_all on public.user_error_state
for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy study_sessions_own_all on public.study_sessions
for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy daily_plans_own_all on public.daily_study_plans
for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy plan_items_own_select on public.daily_study_plan_items
for select to authenticated
using (
  exists (
    select 1 from public.daily_study_plans p
    where p.id = plan_id and p.user_id = (select auth.uid())
  )
);

create policy plan_items_own_insert on public.daily_study_plan_items
for insert to authenticated
with check (
  exists (
    select 1 from public.daily_study_plans p
    where p.id = plan_id and p.user_id = (select auth.uid())
  )
);

create policy plan_items_own_update on public.daily_study_plan_items
for update to authenticated
using (
  exists (
    select 1 from public.daily_study_plans p
    where p.id = plan_id and p.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.daily_study_plans p
    where p.id = plan_id and p.user_id = (select auth.uid())
  )
);

create policy plan_items_own_delete on public.daily_study_plan_items
for delete to authenticated
using (
  exists (
    select 1 from public.daily_study_plans p
    where p.id = plan_id and p.user_id = (select auth.uid())
  )
);

create policy tutor_threads_own_all on public.tutor_threads
for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy tutor_messages_own_all on public.tutor_messages
for all to authenticated
using (
  (select auth.uid()) = user_id
  and exists (
    select 1 from public.tutor_threads tt
    where tt.id = thread_id and tt.user_id = (select auth.uid())
  )
)
with check (
  (select auth.uid()) = user_id
  and exists (
    select 1 from public.tutor_threads tt
    where tt.id = thread_id and tt.user_id = (select auth.uid())
  )
);

create policy assessment_runs_own_all on public.assessment_runs
for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy assessment_scores_own_select on public.assessment_run_scores
for select to authenticated
using (
  exists (
    select 1 from public.assessment_runs ar
    where ar.id = assessment_run_id and ar.user_id = (select auth.uid())
  )
);

create policy assessment_scores_own_insert on public.assessment_run_scores
for insert to authenticated
with check (
  exists (
    select 1 from public.assessment_runs ar
    where ar.id = assessment_run_id and ar.user_id = (select auth.uid())
  )
);

create policy assessment_scores_own_update on public.assessment_run_scores
for update to authenticated
using (
  exists (
    select 1 from public.assessment_runs ar
    where ar.id = assessment_run_id and ar.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.assessment_runs ar
    where ar.id = assessment_run_id and ar.user_id = (select auth.uid())
  )
);

create policy assessment_scores_own_delete on public.assessment_run_scores
for delete to authenticated
using (
  exists (
    select 1 from public.assessment_runs ar
    where ar.id = assessment_run_id and ar.user_id = (select auth.uid())
  )
);

commit;

-- -----------------------------------------------------------------------------
-- OPTIONAL: pgvector / semantic retrieval for tutor RAG
-- Enable only after choosing an embedding model/dimension.
-- Supabase extension name is `vector`, commonly installed in schema `extensions`.
--
-- create extension if not exists vector with schema extensions;
--
-- create table public.content_embeddings (
--   content_item_id uuid primary key references public.content_items(id) on delete cascade,
--   embedding_model text not null,
--   embedding extensions.vector(<DIMENSION>) not null,
--   updated_at timestamptz not null default now()
-- );
-- -----------------------------------------------------------------------------
