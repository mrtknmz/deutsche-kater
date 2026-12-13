-- Pin only name resolution. Preserve function bodies, ownership, privileges,
-- volatility, trigger attachments and invoker execution.
alter function public.set_updated_at() set search_path = '';
alter function public.dm_clear_grading_lease() set search_path = '';
alter function public.dm_learner_visible_jsonb(jsonb) set search_path = '';
alter function public.dm_protected_jsonb(jsonb) set search_path = '';
