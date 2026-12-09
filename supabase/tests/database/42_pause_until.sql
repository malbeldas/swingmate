-- Pause until a date: pause_listing, the date cleared on any other status, resume_paused_listings.
-- UC-022 A3, AC-022-4, AC-022-5, BR-LST-002, P-08.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into public.suburbs (id, name, state, lat, lng, timezone) values
  (974201, 'Broome', 'WA', -17.9614, 122.2359, 'Australia/Perth');
-- 42a1 host · 42a2 another member · 42a3 a suspended host
insert into auth.users (id, email, email_confirmed_at, phone, phone_confirmed_at) values
  ('00000000-0000-0000-0000-0000000042a1', 'host42@example.com', now(), '61400000042', now()),
  ('00000000-0000-0000-0000-0000000042a2', 'other42@example.com', now(), null, null),
  ('00000000-0000-0000-0000-0000000042a3', 'susp42@example.com', now(), '61400000043', now());
insert into public.profiles (id, display_name, base_suburb_id, terms_version, terms_accepted_at) values
  ('00000000-0000-0000-0000-0000000042a1', 'Ivy', 974201, 'test', now()),
  ('00000000-0000-0000-0000-0000000042a2', 'Jon', 974201, 'test', now()),
  ('00000000-0000-0000-0000-0000000042a3', 'Kit', 974201, 'test', now());

-- 42b1 and 42b2 live listings of the host, 42b3 a live listing of the host who gets suspended.
insert into public.listings (id, owner_id, title, suburb_id, place_type, bathroom, weekly_price,
    bills_included, bond, furnished, availability_type, available_from)
  select id, owner, 'Room by the bay', 974201, 'private_room', 'own', 240, true, 480, true, 'from_date', current_date - 10
  from (values
    ('00000000-0000-0000-0000-0000000042b1'::uuid, '00000000-0000-0000-0000-0000000042a1'::uuid),
    ('00000000-0000-0000-0000-0000000042b2'::uuid, '00000000-0000-0000-0000-0000000042a1'::uuid),
    ('00000000-0000-0000-0000-0000000042b3'::uuid, '00000000-0000-0000-0000-0000000042a3'::uuid)) v(id, owner);
insert into public.listing_private (listing_id, address_line, lat, lng)
  select id, '9 Bay St', -17.9615, 122.2360 from public.listings where suburb_id = 974201;
insert into public.listing_photos (listing_id, storage_path, position, width, height)
  select l.id, l.id || '/' || i || '.jpg', i, 1600, 1200 from public.listings l, generate_series(0, 2) i where l.suburb_id = 974201;
update public.listings set status = 'active', accuracy_declared_at = now() where suburb_id = 974201;

create temp table t as select public.listing_today('00000000-0000-0000-0000-0000000042b1') as today;
grant select on t to authenticated;

-- ----- pause_listing ---------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000042a1","role":"authenticated"}';
select is(public.pause_listing('00000000-0000-0000-0000-0000000042b1', (select today from t)) ->> 'reason', 'until',
  'AC-022-4 the return date is from tomorrow on');
select is(public.pause_listing('00000000-0000-0000-0000-0000000042b1', (select today + 85 from t)) ->> 'reason', 'until',
  'AC-022-4 and at most 84 nights ahead');
select is((select status from public.listings where id = '00000000-0000-0000-0000-0000000042b1'), 'active',
  'a refused date leaves the listing live');
select is(public.pause_listing('00000000-0000-0000-0000-0000000042b1', (select today + 7 from t)) ->> 'ok', 'true',
  'AC-022-4 the host pauses until a date');
select is((select x ->> 'paused_until' from jsonb_array_elements(public.my_listings()) x where x ->> 'id' = '00000000-0000-0000-0000-0000000042b1'),
  (select (today + 7)::text from t), 'AC-022-4 My places shows the return date');
select is((select count(*)::int from public.search_listings(-17.9614, 122.2359, 15, null) where id = '00000000-0000-0000-0000-0000000042b1'), 0,
  'AC-022-2 while paused it is out of the search');
select is(public.pause_listing('00000000-0000-0000-0000-0000000042b1', (select today + 3 from t)) ->> 'ok', 'true',
  'the date of a paused listing can change');
select is(public.pause_listing('00000000-0000-0000-0000-0000000042b2', null) ->> 'ok', 'true',
  'UC-022 pausing without a date still works');
select throws_ok($$update public.listings set paused_until = current_date + 2 where id = '00000000-0000-0000-0000-0000000042b2'$$,
  '42501', null, 'P-08 the browser cannot write the date without pause_listing');
select throws_ok($$select public.resume_paused_listings()$$, '42501', null, 'only the scheduled task brings listings back');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000042a2","role":"authenticated"}';
select is(public.pause_listing('00000000-0000-0000-0000-0000000042b2', null) ->> 'reason', 'not_found',
  'P-08 nobody else pauses it');
reset role;

-- ----- resume_paused_listings ------------------------------------------------------------------------
select is(public.resume_paused_listings(), 0, 'AC-022-5 before the date nothing comes back');
-- The date arrives: written straight as the job would find it the morning it is due.
update public.listings set paused_until = (select today from t) where id = '00000000-0000-0000-0000-0000000042b1';
select is(public.resume_paused_listings(), 1, 'AC-022-5 on the date the listing comes back by itself');
select results_eq($$select status, paused_until from public.listings where id = '00000000-0000-0000-0000-0000000042b1'$$,
  $$values ('active'::text, null::date)$$, 'AC-022-5 live again, without the date');
select is((select count(*)::int from public.search_listings(-17.9614, 122.2359, 15, null) where id = '00000000-0000-0000-0000-0000000042b1'), 1,
  'AC-022-5 and back in the search with everything it had');
select is((select status from public.listings where id = '00000000-0000-0000-0000-0000000042b2'), 'paused',
  'a listing paused without a date stays paused');

-- A suspended host's listing does not come back.
update public.listings set status = 'paused', paused_until = (select today from t) where id = '00000000-0000-0000-0000-0000000042b3';
update public.profiles set status = 'suspended' where id = '00000000-0000-0000-0000-0000000042a3';
select is(public.resume_paused_listings(), 0, 'BR-ADM-001 a suspended host''s listing stays paused');

-- Any other status drops the date (Resume, filled, removed, hidden).
update public.listings set paused_until = (select today + 5 from t) where id = '00000000-0000-0000-0000-0000000042b2';
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000042a1","role":"authenticated"}';
update public.listings set status = 'filled' where id = '00000000-0000-0000-0000-0000000042b2';
reset role;
select is((select paused_until from public.listings where id = '00000000-0000-0000-0000-0000000042b2'), null,
  'UC-022 marking it filled drops the return date');
update public.listings set paused_until = (select today + 2 from t) where id = '00000000-0000-0000-0000-0000000042b1';
select is((select paused_until from public.listings where id = '00000000-0000-0000-0000-0000000042b1'), null,
  'BR-LST-002 only a paused listing keeps a return date');

select * from finish();
rollback;
