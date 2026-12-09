-- Pause until a date (UC-022 A3, AC-022-4, AC-022-5, BR-LST-002): the host pauses a listing with
-- an optional return date and that day it goes back to the search by itself, with everything saved.

-- ---------------------------------------------------------------------------
-- The return date. Only a paused listing has one; any other status clears it.
-- ---------------------------------------------------------------------------
alter table public.listings add column paused_until date;
alter table public.listings add constraint listings_paused_until_only_paused
  check (paused_until is null or status = 'paused');

-- Runs before listings_publish_check (triggers fire by name). Resume, filled, removed or hidden by an
-- admin all drop the date, so the job never brings back a listing the host or an admin moved on.
create or replace function public.listings_paused_until_clear()
returns trigger
language plpgsql
as $$
begin
  if new.status <> 'paused' then
    new.paused_until := null;
  end if;
  return new;
end;
$$;

create trigger listings_paused_until_clear
  before insert or update on public.listings
  for each row execute function public.listings_paused_until_clear();

revoke execute on function public.listings_paused_until_clear() from public, anon, authenticated;

-- The browser has no grant on paused_until (P-08 lists the columns it may write); the date only
-- comes in through pause_listing, which checks it.

-- ---------------------------------------------------------------------------
-- pause_listing (P-08): the owner pauses a live listing, or changes the date of a paused one.
-- p_until is null (paused until the host resumes it) or a date from tomorrow to 84 nights ahead in
-- the listing's time zone (BR-AVL-005). Returns { ok, paused_until } or { ok: false, reason }.
-- ---------------------------------------------------------------------------
create or replace function public.pause_listing(p_listing_id uuid, p_until date default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  l public.listings;
  today date;
begin
  select * into l from public.listings where id = p_listing_id;
  if l.id is null or l.owner_id is distinct from auth.uid() then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if l.status not in ('active', 'paused') then
    return jsonb_build_object('ok', false, 'reason', 'status');
  end if;
  today := public.listing_today(p_listing_id);
  if p_until is not null and (p_until <= today or p_until > today + 84) then
    return jsonb_build_object('ok', false, 'reason', 'until');
  end if;
  update public.listings set status = 'paused', paused_until = p_until where id = p_listing_id;
  return jsonb_build_object('ok', true, 'paused_until', p_until);
end;
$$;

revoke all on function public.pause_listing(uuid, date) from public, anon;
grant execute on function public.pause_listing(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- resume_paused_listings: hourly, so each listing comes back soon after midnight where it is. A
-- listing whose owner is suspended stays paused. If one can't go live (BR-LST-001 changed under it),
-- it stays paused without a date, and the host sees it as paused in My places. Returns how many
-- came back.
-- ---------------------------------------------------------------------------
create or replace function public.resume_paused_listings()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  l record;
  n integer := 0;
begin
  for l in
    select x.id from public.listings x
      join public.profiles p on p.id = x.owner_id
      where x.status = 'paused' and x.paused_until is not null and p.status = 'active'
        and x.paused_until <= public.listing_today(x.id)
  loop
    begin
      update public.listings set status = 'active' where id = l.id;
      n := n + 1;
    exception when check_violation then
      update public.listings set paused_until = null where id = l.id;
    end;
  end loop;
  return n;
end;
$$;

revoke execute on function public.resume_paused_listings() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('resume-paused', '5 * * * *', $job$select public.resume_paused_listings()$job$);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- my_listings with paused_until (same function as 20261118090000_my_places.sql plus that field).
-- ---------------------------------------------------------------------------
create or replace function public.my_listings()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(row order by row ->> 'updated_at' desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', l.id,
      'title', l.title,
      'status', l.status,
      'paused_until', l.paused_until,
      'hidden_reason', case when l.status = 'hidden' then l.hidden_reason end,
      'suburb_name', s.name,
      'state', s.state,
      'weekly_price', l.weekly_price,
      'place_type', l.place_type,
      'availability_type', l.availability_type,
      'cover', (select f.storage_path from public.listing_photos f where f.listing_id = l.id order by f.position limit 1),
      'calendar_confirmed_on', (l.calendar_confirmed_at at time zone coalesce(s.timezone, 'Australia/Perth'))::date,
      'today', public.listing_today(l.id),
      'nights', case when l.availability_type is not null
                     then public.listing_nights_at(l.id, public.listing_today(l.id), 84, public.listing_today(l.id)) end,
      'conversations', (select count(*) from public.conversations c where c.listing_id = l.id),
      'updated_at', l.updated_at
    ) as row
    from public.listings l
    left join public.suburbs s on s.id = l.suburb_id
    where l.owner_id = auth.uid() and l.status <> 'removed'
  ) t
$$;
