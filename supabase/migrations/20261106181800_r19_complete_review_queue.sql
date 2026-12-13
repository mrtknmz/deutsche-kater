-- The R19 learner queue can exceed 100 measured objectives. Preserve scheduling rules.
begin;

create or replace function public.get_due_reviews(p_limit integer default 30)
returns table(topic_code text,title text,status text,mastery_score numeric,next_review_at timestamptz,days_overdue numeric)
language plpgsql stable security invoker set search_path=''
as $$
declare v_edition uuid:=r19_private.active_edition();
begin
  return query select g.topic_code,g.title,s.status,s.mastery_score,s.next_review_at,
    extract(epoch from(now()-s.next_review_at))/86400.0
  from public.user_objective_state s join public.learning_objectives g on g.id=s.objective_id
  where s.user_id=auth.uid() and g.material_edition_id=v_edition and g.is_active
    and g.activity_eligibility->>'closed_counts_toward_practice_state'='true'
    and s.status<>'suspended' and s.next_review_at<=now()
  order by s.next_review_at,s.mastery_score,g.objective_order limit least(500,greatest(1,coalesce(p_limit,30)));
end;
$$;

commit;
