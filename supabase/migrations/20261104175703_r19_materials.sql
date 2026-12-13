-- R19 source material. No legacy rows are deleted or activated here.
begin;

create schema if not exists r19_private;
revoke all on schema r19_private from public, anon, authenticated;
grant usage on schema r19_private to authenticated, service_role;

create table public.material_editions (
  id uuid primary key,
  code text not null unique,
  curriculum_id uuid not null unique references public.curricula(id) on delete cascade,
  pdf_sha256 text not null check (pdf_sha256 ~ '^[a-f0-9]{64}$'),
  corpus_sha256 text not null check (corpus_sha256 ~ '^[a-f0-9]{64}$'),
  objectives_sha256 text not null check (objectives_sha256 ~ '^[a-f0-9]{64}$'),
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  activated_at timestamptz
);
create unique index material_one_active_edition on public.material_editions(is_active) where is_active;

create table public.material_chapters (
  id uuid primary key references public.curriculum_phases(id) on delete cascade,
  edition_id uuid not null references public.material_editions(id) on delete cascade,
  source_id text not null,
  title text not null,
  de_title text not null,
  sort_order smallint not null check (sort_order > 0),
  pdf_page_start integer not null check (pdf_page_start > 0),
  pdf_page_end integer not null check (pdf_page_end >= pdf_page_start),
  unique (id, edition_id),
  unique (edition_id, source_id),
  unique (edition_id, sort_order)
);

create table public.material_topics (
  id uuid primary key references public.modules(id) on delete cascade,
  edition_id uuid not null references public.material_editions(id) on delete cascade,
  chapter_id uuid not null,
  source_id text not null,
  topic_code text not null,
  anchor text not null,
  title text not null,
  de_title text not null,
  sort_order smallint not null check (sort_order > 0),
  pdf_page_start integer not null check (pdf_page_start > 0),
  body_markdown text not null,
  body_sha256 text not null check (body_sha256 ~ '^[a-f0-9]{64}$'),
  "trailing" text not null default '',
  unique (id, edition_id),
  unique (edition_id, source_id),
  unique (edition_id, topic_code),
  unique (edition_id, anchor),
  unique (edition_id, sort_order),
  foreign key (chapter_id, edition_id) references public.material_chapters(id, edition_id) on delete cascade,
  check (body_sha256 = encode(sha256(convert_to(body_markdown, 'UTF8')), 'hex'))
);
create index material_topics_chapter_order on public.material_topics(chapter_id, sort_order);

create table public.material_nodes (
  id uuid primary key,
  edition_id uuid not null references public.material_editions(id) on delete cascade,
  topic_id uuid not null,
  source_id text not null,
  sort_order integer not null check (sort_order > 0),
  kind text not null check (kind in ('paragraph','heading','list','table','blockquote','thematicBreak')),
  source_start integer not null check (source_start >= 0),
  source_end integer not null check (source_end >= source_start),
  "leading" text not null,
  markdown text not null,
  tree jsonb not null check (jsonb_typeof(tree) = 'object'),
  source_sha256 text not null check (source_sha256 ~ '^[a-f0-9]{64}$'),
  unique (id, edition_id),
  unique (edition_id, source_id),
  unique (topic_id, sort_order),
  unique (id, topic_id, edition_id),
  foreign key (topic_id, edition_id) references public.material_topics(id, edition_id) on delete cascade,
  check (tree->>'type' = kind),
  check (source_sha256 = encode(sha256(convert_to(markdown, 'UTF8')), 'hex'))
);
create index material_nodes_topic on public.material_nodes(topic_id);
create index material_nodes_search on public.material_nodes using gin(to_tsvector('simple', markdown));

create table public.material_diagrams (
  id uuid primary key,
  edition_id uuid not null references public.material_editions(id) on delete cascade,
  topic_id uuid not null,
  after_node_id uuid not null,
  anchor text not null,
  title text not null,
  caption text not null,
  diagram jsonb not null check (jsonb_typeof(diagram) = 'object'),
  search_text text not null,
  pdf_page integer not null check (pdf_page > 0),
  unique (edition_id, anchor),
  foreign key (topic_id, edition_id) references public.material_topics(id, edition_id) on delete cascade,
  foreign key (after_node_id, topic_id, edition_id) references public.material_nodes(id, topic_id, edition_id) on delete cascade
);
create index material_diagrams_topic on public.material_diagrams(topic_id);
create index material_diagrams_after_node on public.material_diagrams(after_node_id);
create index material_diagrams_search on public.material_diagrams using gin(to_tsvector('simple', search_text));

alter table public.learning_objectives
  alter column cefr_min_level_id drop not null,
  alter column cefr_target_level_id drop not null,
  add column material_edition_id uuid references public.material_editions(id) on delete cascade,
  add column objective_key text,
  add column scope_tr text,
  add column success_criterion_tr text,
  add column activity_eligibility jsonb,
  add constraint material_objective_identity unique (id, material_edition_id),
  add constraint material_objective_key unique (material_edition_id, objective_key),
  add constraint material_objective_topic_fk foreign key (module_id, material_edition_id)
    references public.material_topics(id, edition_id) on delete cascade,
  add constraint material_objective_metadata check (
    material_edition_id is null or (
      objective_key is not null and scope_tr is not null and success_criterion_tr is not null
      and activity_eligibility is not null
      and jsonb_typeof(activity_eligibility->'allowed_tasks') = 'array'
      and activity_eligibility->>'open_feedback_only' = 'true'
    )
  );
create index material_objectives_edition on public.learning_objectives(material_edition_id);

create table public.material_node_objectives (
  edition_id uuid not null references public.material_editions(id) on delete cascade,
  node_id uuid not null,
  objective_id uuid not null,
  primary key (node_id, objective_id),
  foreign key (node_id, edition_id) references public.material_nodes(id, edition_id) on delete cascade,
  foreign key (objective_id, edition_id) references public.learning_objectives(id, material_edition_id) on delete cascade
);
create index material_node_objectives_goal on public.material_node_objectives(objective_id);
create index material_node_objectives_edition on public.material_node_objectives(edition_id);

create table public.user_material_reading (
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  edition_id uuid not null references public.material_editions(id) on delete cascade,
  topic_id uuid not null,
  first_opened_at timestamptz,
  last_opened_at timestamptz,
  read_at timestamptz,
  self_assessment text check (self_assessment in ('new','working','comfortable')),
  updated_at timestamptz not null default now(),
  primary key (user_id, edition_id, topic_id),
  foreign key (topic_id, edition_id) references public.material_topics(id, edition_id) on delete cascade
);
create index user_material_reading_topic on public.user_material_reading(topic_id);
create index user_material_reading_edition on public.user_material_reading(edition_id);

alter table public.exercises
  add column material_edition_id uuid references public.material_editions(id) on delete cascade,
  add column material_source_refs jsonb,
  add column material_content_sha256 text check (material_content_sha256 ~ '^[a-f0-9]{64}$');
create index material_exercises_edition on public.exercises(material_edition_id);

-- Explicit grants and RLS are installed together, before the transaction commits.
alter table public.material_editions enable row level security;
alter table public.material_chapters enable row level security;
alter table public.material_topics enable row level security;
alter table public.material_nodes enable row level security;
alter table public.material_diagrams enable row level security;
alter table public.material_node_objectives enable row level security;
alter table public.user_material_reading enable row level security;

revoke all on public.material_editions, public.material_chapters, public.material_topics,
  public.material_nodes, public.material_diagrams, public.material_node_objectives,
  public.user_material_reading from public, anon, authenticated;
grant select on public.material_editions, public.material_chapters, public.material_topics,
  public.material_nodes, public.material_diagrams, public.material_node_objectives,
  public.user_material_reading to authenticated;
grant select, insert, update, delete on public.material_editions, public.material_chapters,
  public.material_topics, public.material_nodes, public.material_diagrams,
  public.material_node_objectives, public.user_material_reading to service_role;

create policy material_member_edition on public.material_editions for select to authenticated
  using (is_active and (select public.is_private_app_member()));
create policy material_member_chapter on public.material_chapters for select to authenticated
  using ((select public.is_private_app_member()) and exists (
    select 1 from public.material_editions e where e.id=edition_id and e.is_active));
create policy material_member_topic on public.material_topics for select to authenticated
  using ((select public.is_private_app_member()) and exists (
    select 1 from public.material_editions e where e.id=edition_id and e.is_active));
create policy material_member_node on public.material_nodes for select to authenticated
  using ((select public.is_private_app_member()) and exists (
    select 1 from public.material_editions e where e.id=edition_id and e.is_active));
create policy material_member_diagram on public.material_diagrams for select to authenticated
  using ((select public.is_private_app_member()) and exists (
    select 1 from public.material_editions e where e.id=edition_id and e.is_active));
create policy material_member_objective_link on public.material_node_objectives for select to authenticated
  using ((select public.is_private_app_member()) and exists (
    select 1 from public.material_editions e where e.id=edition_id and e.is_active));
create policy material_reading_owner on public.user_material_reading for select to authenticated
  using (user_id=(select auth.uid()) and (select public.is_private_app_member()) and exists (
    select 1 from public.material_editions e where e.id=edition_id and e.is_active));

create function r19_private.active_edition(p_expected uuid default null)
returns uuid language plpgsql stable security invoker set search_path=''
as $$
declare v_edition uuid;
begin
  perform public.dm_assert_member();
  select e.id into v_edition from public.material_editions e where e.is_active;
  if v_edition is null or (p_expected is not null and p_expected<>v_edition) then
    raise exception 'R19_EDITION_NOT_ACTIVE' using errcode='55000';
  end if;
  return v_edition;
end;
$$;
revoke all on function r19_private.active_edition(uuid) from public, anon, authenticated;
grant execute on function r19_private.active_edition(uuid) to authenticated, service_role;

create function public.r19_get_catalog()
returns jsonb language plpgsql stable security invoker set search_path=''
as $$
declare v_edition uuid:=r19_private.active_edition();
begin
  return jsonb_build_object(
    'edition_id',v_edition,
    'chapters',coalesce((select jsonb_agg(jsonb_build_object(
      'id',c.source_id,'title',c.title,'de_title',c.de_title,'order',c.sort_order
    ) order by c.sort_order) from public.material_chapters c where c.edition_id=v_edition),'[]'::jsonb),
    'topics',coalesce((select jsonb_agg(jsonb_build_object(
      'id',t.source_id,'code',t.topic_code,'chapter_id',c.source_id,
      'title',t.title,'de_title',t.de_title,'order',t.sort_order,
      'pdf_page_start',t.pdf_page_start,'read_at',r.read_at,'self_assessment',r.self_assessment,
      'objectives',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'code',g.topic_code,'title',g.title) order by g.objective_order)
        from public.learning_objectives g where g.is_active and g.material_edition_id=v_edition and exists (
          select 1 from public.material_node_objectives l join public.material_nodes n on n.id=l.node_id
          where l.objective_id=g.id and n.topic_id=t.id)),'[]'::jsonb)
    ) order by t.sort_order) from public.material_topics t
      join public.material_chapters c on c.id=t.chapter_id
      left join public.user_material_reading r on r.topic_id=t.id and r.edition_id=v_edition and r.user_id=auth.uid()
      where t.edition_id=v_edition),'[]'::jsonb)
  );
end;
$$;

create function public.r19_get_topic(p_topic_code text)
returns jsonb language plpgsql stable security invoker set search_path=''
as $$
declare v_edition uuid:=r19_private.active_edition(); v_topic public.material_topics%rowtype;
begin
  select * into v_topic from public.material_topics t where t.edition_id=v_edition and t.topic_code=p_topic_code;
  if not found then raise exception 'R19_TOPIC_NOT_FOUND' using errcode='22023'; end if;
  return jsonb_build_object(
    'edition_id',v_edition,'id',v_topic.source_id,'code',v_topic.topic_code,
    'title',v_topic.title,'de_title',v_topic.de_title,'anchor',v_topic.anchor,
    'chapter_id',(select c.source_id from public.material_chapters c where c.id=v_topic.chapter_id),
    'body_markdown',v_topic.body_markdown,'body_sha256',v_topic.body_sha256,'trailing',v_topic."trailing",
    'nodes',coalesce((select jsonb_agg(jsonb_build_object('id',n.source_id,'order',n.sort_order,
      'kind',n.kind,'leading',n."leading",'markdown',n.markdown,'tree',n.tree,'source_sha256',n.source_sha256)
      order by n.sort_order) from public.material_nodes n where n.topic_id=v_topic.id),'[]'::jsonb),
    'diagrams',coalesce((select jsonb_agg(d.diagram order by d.pdf_page,d.anchor)
      from public.material_diagrams d where d.topic_id=v_topic.id),'[]'::jsonb),
    'objectives',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'code',g.topic_code,'title',g.title,
      'outcome',g.description,'assessment',g.activity_eligibility) order by g.objective_order)
      from public.learning_objectives g where g.is_active and g.material_edition_id=v_edition and exists (
        select 1 from public.material_node_objectives l join public.material_nodes n on n.id=l.node_id
        where l.objective_id=g.id and n.topic_id=v_topic.id)),'[]'::jsonb)
  );
end;
$$;

create function public.r19_search(p_query text,p_limit integer default 20)
returns table(topic_code text,topic_title text,source_node_id text,fragment text,excerpt text,score real)
language plpgsql stable security invoker set search_path=''
as $$
declare v_edition uuid:=r19_private.active_edition(); v_query tsquery;
begin
  if p_query is null or length(trim(p_query)) not between 2 and 200 then
    raise exception 'R19_INVALID_SEARCH' using errcode='22023';
  end if;
  v_query:=websearch_to_tsquery('simple',trim(p_query));
  return query
  select hits.code,hits.title,hits.node,hits.fragment,hits.excerpt,hits.score from (
    select t.topic_code as code,t.title,n.source_id as node,n.source_id as fragment,
      left(n.markdown,500) as excerpt,ts_rank(to_tsvector('simple',n.markdown),v_query) as score
    from public.material_nodes n join public.material_topics t on t.id=n.topic_id
    where n.edition_id=v_edition and to_tsvector('simple',n.markdown)@@v_query
    union all
    select t.topic_code,t.title,n.source_id,d.anchor,left(d.title||' — '||d.caption,500),
      ts_rank(to_tsvector('simple',d.search_text),v_query)
    from public.material_diagrams d join public.material_topics t on t.id=d.topic_id
      join public.material_nodes n on n.id=d.after_node_id
    where d.edition_id=v_edition and to_tsvector('simple',d.search_text)@@v_query
  ) hits order by hits.score desc,hits.code,hits.node limit least(20,greatest(1,coalesce(p_limit,20)));
end;
$$;

create function r19_private.record_reading(p_edition_id uuid,p_topic_code text,p_event text,p_self_assessment text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_edition uuid:=r19_private.active_edition(p_edition_id); v_topic uuid; v_state public.user_material_reading%rowtype;
begin
  if p_event is null or p_event not in ('opened','read','self_assessed') or
     (p_event='self_assessed' and (p_self_assessment is null or p_self_assessment not in ('new','working','comfortable'))) or
     (p_event<>'self_assessed' and p_self_assessment is not null) then
    raise exception 'R19_INVALID_READING_EVENT' using errcode='22023';
  end if;
  select t.id into v_topic from public.material_topics t where t.edition_id=v_edition and t.topic_code=p_topic_code;
  if not found then raise exception 'R19_TOPIC_NOT_FOUND' using errcode='22023'; end if;
  insert into public.user_material_reading(user_id,edition_id,topic_id,first_opened_at,last_opened_at,read_at,self_assessment)
  values(auth.uid(),v_edition,v_topic,
    case when p_event in ('opened','read') then now() end,
    case when p_event in ('opened','read') then now() end,
    case when p_event='read' then now() end,
    case when p_event='self_assessed' then p_self_assessment end)
  on conflict(user_id,edition_id,topic_id) do update set
    first_opened_at=coalesce(user_material_reading.first_opened_at,excluded.first_opened_at),
    last_opened_at=coalesce(excluded.last_opened_at,user_material_reading.last_opened_at),
    read_at=coalesce(excluded.read_at,user_material_reading.read_at),
    self_assessment=coalesce(excluded.self_assessment,user_material_reading.self_assessment),
    updated_at=now()
  returning * into v_state;
  return jsonb_build_object('topic_code',p_topic_code,'read_at',v_state.read_at,'self_assessment',v_state.self_assessment);
end;
$$;
revoke all on function r19_private.record_reading(uuid,text,text,text) from public,anon,authenticated;
grant execute on function r19_private.record_reading(uuid,text,text,text) to authenticated,service_role;

create function public.r19_record_reading(p_edition_id uuid,p_topic_code text,p_event text,p_self_assessment text default null)
returns jsonb language sql security invoker set search_path=''
as $$ select r19_private.record_reading(p_edition_id,p_topic_code,p_event,p_self_assessment); $$;

create function public.r19_get_progress()
returns jsonb language plpgsql stable security invoker set search_path=''
as $$
declare v_edition uuid:=r19_private.active_edition();
begin
  return jsonb_build_object(
    'edition_id',v_edition,
    'topics_total',(select count(*) from public.material_topics t where t.edition_id=v_edition),
    'topics_read',(select count(*) from public.user_material_reading r where r.user_id=auth.uid() and r.edition_id=v_edition and r.read_at is not null),
    'self_assessed_topics',(select count(*) from public.user_material_reading r where r.user_id=auth.uid() and r.edition_id=v_edition and r.self_assessment is not null),
    'objectives_total',(select count(*) from public.learning_objectives g where g.material_edition_id=v_edition and g.is_active),
    'practice_objectives_measured',(select count(*) from public.user_objective_state s join public.learning_objectives g on g.id=s.objective_id
      where s.user_id=auth.uid() and g.material_edition_id=v_edition and g.is_active and s.attempts_count>0
        and g.activity_eligibility->>'closed_counts_toward_practice_state'='true'),
    'due_reviews',(select count(*) from public.user_objective_state s join public.learning_objectives g on g.id=s.objective_id
      where s.user_id=auth.uid() and g.material_edition_id=v_edition and g.is_active and s.next_review_at<=now()),
    'practice_objectives_available',(select count(distinct eo.objective_id) from public.exercise_objectives eo
      join public.exercises e on e.id=eo.exercise_id and e.material_edition_id=v_edition and e.is_published
      join public.learning_objectives g on g.id=eo.objective_id and g.material_edition_id=v_edition and g.is_active)
  );
end;
$$;

revoke all on function public.r19_get_catalog(),public.r19_get_topic(text),public.r19_search(text,integer),
  public.r19_record_reading(uuid,text,text,text),public.r19_get_progress() from public,anon,authenticated;
grant execute on function public.r19_get_catalog(),public.r19_get_topic(text),public.r19_search(text,integer),
  public.r19_record_reading(uuid,text,text,text),public.r19_get_progress() to authenticated,service_role;

commit;
