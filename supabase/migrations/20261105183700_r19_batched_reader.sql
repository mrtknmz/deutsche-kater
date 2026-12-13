-- Keep the R19 reader's JSON contract and row-level access. Build the
-- topic/goal map in one pass instead of probing every goal for every topic.
begin;

create or replace function public.r19_get_catalog()
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_edition uuid:=r19_private.active_edition();
begin
  return (
    with topic_goals as (
      select distinct n.topic_id, l.objective_id
      from public.material_nodes n
      join public.material_node_objectives l on l.node_id=n.id and l.edition_id=n.edition_id
      where n.edition_id=v_edition
    ), objectives as (
      select t.topic_id, jsonb_agg(jsonb_build_object(
        'id',g.id,'code',g.topic_code,'title',g.title
      ) order by g.objective_order) as items
      from topic_goals t join public.learning_objectives g on g.id=t.objective_id
      where g.material_edition_id=v_edition and g.is_active
      group by t.topic_id
    )
    select jsonb_build_object(
      'edition_id',v_edition,
      'chapters',coalesce((select jsonb_agg(jsonb_build_object(
        'id',c.source_id,'title',c.title,'de_title',c.de_title,'order',c.sort_order
      ) order by c.sort_order) from public.material_chapters c where c.edition_id=v_edition),'[]'::jsonb),
      'topics',coalesce((select jsonb_agg(jsonb_build_object(
        'id',t.source_id,'code',t.topic_code,'anchor',t.anchor,'chapter_id',c.source_id,
        'title',t.title,'de_title',t.de_title,'order',t.sort_order,'pdf_page_start',t.pdf_page_start,
        'read_at',r.read_at,'self_assessment',r.self_assessment,'objectives',coalesce(o.items,'[]'::jsonb)
      ) order by t.sort_order)
      from public.material_topics t join public.material_chapters c on c.id=t.chapter_id
      left join public.user_material_reading r on r.topic_id=t.id and r.edition_id=v_edition and r.user_id=(select auth.uid())
      left join objectives o on o.topic_id=t.id where t.edition_id=v_edition),'[]'::jsonb)
    )
  );
end;
$$;

-- The active R19 curriculum has open eligibility; one join yields each
-- learner's own status instead of making a member/edition check per goal.
create or replace function public.get_curriculum_overview()
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_edition uuid:=r19_private.active_edition();
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',c.id,'topic_code',c.topic_code,'title',c.title,'phase_code',c.phase_code,'phase_name',c.phase_name,
    'phase_order',c.phase_order,'module_code',c.module_code,'module_name',c.module_name,'module_order',c.module_order,
    'objective_order',c.objective_order,'cefr_target',c.cefr_target,'skills',c.skills,
    'unlock_state',case when s.status='mastered' then 'MASTERED' else 'OPEN' end,
    'mastery_score',coalesce(s.mastery_score,0),'first_seen_at',s.first_seen_at,'next_review_at',s.next_review_at
  ) order by c.phase_order,c.module_order,c.objective_order)
  from public.objective_catalog c
  join public.learning_objectives g on g.id=c.id and g.is_active and g.material_edition_id=v_edition
  left join public.user_objective_state s on s.objective_id=c.id and s.user_id=(select auth.uid())),'[]'::jsonb);
end;
$$;

-- Membership in the visible ID sets is the same predicate as the two
-- correlated EXISTS checks. PostgreSQL can build each set once per query.
alter policy dm_member_read_exercise_objectives on public.exercise_objectives using (
  (select public.is_private_app_member())
  and exercise_id in (select e.id from public.exercises e)
  and objective_id in (select g.id from public.learning_objectives g)
);

commit;
