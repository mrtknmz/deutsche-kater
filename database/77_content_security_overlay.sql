-- Deutsch Master v5.2 content boundary overlay.
-- Learner bundles contain instructional fields only. Closed answers,
-- transcripts, patient cards and post-submission models are released through a
-- separate gated RPC after the learner's own mastery submission is graded.
begin;

create or replace function public.dm_learner_visible_jsonb(p_value jsonb)
returns jsonb
language sql
immutable
parallel safe
as $$
  select case jsonb_typeof(p_value)
    when 'object' then coalesce((
      select jsonb_object_agg(item.key, public.dm_learner_visible_jsonb(item.value))
      from jsonb_each(p_value) item
      where item.key not in (
        'answer','answer_key','correct_answer','solution','solution_json',
        'transcript','hören_transcript','hoeren_transcript','patient_card',
        'model_answer','model_after_submission','post_submission_model',
        'guided_model_after_submission_not_assessed','examiner_notes',
        'secret_payload'
      )
    ), '{}'::jsonb)
    when 'array' then coalesce((
      select jsonb_agg(public.dm_learner_visible_jsonb(item.value) order by item.ordinality)
      from jsonb_array_elements(p_value) with ordinality item(value, ordinality)
    ), '[]'::jsonb)
    else p_value
  end;
$$;

create or replace function public.dm_protected_jsonb(p_value jsonb)
returns jsonb
language sql
immutable
parallel safe
as $$
  select coalesce((
    select jsonb_object_agg(item.key, item.value)
    from jsonb_each(p_value) item
    where item.key in (
      'answer','answer_key','correct_answer','solution','solution_json',
      'transcript','hören_transcript','hoeren_transcript','patient_card',
      'model_answer','model_after_submission','post_submission_model',
      'guided_model_after_submission_not_assessed','examiner_notes',
      'secret_payload'
    )
  ), '{}'::jsonb);
$$;

create or replace function public.get_objective_bundle(p_topic_code text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_eligibility record; v_objective jsonb; v_content jsonb:='[]'; v_exercises jsonb:='[]'; v_state jsonb; v_profile jsonb;
begin
  perform public.dm_assert_member();
  select * into v_eligibility from public.get_objective_eligibility(p_topic_code);
  select c.id,jsonb_build_object(
    'id',c.id,'topic_code',c.topic_code,'title',c.title,'phase_code',c.phase_code,'phase_name',c.phase_name,
    'phase_order',c.phase_order,'module_code',c.module_code,'module_name',c.module_name,'module_order',c.module_order,
    'objective_order',c.objective_order,'cefr_target',c.cefr_target,'skills',c.skills,
    'unlock_state',v_eligibility.unlock_state,'mastery_score',coalesce(s.mastery_score,0),'first_seen_at',s.first_seen_at,'next_review_at',s.next_review_at
  ) into v_id,v_objective from public.objective_catalog c
    left join public.user_objective_state s on s.objective_id=c.id and s.user_id=auth.uid() where c.topic_code=p_topic_code;
  if v_id is null then raise exception 'unknown objective' using errcode='22023'; end if;
  select to_jsonb(s) into v_state from public.user_objective_state s where s.objective_id=v_id and s.user_id=auth.uid();
  if v_eligibility.unlock_state<>'LOCKED' then
    select coalesce(jsonb_agg(jsonb_build_object('code',ci.code,'structured_body',public.dm_learner_visible_jsonb(ci.structured_body)) order by link.display_order),'[]') into v_content
      from public.objective_content_items link join public.content_items ci on ci.id=link.content_item_id and ci.status='published'
      where link.objective_id=v_id;
    select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'code',e.code,'prompt_markdown',e.prompt_markdown,'instructions_tr',e.instructions_tr,
      'options',coalesce((select jsonb_agg(jsonb_build_object('option_order',o.option_order,'option_text',o.option_text) order by o.option_order)
        from public.exercise_options o where o.exercise_id=e.id),'[]')) order by e.code),'[]') into v_exercises
      from public.exercise_objectives eo join public.exercises e on e.id=eo.exercise_id and e.is_published where eo.objective_id=v_id;
    select jsonb_build_object('code',rp.code,'offsets',jsonb_agg(step.day_offset order by step.step_no)) into v_profile
      from public.objective_review_profiles link join public.review_profiles rp on rp.id=link.review_profile_id
      join public.review_profile_steps step on step.review_profile_id=rp.id where link.objective_id=v_id and link.is_primary group by rp.code;
  end if;
  return jsonb_build_object('objective',v_objective,'eligibility',to_jsonb(v_eligibility),'content',v_content,'exercises',v_exercises,'state',v_state,'profile',v_profile);
end $$;

create or replace function public.get_mastery_protected_review(p_topic_code text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_objective uuid; v_review jsonb;
begin
  perform public.dm_assert_member();
  select id into v_objective from public.learning_objectives where topic_code=p_topic_code and is_active;
  if v_objective is null then raise exception 'unknown objective' using errcode='22023'; end if;
  if not exists (
    select 1
    from public.exercise_attempts a
    join public.exercises e on e.id=a.exercise_id and e.code=p_topic_code||'__MASTERY'
    where a.user_id=auth.uid() and a.submitted_at is not null
      and a.grading_status='graded' and a.state_applied_at is not null
  ) then
    raise exception 'mastery review unavailable before graded submission' using errcode='42501';
  end if;
  select public.dm_protected_jsonb(ci.structured_body) into v_review
  from public.objective_content_items link
  join public.content_items ci on ci.id=link.content_item_id and ci.status='published'
  where link.objective_id=v_objective and ci.code=p_topic_code||'__MASTERY_GUIDE';
  return coalesce(v_review, '{}'::jsonb);
end $$;

revoke all on function public.get_objective_bundle(text) from public,anon;
grant execute on function public.get_objective_bundle(text) to authenticated,service_role;
revoke all on function public.get_mastery_protected_review(text) from public,anon;
grant execute on function public.get_mastery_protected_review(text) to authenticated,service_role;

-- RLS is retained as defense in depth, but the browser must not select the raw
-- JSON column because row policies cannot hide individual protected fields.
revoke select on public.content_items from anon,authenticated;
grant select (
  id, content_item_type_id, code, title, body_markdown, language_code,
  cefr_level_id, estimated_minutes, status, version, created_at, updated_at
) on public.content_items to authenticated;

commit;
