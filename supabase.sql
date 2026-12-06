-- 冷凍年菜喜好調查：資料表 + RPC（匿名填寫、有名額上限）
-- 在 Supabase Dashboard → SQL Editor 貼上整段執行，可重複執行。
-- 名額上限改 public.max_responses() 裡的數字即可（目前 20 份）。

create extension if not exists pgcrypto;

create table if not exists public.responses (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  session_id uuid not null,
  ratings_count integer not null default 0
);

create table if not exists public.ratings (
  id bigint generated always as identity primary key,
  response_id uuid not null references public.responses(id) on delete cascade,
  dish_id text not null,
  stars smallint not null check (stars between 1 and 5)
);

create index if not exists ratings_dish_id_idx on public.ratings (dish_id);

-- 從舊版（Google 登入）升級時，移除不需要的欄位，session_id 重新做唯一鍵。
alter table public.responses drop column if exists user_id;
alter table public.responses drop column if exists email;
-- 填寫者自己輸入的名稱（舊資料沒有名稱，顯示為匿名）。
alter table public.responses add column if not exists display_name text;
create unique index if not exists responses_session_id_key on public.responses (session_id);

alter table public.responses enable row level security;
alter table public.ratings enable row level security;

-- 前端一律走 RPC，不能直接讀寫資料表。
revoke all on public.responses from anon, authenticated;
revoke all on public.ratings from anon, authenticated;

-- 名額上限：改這裡的數字就能調整收幾份。
create or replace function public.max_responses()
returns integer
language sql
immutable
as $$ select 20::integer $$;

-- 目前收了幾份／上限多少，讓問卷頁與結果頁都能顯示。
create or replace function public.survey_status()
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select jsonb_build_object(
    'count', (select count(*) from public.responses),
    'max', public.max_responses()
  );
$$;

-- 送出問卷：額滿就拒絕；同一個瀏覽器重送只算一次。
-- 舊版回傳 void、新版回傳 jsonb，回傳型別不同不能 create or replace，所以先 drop。
drop function if exists public.submit_survey(jsonb);
-- 舊版（Google 登入）用的函式，現在不需要了。
drop function if exists public.has_submitted();

create function public.submit_survey(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session uuid;
  v_name text;
  v_response uuid;
  v_count integer;
  v_total integer;
  v_max integer := public.max_responses();
begin
  -- 同時多人送出時排隊，避免超過上限。
  perform pg_advisory_xact_lock(918273645);

  if payload is null or jsonb_typeof(payload) <> 'object' then
    raise exception 'invalid payload';
  end if;

  begin
    v_session := (payload->>'session_id')::uuid;
  exception when others then
    raise exception 'invalid session_id';
  end;

  v_name := nullif(btrim(regexp_replace(coalesce(payload->>'name', ''), '\s+', ' ', 'g')), '');
  if v_name is null then
    raise exception 'name required';
  end if;
  v_name := left(v_name, 40);

  if jsonb_typeof(payload->'ratings') <> 'object' then
    raise exception 'ratings required';
  end if;

  select count(*) into v_count from jsonb_each(payload->'ratings');
  if v_count < 1 or v_count > 80 then
    raise exception 'invalid ratings count';
  end if;

  select id into v_response from public.responses where session_id = v_session;
  if v_response is not null then
    return jsonb_build_object('status', 'duplicate', 'count', (select count(*) from public.responses), 'max', v_max);
  end if;

  select count(*) into v_total from public.responses;
  if v_total >= v_max then
    return jsonb_build_object('status', 'full', 'count', v_total, 'max', v_max);
  end if;

  insert into public.responses (session_id, display_name, ratings_count)
  values (v_session, v_name, v_count)
  on conflict (session_id) do nothing
  returning id into v_response;

  if v_response is null then
    return jsonb_build_object('status', 'duplicate', 'count', (select count(*) from public.responses), 'max', v_max);
  end if;

  insert into public.ratings (response_id, dish_id, stars)
  select v_response, kv.key, (kv.value #>> '{}')::smallint
  from jsonb_each(payload->'ratings') as kv
  where (kv.value #>> '{}') ~ '^[1-5]$';

  update public.responses
  set ratings_count = (select count(*) from public.ratings where response_id = v_response)
  where id = v_response;

  return jsonb_build_object('status', 'ok', 'count', v_total + 1, 'max', v_max);
end;
$$;

-- 統計結果：公開可讀。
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

-- 誰選了什麼：每份回覆的名稱 + 逐道星數，公開可讀。
create or replace function public.response_details()
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select coalesce(jsonb_agg(item order by created_at desc), '[]'::jsonb)
  from (
    select
      resp.created_at as created_at,
      jsonb_build_object(
        'name', coalesce(nullif(btrim(resp.display_name), ''), '匿名'),
        'created_at', resp.created_at,
        'ratings', coalesce(
          jsonb_object_agg(r.dish_id, r.stars) filter (where r.dish_id is not null),
          '{}'::jsonb
        )
      ) as item
    from public.responses resp
    left join public.ratings r on r.response_id = resp.id
    group by resp.id, resp.display_name, resp.created_at
  ) t;
$$;

revoke all on function public.submit_survey(jsonb) from public;
grant execute on function public.submit_survey(jsonb) to anon, authenticated;

revoke all on function public.survey_status() from public;
grant execute on function public.survey_status() to anon, authenticated;

revoke all on function public.dish_stats() from public;
grant execute on function public.dish_stats() to anon, authenticated;

revoke all on function public.response_details() from public;
grant execute on function public.response_details() to anon, authenticated;
