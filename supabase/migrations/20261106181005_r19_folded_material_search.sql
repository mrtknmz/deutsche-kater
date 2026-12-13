-- Keep the same edition checks and member-visible result shape; index folded text separately.
begin;

create or replace function r19_private.search_fold(value text) returns text
language sql immutable strict parallel safe security invoker set search_path=''
as $$
  select pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(
    pg_catalog.lower(pg_catalog.regexp_replace(normalize(value, NFKD),
      U&'[\0300-\036F\1AB0-\1AFF\1DC0-\1DFF\20D0-\20FF\FE20-\FE2F]', '', 'g') collate pg_catalog."C"),
    'ı','i'), 'ß','ss'), 'ẞ','ss')
$$;
revoke all on function r19_private.search_fold(text) from public,anon,authenticated;
grant execute on function r19_private.search_fold(text) to authenticated,service_role;

create index if not exists r19_material_nodes_folded_fts on public.material_nodes
  using gin (pg_catalog.to_tsvector('pg_catalog.simple'::regconfig,r19_private.search_fold(markdown)));
create index if not exists r19_material_diagrams_folded_fts on public.material_diagrams
  using gin (pg_catalog.to_tsvector('pg_catalog.simple'::regconfig,r19_private.search_fold(search_text)));

create or replace function public.r19_search(p_query text,p_limit integer default 20)
returns table(topic_code text,topic_title text,source_node_id text,fragment text,excerpt text,score real)
language plpgsql stable security invoker set search_path=''
as $$
declare
  v_edition uuid:=r19_private.active_edition();
  v_query tsquery;
  v_exact tsquery;
begin
  if p_query is null or length(trim(p_query)) not between 2 and 200 then
    raise exception 'R19_INVALID_SEARCH' using errcode='22023';
  end if;
  v_query := websearch_to_tsquery('pg_catalog.simple'::regconfig,r19_private.search_fold(trim(p_query)));
  v_exact := websearch_to_tsquery('pg_catalog.simple'::regconfig,normalize(trim(p_query),NFC));
  if numnode(v_query)=0 then return; end if;
  return query
  select hits.code,hits.title,hits.node,hits.fragment,hits.excerpt,hits.score from (
    select t.topic_code as code,t.title,n.source_id as node,n.source_id as fragment,
      left(n.markdown,500) as excerpt,
      (case when to_tsvector('pg_catalog.simple'::regconfig,n.markdown)@@v_exact then 1::real else 0::real end
        + ts_rank(to_tsvector('pg_catalog.simple'::regconfig,r19_private.search_fold(n.markdown)),v_query)) as score
    from public.material_nodes n join public.material_topics t on t.id=n.topic_id
    where n.edition_id=v_edition
      and to_tsvector('pg_catalog.simple'::regconfig,r19_private.search_fold(n.markdown))@@v_query
    union all
    select t.topic_code,t.title,n.source_id,d.anchor,left(d.title||' — '||d.caption,500),
      (case when to_tsvector('pg_catalog.simple'::regconfig,d.search_text)@@v_exact then 1::real else 0::real end
        + ts_rank(to_tsvector('pg_catalog.simple'::regconfig,r19_private.search_fold(d.search_text)),v_query))
    from public.material_diagrams d join public.material_topics t on t.id=d.topic_id
      join public.material_nodes n on n.id=d.after_node_id
    where d.edition_id=v_edition
      and to_tsvector('pg_catalog.simple'::regconfig,r19_private.search_fold(d.search_text))@@v_query
  ) hits
  order by hits.score desc,hits.code,hits.node,hits.fragment
  limit least(20,greatest(1,coalesce(p_limit,20)));
end;
$$;
commit;
