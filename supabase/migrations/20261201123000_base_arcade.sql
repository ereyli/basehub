create table public.arcade_rooms (
  id uuid primary key default gen_random_uuid(),
  checkout_id uuid not null unique,
  game text not null check (game in ('pinball', 'puzzle', 'duel')),
  host_wallet text not null check (host_wallet ~ '^0x[0-9a-f]{40}$'),
  invite_id uuid unique default gen_random_uuid(),
  seed bigint not null check (seed between 0 and 4294967295),
  payment_hash text unique,
  payment_locked_until timestamptz,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  expires_at timestamptz not null default (now() + interval '1 day')
);

create table public.arcade_runs (
  room_id uuid not null references public.arcade_rooms (id) on delete cascade,
  wallet text not null check (wallet ~ '^0x[0-9a-f]{40}$'),
  access_key uuid not null unique,
  seat text not null check (seat in ('host', 'guest')),
  source text not null check (source in ('web', 'base_app', 'farcaster')),
  admitted_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  score integer,
  xp integer not null default 0,
  primary key (room_id, seat),
  unique (room_id, wallet)
);

create index arcade_runs_leaderboard on public.arcade_runs (finished_at, score desc) where finished_at is not null;
create index arcade_runs_daily_entries on public.arcade_runs (wallet, admitted_at);
create index arcade_rooms_pending_payment on public.arcade_rooms (host_wallet, payment_locked_until) where payment_hash is null;
alter table public.arcade_rooms enable row level security;
alter table public.arcade_runs enable row level security;
revoke all on public.arcade_rooms, public.arcade_runs from anon, authenticated;
grant select, insert, update on public.arcade_rooms, public.arcade_runs to service_role;

create policy arcade_web_insert_server_only on public.transactions as restrictive for insert to anon, authenticated
  with check (left(game_type, 7) <> 'ARCADE_');
create policy arcade_miniapp_insert_server_only on public.miniapp_transactions as restrictive for insert to anon, authenticated
  with check (left(game_type, 7) <> 'ARCADE_');

create function public.arcade_entries_left(p_wallet text)
returns integer language sql stable security invoker set search_path = public as $$
  select greatest(0, 3 - (
    (select count(*) from public.arcade_runs where wallet = p_wallet
      and admitted_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC') +
    (select count(*) from public.arcade_rooms where host_wallet = p_wallet and payment_hash is null
      and payment_locked_until > now())
  ))::integer;
$$;

create function public.arcade_lock_checkout(p_checkout uuid, p_wallet text, p_until timestamptz)
returns text language plpgsql security invoker set search_path = public as $$
declare
  room public.arcade_rooms;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_wallet, 403));
  select * into strict room from public.arcade_rooms where checkout_id = p_checkout and host_wallet = p_wallet for update;
  if room.paid_at is not null then return 'paid'; end if;
  if room.payment_locked_until > now() then return 'pending'; end if;
  if public.arcade_entries_left(p_wallet) = 0 then return 'limit'; end if;
  update public.arcade_rooms set payment_locked_until = p_until where id = room.id;
  return 'locked';
end;
$$;

create function public.arcade_admit_guest(p_room uuid, p_wallet text, p_access_key uuid, p_source text)
returns text language plpgsql security invoker set search_path = public as $$
declare
  guest public.arcade_runs;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_wallet, 403));
  perform 1 from public.arcade_rooms where id = p_room and game = 'duel' and paid_at is not null
    and expires_at > now() and host_wallet <> p_wallet for update;
  if not found then return 'closed'; end if;
  select * into guest from public.arcade_runs where room_id = p_room and seat = 'guest';
  if found then
    if guest.wallet <> p_wallet then return 'occupied'; end if;
    update public.arcade_runs set access_key = p_access_key where room_id = p_room and seat = 'guest';
    return 'joined';
  end if;
  if public.arcade_entries_left(p_wallet) = 0 then return 'limit'; end if;
  insert into public.arcade_runs(room_id, wallet, access_key, seat, source) values(p_room, p_wallet, p_access_key, 'guest', p_source);
  return 'joined';
end;
$$;

revoke execute on function public.arcade_entries_left(text),
  public.arcade_lock_checkout(uuid, text, timestamptz), public.arcade_admit_guest(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.arcade_entries_left(text),
  public.arcade_lock_checkout(uuid, text, timestamptz), public.arcade_admit_guest(uuid, text, uuid, text) to service_role;

create function public.arcade_settle(p_checkout uuid, p_payer text, p_hash text, p_source text)
returns void language plpgsql security invoker set search_path = public as $$
declare
  room public.arcade_rooms;
begin
  select * into strict room from public.arcade_rooms where checkout_id = p_checkout for update;
  if room.host_wallet <> p_payer or p_hash !~ '^0x[0-9a-f]{64}$' then
    raise exception 'Invalid settlement';
  end if;
  if room.payment_hash is not null then
    if room.payment_hash = p_hash then return; end if;
    raise exception 'Checkout already settled';
  end if;
  update public.arcade_rooms set payment_hash = p_hash, paid_at = now(),
    expires_at = now() + interval '1 day' where id = room.id;
  insert into public.arcade_runs(room_id, wallet, access_key, seat, source)
  values (room.id, p_payer, p_checkout, 'host', p_source);
end;
$$;

-- Keep player totals and the XP ledger in the same transaction as the run.
create function public.arcade_credit_xp(p_run public.arcade_runs, p_game text, p_xp integer, p_bonus boolean)
returns void language plpgsql security invoker set search_path = public as $$
declare
  event_type text := case p_game when 'pinball' then 'ARCADE_PINBALL' when 'puzzle' then 'ARCADE_PUZZLE' else 'ARCADE_DUEL' end;
  transaction_count integer := case when p_bonus then 0 else 1 end;
begin
  if p_xp <= 0 then return; end if;
  if p_bonus then event_type := 'ARCADE_DUEL_BONUS'; end if;
  insert into public.players(wallet_address, total_xp, level, total_transactions, created_at, updated_at)
  values(p_run.wallet, p_xp, public.calc_level(p_xp), transaction_count, now(), now())
  on conflict(wallet_address) do update set
    total_xp = coalesce(players.total_xp, 0) + excluded.total_xp,
    level = public.calc_level(coalesce(players.total_xp, 0) + excluded.total_xp),
    total_transactions = coalesce(players.total_transactions, 0) + excluded.total_transactions,
    updated_at = now();

  if p_run.source in ('base_app', 'farcaster') then
    insert into public.miniapp_transactions(wallet_address, game_type, xp_earned, platform, chain_id)
    values(p_run.wallet, event_type, p_xp, p_run.source, 8453);
  else
    insert into public.transactions(wallet_address, game_type, xp_earned, chain_id)
    values(p_run.wallet, event_type, p_xp, 8453);
  end if;
end;
$$;

create function public.arcade_finish(p_access_key uuid, p_score integer, p_xp integer)
returns void language plpgsql security invoker set search_path = public as $$
declare
  game_run public.arcade_runs;
  room public.arcade_rooms;
  other public.arcade_runs;
  player public.arcade_runs;
  bonus integer;
begin
  select * into strict game_run from public.arcade_runs where access_key = p_access_key;
  select * into strict room from public.arcade_rooms where id = game_run.room_id for update;
  select * into strict game_run from public.arcade_runs where access_key = p_access_key for update;
  if game_run.finished_at is not null then return; end if;
  if game_run.started_at is null or room.paid_at is null or now() > room.expires_at or
    p_score < 0 or p_xp not in (0, 3500, 7000, 14000, 28000, 224000) or
    (room.game = 'duel' and p_xp not in (0, 3500, 224000)) then
    raise exception 'Invalid run';
  end if;

  if room.game = 'duel' then
    for player in select * from public.arcade_runs where room_id = room.id order by wallet loop
      perform pg_advisory_xact_lock(hashtextextended(player.wallet, 402));
    end loop;
  end if;

  update public.arcade_runs set finished_at = now(), score = p_score, xp = p_xp
    where access_key = p_access_key returning * into game_run;
  perform public.arcade_credit_xp(game_run, room.game, p_xp, false);

  if room.game <> 'duel' then return; end if;
  select * into other from public.arcade_runs where room_id = room.id and seat <> game_run.seat and finished_at is not null;
  if not found then return; end if;
  for player in select * from public.arcade_runs where room_id = room.id order by wallet loop
    bonus := case
      when player.xp in (0, 224000) then 0
      when game_run.score = other.score then 3500
      when player.score > least(game_run.score, other.score) then 10500
      else 0 end;
    if bonus > 0 then
      update public.arcade_runs set xp = xp + bonus where access_key = player.access_key;
      perform public.arcade_credit_xp(player, room.game, bonus, true);
    end if;
  end loop;
end;
$$;

revoke execute on function public.arcade_settle(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.arcade_credit_xp(public.arcade_runs, text, integer, boolean) from public, anon, authenticated;
revoke execute on function public.arcade_finish(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.arcade_settle(uuid, text, text, text),
  public.arcade_credit_xp(public.arcade_runs, text, integer, boolean),
  public.arcade_finish(uuid, integer, integer) to service_role;

create function public.arcade_leaderboard(p_game text)
returns table(wallet text, score integer)
language sql stable security invoker set search_path = public as $$
  select runs.wallet, max(runs.score) as score from public.arcade_runs runs
  join public.arcade_rooms rooms on rooms.id = runs.room_id
  where rooms.game = p_game and runs.finished_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
    and runs.xp > 0
  group by runs.wallet order by score desc, runs.wallet limit 10;
$$;
revoke execute on function public.arcade_leaderboard(text) from public, anon, authenticated;
grant execute on function public.arcade_leaderboard(text) to service_role;
