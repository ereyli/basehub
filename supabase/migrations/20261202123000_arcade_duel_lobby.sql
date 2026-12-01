alter table public.arcade_rooms add column lobby_open boolean not null default false;

create index arcade_open_duels on public.arcade_rooms (paid_at desc)
  where game = 'duel' and lobby_open and paid_at is not null;

create function public.arcade_open_duels(p_wallet text)
returns table(id uuid, host text)
language sql stable security invoker set search_path = public as $$
  select room.id, left(room.host_wallet, 6) || '…' || right(room.host_wallet, 4)
  from public.arcade_rooms room
  where room.game = 'duel' and room.lobby_open and room.paid_at is not null
    and room.expires_at > now() and room.host_wallet <> p_wallet
    and not exists (select 1 from public.arcade_runs run where run.room_id = room.id and run.seat = 'guest')
  order by room.paid_at desc
  limit 12;
$$;

create function public.arcade_set_duel_lobby(p_access_key uuid, p_open boolean)
returns boolean language plpgsql security invoker set search_path = public as $$
declare
  target uuid;
begin
  select room.id into target
  from public.arcade_runs run
  join public.arcade_rooms room on room.id = run.room_id
  where run.access_key = p_access_key and run.seat = 'host' and room.game = 'duel'
    and room.paid_at is not null and room.expires_at > now()
  for update of room;
  if not found or exists (
    select 1 from public.arcade_runs run where run.room_id = target and run.seat = 'guest'
  ) then return false; end if;
  update public.arcade_rooms set lobby_open = p_open where id = target;
  return true;
end;
$$;

create function public.arcade_admit_open_duel(p_room uuid, p_wallet text, p_access_key uuid, p_source text)
returns text language plpgsql security invoker set search_path = public as $$
begin
  -- Match the lock order of the existing invite path.
  perform pg_advisory_xact_lock(hashtextextended(p_wallet, 403));
  perform 1 from public.arcade_rooms
    where id = p_room and game = 'duel' and lobby_open for update;
  if not found then return 'closed'; end if;
  return public.arcade_admit_guest(p_room, p_wallet, p_access_key, p_source);
end;
$$;

revoke execute on function public.arcade_open_duels(text),
  public.arcade_set_duel_lobby(uuid, boolean), public.arcade_admit_open_duel(uuid, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.arcade_open_duels(text),
  public.arcade_set_duel_lobby(uuid, boolean), public.arcade_admit_open_duel(uuid, text, uuid, text)
  to service_role;
