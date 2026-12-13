-- Deutsch Master Final v5.1
-- Security hardening + tutor-state support.
begin;

-- Tutor unlock history: once a topic was unlocked/mastered, decay should not relock it.
alter table public.user_objective_state
  add column if not exists first_mastered_at timestamptz,
  add column if not exists first_unlocked_at timestamptz;

-- CRITICAL: published mastery guides must never carry closed-item answer keys.
-- Closed questions live in exercises; solutions live only in server-only tables.
update public.content_items
set structured_body = structured_body - 'closed_items',
    updated_at = now()
where code like '%__MASTERY_GUIDE'
  and structured_body ? 'closed_items';

-- Make membership helper explicit and non-public.
revoke all on function public.is_private_app_member() from public;
grant execute on function public.is_private_app_member() to authenticated, service_role;

-- Anonymous access is not used in this private two-user application.
revoke all on all tables in schema public from anon;

-- Replace permissive curriculum/content SELECT policies with member-only policies.
do $$
declare
  t text;
begin
  foreach t in array array['cefr_levels', 'skills', 'content_types', 'objective_relation_types', 'application_domains', 'exercise_types', 'content_item_types', 'error_types', 'curricula', 'curriculum_phases', 'modules', 'learning_objectives', 'objective_skills', 'objective_content_types', 'objective_domains', 'objective_prerequisites', 'objective_relations', 'review_profiles', 'review_profile_steps', 'objective_review_profiles', 'assessment_systems', 'assessment_sections', 'objective_assessment_sections', 'objective_content_items', 'source_documents', 'content_item_sources', 'parts_of_speech', 'grammatical_genders', 'lexemes', 'lexeme_forms', 'lexeme_senses', 'collocations', 'objective_lexemes', 'exercise_objectives', 'exercise_options', 'rubrics', 'rubric_criteria']
  loop
    execute format('drop policy if exists %I on public.%I','read_' || t,t);
    execute format('drop policy if exists %I on public.%I','dm_member_read_' || t,t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (public.is_private_app_member())',
      'dm_member_read_' || t,t
    );
    execute format('grant select on table public.%I to authenticated, service_role',t);
  end loop;
end $$;

drop policy if exists read_published_content_items on public.content_items;
drop policy if exists dm_member_read_published_content_items on public.content_items;
create policy dm_member_read_published_content_items
on public.content_items for select to authenticated
using (status='published' and public.is_private_app_member());

drop policy if exists read_published_exercises on public.exercises;
drop policy if exists dm_member_read_published_exercises on public.exercises;
create policy dm_member_read_published_exercises
on public.exercises for select to authenticated
using (is_published=true and public.is_private_app_member());

grant select on public.content_items, public.exercises to authenticated, service_role;

-- Answer-key tables: defense in depth.
revoke all on public.exercise_solutions, public.exercise_option_keys from anon, authenticated;
grant select,insert,update,delete on public.exercise_solutions, public.exercise_option_keys to service_role;

-- Direct user-owned tables: must be both a private member and the owner.
alter policy profiles_own_all on public.profiles
using (public.is_private_app_member() and (select auth.uid())=user_id)
with check (public.is_private_app_member() and (select auth.uid())=user_id);

alter policy study_preferences_own_all on public.study_preferences
using (public.is_private_app_member() and (select auth.uid())=user_id)
with check (public.is_private_app_member() and (select auth.uid())=user_id);

alter policy user_objective_state_own_all on public.user_objective_state
using (public.is_private_app_member() and (select auth.uid())=user_id)
with check (public.is_private_app_member() and (select auth.uid())=user_id);

alter policy review_events_own_all on public.review_events
using (public.is_private_app_member() and (select auth.uid())=user_id)
with check (public.is_private_app_member() and (select auth.uid())=user_id);

alter policy exercise_attempts_own_all on public.exercise_attempts
using (public.is_private_app_member() and (select auth.uid())=user_id)
with check (public.is_private_app_member() and (select auth.uid())=user_id);

alter policy user_error_state_own_all on public.user_error_state
using (public.is_private_app_member() and (select auth.uid())=user_id)
with check (public.is_private_app_member() and (select auth.uid())=user_id);

alter policy study_sessions_own_all on public.study_sessions
using (public.is_private_app_member() and (select auth.uid())=user_id)
with check (public.is_private_app_member() and (select auth.uid())=user_id);

alter policy daily_plans_own_all on public.daily_study_plans
using (public.is_private_app_member() and (select auth.uid())=user_id)
with check (public.is_private_app_member() and (select auth.uid())=user_id);

alter policy tutor_threads_own_all on public.tutor_threads
using (public.is_private_app_member() and (select auth.uid())=user_id)
with check (public.is_private_app_member() and (select auth.uid())=user_id);

alter policy tutor_messages_own_all on public.tutor_messages
using (
  public.is_private_app_member()
  and (select auth.uid())=user_id
  and exists (
    select 1 from public.tutor_threads tt
    where tt.id=thread_id and tt.user_id=(select auth.uid())
  )
)
with check (
  public.is_private_app_member()
  and (select auth.uid())=user_id
  and exists (
    select 1 from public.tutor_threads tt
    where tt.id=thread_id and tt.user_id=(select auth.uid())
  )
);

alter policy assessment_runs_own_all on public.assessment_runs
using (public.is_private_app_member() and (select auth.uid())=user_id)
with check (public.is_private_app_member() and (select auth.uid())=user_id);

-- Child-table policies inherit ownership through the parent, and also require membership.
alter policy attempt_errors_own_select on public.attempt_errors
using (
  public.is_private_app_member()
  and exists (
    select 1 from public.exercise_attempts ea
    where ea.id=attempt_id and ea.user_id=(select auth.uid())
  )
);
alter policy attempt_errors_own_insert on public.attempt_errors
with check (
  public.is_private_app_member()
  and exists (
    select 1 from public.exercise_attempts ea
    where ea.id=attempt_id and ea.user_id=(select auth.uid())
  )
);
alter policy attempt_errors_own_update on public.attempt_errors
using (
  public.is_private_app_member()
  and exists (
    select 1 from public.exercise_attempts ea
    where ea.id=attempt_id and ea.user_id=(select auth.uid())
  )
)
with check (
  public.is_private_app_member()
  and exists (
    select 1 from public.exercise_attempts ea
    where ea.id=attempt_id and ea.user_id=(select auth.uid())
  )
);
alter policy attempt_errors_own_delete on public.attempt_errors
using (
  public.is_private_app_member()
  and exists (
    select 1 from public.exercise_attempts ea
    where ea.id=attempt_id and ea.user_id=(select auth.uid())
  )
);

alter policy plan_items_own_select on public.daily_study_plan_items
using (
  public.is_private_app_member()
  and exists (
    select 1 from public.daily_study_plans p
    where p.id=plan_id and p.user_id=(select auth.uid())
  )
);
alter policy plan_items_own_insert on public.daily_study_plan_items
with check (
  public.is_private_app_member()
  and exists (
    select 1 from public.daily_study_plans p
    where p.id=plan_id and p.user_id=(select auth.uid())
  )
);
alter policy plan_items_own_update on public.daily_study_plan_items
using (
  public.is_private_app_member()
  and exists (
    select 1 from public.daily_study_plans p
    where p.id=plan_id and p.user_id=(select auth.uid())
  )
)
with check (
  public.is_private_app_member()
  and exists (
    select 1 from public.daily_study_plans p
    where p.id=plan_id and p.user_id=(select auth.uid())
  )
);
alter policy plan_items_own_delete on public.daily_study_plan_items
using (
  public.is_private_app_member()
  and exists (
    select 1 from public.daily_study_plans p
    where p.id=plan_id and p.user_id=(select auth.uid())
  )
);

alter policy assessment_scores_own_select on public.assessment_run_scores
using (
  public.is_private_app_member()
  and exists (
    select 1 from public.assessment_runs ar
    where ar.id=assessment_run_id and ar.user_id=(select auth.uid())
  )
);
alter policy assessment_scores_own_insert on public.assessment_run_scores
with check (
  public.is_private_app_member()
  and exists (
    select 1 from public.assessment_runs ar
    where ar.id=assessment_run_id and ar.user_id=(select auth.uid())
  )
);
alter policy assessment_scores_own_update on public.assessment_run_scores
using (
  public.is_private_app_member()
  and exists (
    select 1 from public.assessment_runs ar
    where ar.id=assessment_run_id and ar.user_id=(select auth.uid())
  )
)
with check (
  public.is_private_app_member()
  and exists (
    select 1 from public.assessment_runs ar
    where ar.id=assessment_run_id and ar.user_id=(select auth.uid())
  )
);
alter policy assessment_scores_own_delete on public.assessment_run_scores
using (
  public.is_private_app_member()
  and exists (
    select 1 from public.assessment_runs ar
    where ar.id=assessment_run_id and ar.user_id=(select auth.uid())
  )
);

commit;

-- v5.2 hygiene: the security-invoker catalog view should also be private-member only.
revoke all on public.objective_catalog from anon;
grant select on public.objective_catalog to authenticated, service_role;
