-- get_learning_dashboard() called get_current_content_id() inside its join condition. That function is
-- volatile (it inserts the profile and progress rows), so Postgres ran it once for every row of
-- public.contents, each run reading pg_timezone_names (about 15 ms). The cost grew with every weekly
-- release until the RPC hit the 8 s statement timeout and learning sync failed
-- ("canceling statement due to statement timeout"). The current content is now looked up once.
begin;

create or replace function public.get_learning_dashboard()
returns table (
  current_content_id bigint,
  current_content_index integer,
  streak integer,
  longest_streak integer,
  total_completed integer,
  last_completed_date date
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_timezone text;
  v_learning_date date;
  v_content_id bigint;
begin
  if v_user_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  -- Also creates the profile and progress rows on first use.
  v_content_id := public.get_current_content_id();

  select p.timezone
    into v_timezone
    from public.profiles p
   where p.id = v_user_id;

  if not exists (
    select 1
      from pg_catalog.pg_timezone_names
     where name = v_timezone
  ) then
    v_timezone := 'Asia/Seoul';
  end if;

  v_learning_date := (pg_catalog.now() at time zone v_timezone)::date;

  return query
  select
    c.id,
    c.content_index,
    case
      when p.last_completed_date is null then 0
      when p.last_completed_date >= v_learning_date - 1 then p.streak
      else 0
    end,
    p.longest_streak,
    p.total_completed,
    p.last_completed_date
  from public.user_progress p
  left join public.contents c
    on c.id = v_content_id
  where p.user_id = v_user_id;
end;
$$;

commit;
