begin;

-- Slashes in textbook pairs such as Präsens/Perfekt are word boundaries, not
-- paths. Keep the indexed expressions identical to the query predicates.
create index r19_book_nodes_split_fts on public.material_nodes
  using gin (to_tsvector('pg_catalog.simple'::regconfig,r19_private.search_fold(replace(markdown,'/',' '))));
create index r19_book_diagrams_split_fts on public.material_diagrams
  using gin (to_tsvector('pg_catalog.simple'::regconfig,r19_private.search_fold(replace(search_text,'/',' '))));

create or replace function public.r19_search_book_page(
  p_edition_id uuid, p_query text, p_index_hits jsonb,
  p_limit integer, p_offset integer
)
returns table(topic_code text,topic_title text,source_node_id text,fragment text,excerpt text,score real)
language plpgsql stable security invoker set search_path=''
as $$
declare
  v_edition uuid := r19_private.active_edition(p_edition_id);
  v_folded text;
  v_query tsquery;
  v_exact tsquery;
begin
  if p_query is null or length(trim(p_query)) not between 2 and 100
    or p_index_hits is null or jsonb_typeof(p_index_hits) is distinct from 'array'
    or p_limit is null or p_limit not between 1 and 13
    or p_offset is null or p_offset not between 0 and 24000 then
    raise exception 'R19_INVALID_SEARCH' using errcode='22023';
  end if;
  if jsonb_array_length(p_index_hits)>183 or octet_length(p_index_hits::text)>65536 then
    raise exception 'R19_INVALID_SEARCH' using errcode='22023';
  end if;
  v_folded:=trim(r19_private.search_fold(replace(trim(p_query),'/',' ')));
  if v_folded='' then return; end if;
  v_query:=websearch_to_tsquery('pg_catalog.simple'::regconfig,v_folded);
  v_exact:=websearch_to_tsquery('pg_catalog.simple'::regconfig,normalize(replace(trim(p_query),'/',' '),NFC));
  return query
  with candidates as (
    select t.topic_code as code,t.title,n.source_id as node,n.source_id as anchor,
      left(n.markdown,500) as snippet,
      ((to_tsvector('pg_catalog.simple'::regconfig,replace(n.markdown,'/',' '))@@v_exact)::integer::real
        + ts_rank(to_tsvector('pg_catalog.simple'::regconfig,r19_private.search_fold(replace(n.markdown,'/',' '))),v_query)) as weight
    from public.material_nodes n join public.material_topics t on t.id=n.topic_id
    where n.edition_id=v_edition and t.edition_id=v_edition
      and to_tsvector('pg_catalog.simple'::regconfig,r19_private.search_fold(replace(n.markdown,'/',' ')))@@v_query
    union all
    select t.topic_code,t.title,n.source_id,d.anchor,left(d.title||' — '||d.caption,500),
      ((to_tsvector('pg_catalog.simple'::regconfig,replace(d.search_text,'/',' '))@@v_exact)::integer::real
        + ts_rank(to_tsvector('pg_catalog.simple'::regconfig,r19_private.search_fold(replace(d.search_text,'/',' '))),v_query))
    from public.material_diagrams d join public.material_topics t on t.id=d.topic_id
      join public.material_nodes n on n.id=d.after_node_id
    where d.edition_id=v_edition and t.edition_id=v_edition
      and to_tsvector('pg_catalog.simple'::regconfig,r19_private.search_fold(replace(d.search_text,'/',' ')))@@v_query
    union all
    select t.topic_code,t.title,t.source_id||'-n001',t.anchor,t.de_title,
      case when strpos(lower(normalize(replace(t.title||' '||t.de_title,'/',' '),NFC)),lower(normalize(replace(trim(p_query),'/',' '),NFC)))>0
        then 3::real else 1::real end
    from public.material_topics t
    where t.edition_id=v_edition and strpos(r19_private.search_fold(replace(t.title||' '||t.de_title,'/',' ')),v_folded)>0
    union all
    select t.topic_code,t.title,t.source_id||'-n001',t.anchor,i.excerpt,i.score
    from jsonb_to_recordset(p_index_hits) as i(source_id text,excerpt text,score real)
      join public.material_topics t on t.source_id=i.source_id and t.edition_id=v_edition
    where i.score in (2,5,6) and char_length(i.excerpt) between 1 and 200
  ), distinct_fragments as (
    select distinct on (c.code,c.anchor) c.*
    from candidates c order by c.code,c.anchor,c.weight desc,c.snippet
  ), lessons as (
    select f.code,max(f.weight) as rank
    from distinct_fragments f group by f.code
    order by rank desc,f.code offset p_offset limit p_limit
  ), displayed as (
    select f.*,l.rank,row_number() over(partition by f.code order by f.weight desc,f.node,f.anchor) as ord
    from distinct_fragments f join lessons l on l.code=f.code
  )
  select d.code,d.title,d.node,d.anchor,d.snippet,d.weight
  from displayed d where d.ord<=4 order by d.rank desc,d.code,d.ord;
end;
$$;

revoke all on function public.r19_search_book_page(uuid,text,jsonb,integer,integer) from public,anon,authenticated;
grant execute on function public.r19_search_book_page(uuid,text,jsonb,integer,integer) to authenticated,service_role;
commit;
