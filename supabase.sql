-- 冷凍年菜喜好調查：資料表 + RPC
-- 在 Supabase Dashboard → SQL Editor 貼上整段執行一次即可。

create extension if not exists pgcrypto;

create table if not exists public.responses (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  session_id uuid not null unique,
  ratings_count integer not null default 0
);

create table if not exists public.ratings (
  id bigint generated always as identity primary key,
  response_id uuid not null references public.responses(id) on delete cascade,
  dish_id text not null,
  stars smallint not null check (stars between 1 and 5)
);

create index if not exists ratings_dish_id_idx on public.ratings (dish_id);

alter table public.responses enable row level security;
alter table public.ratings enable row level security;

-- 前端只能透過下面的 RPC 寫入，不能直接讀寫資料表。
revoke all on public.responses from anon, authenticated;
revoke all on public.ratings from anon, authenticated;

create or replace function public.submit_survey(payload jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session uuid;
  v_response uuid;
  v_count integer;
begin
  if payload is null or jsonb_typeof(payload) <> 'object' then
    raise exception 'invalid payload';
  end if;

  begin
    v_session := (payload->>'session_id')::uuid;
  exception when others then
    raise exception 'invalid session_id';
  end;

  if jsonb_typeof(payload->'ratings') <> 'object' then
    raise exception 'ratings required';
  end if;

  select count(*) into v_count from jsonb_each(payload->'ratings');
  if v_count < 1 or v_count > 80 then
    raise exception 'invalid ratings count';
  end if;

  insert into public.responses (session_id, ratings_count)
  values (v_session, v_count)
  on conflict (session_id) do nothing
  returning id into v_response;

  -- 同一個瀏覽器 session 重送時直接忽略，避免重複計算。
  if v_response is null then
    return;
  end if;

  insert into public.ratings (response_id, dish_id, stars)
  select v_response, kv.key, (kv.value #>> '{}')::smallint
  from jsonb_each(payload->'ratings') as kv
  where (kv.value #>> '{}') ~ '^[1-5]$';

  update public.responses
  set ratings_count = (select count(*) from public.ratings where response_id = v_response)
  where id = v_response;
end;
$$;

create or replace function public.dish_stats()
returns table (
  dish_id text,
  total bigint,
  avg_stars numeric,
  s1 bigint,
  s2 bigint,
  s3 bigint,
  s4 bigint,
  s5 bigint
)
language sql
security definer
set search_path = public
stable
as $$
  select
    r.dish_id,
    count(*)::bigint as total,
    round(avg(r.stars)::numeric, 2) as avg_stars,
    count(*) filter (where r.stars = 1)::bigint as s1,
    count(*) filter (where r.stars = 2)::bigint as s2,
    count(*) filter (where r.stars = 3)::bigint as s3,
    count(*) filter (where r.stars = 4)::bigint as s4,
    count(*) filter (where r.stars = 5)::bigint as s5
  from public.ratings r
  group by r.dish_id;
$$;

revoke all on function public.submit_survey(jsonb) from public;
grant execute on function public.submit_survey(jsonb) to anon;

revoke all on function public.dish_stats() from public;
grant execute on function public.dish_stats() to anon;
