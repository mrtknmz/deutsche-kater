-- Shared navigation tables must not expose a staged edition or hide goals with unknown CEFR.
begin;

alter policy dm_member_read_curricula on public.curricula using (
  (select public.is_private_app_member()) and is_active
);
alter policy dm_member_read_curriculum_phases on public.curriculum_phases using (
  (select public.is_private_app_member()) and exists (
    select 1 from public.curricula c where c.id=curriculum_id and c.is_active
  )
);
alter policy dm_member_read_modules on public.modules using (
  (select public.is_private_app_member()) and exists (
    select 1 from public.curriculum_phases p join public.curricula c on c.id=p.curriculum_id
    where p.id=phase_id and c.is_active
  )
);
alter policy dm_member_read_learning_objectives on public.learning_objectives using (
  (select public.is_private_app_member()) and is_active and exists (
    select 1 from public.modules m join public.curriculum_phases p on p.id=m.phase_id
      join public.curricula c on c.id=p.curriculum_id
    where m.id=module_id and c.is_active
  ) and (material_edition_id is null or exists (
    select 1 from public.material_editions e where e.id=material_edition_id and e.is_active
  ))
);

create or replace view public.objective_catalog with (security_invoker=true) as
select lo.id,lo.topic_code,c.code as curriculum_code,
  cp.code as phase_code,cp.name as phase_name,cp.phase_order,
  m.code as module_code,m.name as module_name,m.module_order,
  lo.objective_order,lo.title,min_cefr.code as cefr_min,target_cefr.code as cefr_target,
  coalesce(string_agg(distinct s.code,',' order by s.code),'') as skills,
  coalesce(string_agg(distinct ct.code,',' order by ct.code),'') as content_types,
  coalesce(string_agg(distinct ad.code,',' order by ad.code),'') as domains
from public.learning_objectives lo
join public.modules m on m.id=lo.module_id
join public.curriculum_phases cp on cp.id=m.phase_id
join public.curricula c on c.id=cp.curriculum_id
left join public.material_editions edition on edition.id=lo.material_edition_id
left join public.cefr_levels min_cefr on min_cefr.id=lo.cefr_min_level_id
left join public.cefr_levels target_cefr on target_cefr.id=lo.cefr_target_level_id
left join public.objective_skills osk on osk.objective_id=lo.id
left join public.skills s on s.id=osk.skill_id
left join public.objective_content_types oct on oct.objective_id=lo.id
left join public.content_types ct on ct.id=oct.content_type_id
left join public.objective_domains od on od.objective_id=lo.id
left join public.application_domains ad on ad.id=od.domain_id
where c.is_active and lo.is_active and (lo.material_edition_id is null or edition.is_active)
group by lo.id,lo.topic_code,c.code,cp.code,cp.name,cp.phase_order,
  m.code,m.name,m.module_order,lo.objective_order,lo.title,min_cefr.code,target_cefr.code;

commit;
