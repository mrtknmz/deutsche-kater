-- Deutsch Master Runtime v5.2 - non-blocking integrity report.

select 'objectives' metric, count(*)::text value from public.learning_objectives where is_active
union all select 'v5_content_items', count(*)::text from public.content_items where version=5 and code like '%__%'
union all select 'v5_exercises', count(*)::text from public.exercises where version=5
union all select 'v5_mcq', count(*)::text from public.exercises where version=5 and code like '%__MCQ_%'
union all select 'v5_mastery', count(*)::text from public.exercises where version=5 and code like '%__MASTERY'
union all select 'v5_solutions', count(*)::text from public.exercise_solutions s join public.exercises e on e.id=s.exercise_id where e.version=5
union all select 'hard_edges', count(*)::text from public.objective_prerequisites where is_required
union all select 'sequencing_edges', count(*)::text from public.objective_relations r join public.objective_relation_types rt on rt.id=r.relation_type_id where rt.code='SEQUENCING'
union all select 'reinforces_edges', count(*)::text from public.objective_relations r join public.objective_relation_types rt on rt.id=r.relation_type_id where rt.code='REINFORCES'
union all select 'active_private_members', count(*)::text from public.private_app_members where is_active
union all select 'review_profiles', count(*)::text from public.review_profiles where code in ('R-GRAM','R-LEX','R-SKILL','R-EXAM','R-FSP')
union all select 'review_profile_steps', count(*)::text from public.review_profile_steps rps join public.review_profiles rp on rp.id=rps.review_profile_id where rp.code in ('R-GRAM','R-LEX','R-SKILL','R-EXAM','R-FSP')
union all select 'primary_review_mappings', count(*)::text from public.objective_review_profiles where is_primary
union all select 'primary_bundle_mappings', count(*)::text from public.objective_bundle_types where is_primary
union all select 'error_types', count(*)::text from public.error_types
union all select 'assessment_systems', count(*)::text from public.assessment_systems where code in ('GOETHE_B2','FSP_GENERIC')
union all select 'assessment_sections', count(*)::text from public.assessment_sections a join public.assessment_systems s on s.id=a.assessment_system_id where s.code in ('GOETHE_B2','FSP_GENERIC')
union all select 'simulation_sets', count(*)::text from public.simulation_sets where is_published
union all select 'simulation_tasks', count(*)::text from public.simulation_tasks
union all select 'simulation_secrets', count(*)::text from public.simulation_task_secrets
union all select 'goethe_simulation_tasks', count(*)::text from public.simulation_tasks st join public.simulation_sets ss on ss.id=st.simulation_set_id where ss.kind='GOETHE_FULL'
union all select 'fsp_simulation_tasks', count(*)::text from public.simulation_tasks st join public.simulation_sets ss on ss.id=st.simulation_set_id where ss.kind='FSP_CASE'
order by metric;

select
  p.code as phase,
  count(lo.id) as objective_count
from public.curriculum_phases p
join public.modules m on m.phase_id=p.id
join public.learning_objectives lo on lo.module_id=m.id
join public.curricula c on c.id=p.curriculum_id
where c.code='DE_MASTER'
group by p.phase_order,p.code
order by p.phase_order;

select
  m.handle,
  m.user_id,
  m.is_active,
  p.display_name,
  sp.daily_minutes_target,
  sp.mastery_target,
  sp.fast_track_enabled,
  sp.goethe_readiness_target,
  sp.fsp_region,
  sp.current_goal
from public.private_app_members m
left join public.profiles p on p.user_id=m.user_id
left join public.study_preferences sp on sp.user_id=m.user_id
order by m.handle;

select
  ss.code as simulation_set,
  ss.kind,
  count(st.id) as task_count,
  count(sec.simulation_task_id) as secret_count
from public.simulation_sets ss
left join public.simulation_tasks st on st.simulation_set_id=ss.id
left join public.simulation_task_secrets sec on sec.simulation_task_id=st.id
group by ss.code,ss.kind
order by ss.code;
