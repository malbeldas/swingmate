-- The message pass (DEC-020, schema.md §7b): P-33 to P-36, billing_status, set_billing_mode,
-- grant_pass, refund_pass and start_conversation with billing on. AC-008-1, AC-008-3, AC-008-5,
-- AC-004-8, AC-042-1, BR-PAY-002, BR-PAY-003, BR-PAY-005.
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

insert into public.suburbs (id, name, state, lat, lng, timezone) values
  (974101, 'Busselton', 'WA', -33.6555, 115.3500, 'Australia/Perth');
-- 41a0 host · 41a1 seeker · 41a2 other seeker · 41a3 admin
insert into auth.users (id, email, email_confirmed_at, phone, phone_confirmed_at, created_at, raw_app_meta_data) values
  ('00000000-0000-0000-0000-0000000041a0', 'host41@example.com', now(), '61400000041', now(), now() - interval '60 days', '{"provider":"email"}'),
  ('00000000-0000-0000-0000-0000000041a1', 'seek41@example.com', now(), null, null, now() - interval '60 days', '{"provider":"email"}'),
  ('00000000-0000-0000-0000-0000000041a2', 'other41@example.com', now(), null, null, now() - interval '60 days', '{"provider":"email"}'),
  ('00000000-0000-0000-0000-0000000041a3', 'admin41@example.com', now(), null, null, now() - interval '60 days', '{"provider":"email","role":"admin"}');
insert into public.profiles (id, display_name, base_suburb_id, is_seeking, terms_version, terms_accepted_at)
  select id, 'P' || right(id::text, 1), 974101, true, 'test', now() from auth.users where id::text like '00000000-0000-0000-0000-0000000041a%';
insert into public.listings (id, owner_id, title, suburb_id, public_lat, public_lng, place_type, bathroom, weekly_price,
    bills_included, bond, furnished, availability_type, available_from, accuracy_declared_at)
  values
  ('00000000-0000-0000-0000-0000000041b1', '00000000-0000-0000-0000-0000000041a0', 'Busselton room one', 974101,
    -33.6555, 115.3500, 'private_room', 'own', 250, true, 500, true, 'from_date', current_date, now()),
  ('00000000-0000-0000-0000-0000000041b2', '00000000-0000-0000-0000-0000000041a0', 'Busselton room two', 974101,
    -33.6555, 115.3500, 'private_room', 'own', 260, true, 500, true, 'from_date', current_date, now()),
  ('00000000-0000-0000-0000-0000000041b3', '00000000-0000-0000-0000-0000000041a0', 'Busselton room three', 974101,
    -33.6555, 115.3500, 'private_room', 'own', 270, true, 500, true, 'from_date', current_date, now());
insert into public.listing_private (listing_id, address_line, lat, lng)
  select id, '1 Jetty Rd', -33.6556, 115.3501 from public.listings where owner_id = '00000000-0000-0000-0000-0000000041a0';
insert into public.listing_photos (listing_id, storage_path, position, width, height)
  select l.id, l.id || '/' || i || '.jpg', i, 1600, 1200
  from public.listings l, generate_series(0, 2) i where l.owner_id = '00000000-0000-0000-0000-0000000041a0';
update public.listings set status = 'active' where owner_id = '00000000-0000-0000-0000-0000000041a0';

-- ----- billing_status and set_billing_mode (BR-PAY-001, P-35, P-36, AC-042-1) ------------------
set local role anon;
select is(public.billing_status() ->> 'mode', 'off', 'billing starts off');
select is((public.billing_status() ->> 'price_cents')::int, 1500, 'the pass costs AUD 15 (BR-PAY-002)');
select is(public.billing_status() -> 'pass_ends_at', 'null'::jsonb, 'a visitor has no pass');
select throws_ok($$select * from public.billing_settings$$, '42501', null, 'P-35 a visitor cannot read billing_settings');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000041a1","role":"authenticated"}';
select throws_ok($$select public.set_billing_mode('on')$$, '42501', null, 'AC-042-1 a user cannot turn billing on');
select is((select count(*)::int from public.billing_settings), 0, 'P-35 a user does not see the settings row');
select throws_ok($$update public.billing_settings set mode = 'on'$$, '42501', null, 'P-36 nobody updates the row directly');
reset role;
select is((select mode from public.billing_settings), 'off', 'AC-042-1 the mode did not change');

-- With billing off a new conversation needs nothing (BR-PAY-001).
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000041a1","role":"authenticated"}';
select is(public.start_conversation('00000000-0000-0000-0000-0000000041b1', 'Hi', current_date + 3, current_date + 10) ->> 'ok', 'true',
  'with billing off the first message goes');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000041a3","role":"authenticated","app_metadata":{"role":"admin"}}';
select is(public.set_billing_mode('on') ->> 'mode', 'on', 'UC-042 an admin turns billing on');
select is((select updated_by from public.billing_settings), '00000000-0000-0000-0000-0000000041a3'::uuid, 'and the change says who');
select ok((public.billing_overview() ? 'active_passes'), 'the admin sees the billing overview');
reset role;

-- ----- BR-PAY-003, AC-008-1, AC-004-8 -----------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000041a1","role":"authenticated"}';
select is(public.start_conversation('00000000-0000-0000-0000-0000000041b2', 'Hello', current_date + 3, current_date + 10) ->> 'reason', 'pass',
  'AC-008-1 with billing on and no pass a new conversation is refused');
select is(public.start_conversation('00000000-0000-0000-0000-0000000041b1', 'Again', current_date + 3, current_date + 10) ->> 'appended', 'true',
  'AC-004-8 a message in an existing conversation still goes');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000041a0","role":"authenticated"}';
select lives_ok($$insert into public.messages (conversation_id, sender_id, kind, body)
  select id, '00000000-0000-0000-0000-0000000041a0', 'text', 'Yes, it is free'
  from public.conversations where listing_id = '00000000-0000-0000-0000-0000000041b1'$$,
  'AC-008-7 the host replies with billing on and no pass');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000041a1","role":"authenticated"}';
select throws_ok($$select public.grant_pass('00000000-0000-0000-0000-0000000041a1', 'cs_x', 'pi_x', 1500, 'aud', false)$$, '42501', null,
  'P-34 a user cannot grant themselves a pass');
select throws_ok($$insert into public.seeker_passes (user_id, starts_at, ends_at, amount_cents, currency, stripe_checkout_id)
  values ('00000000-0000-0000-0000-0000000041a1', now(), now() + interval '30 days', 0, 'aud', 'cs_free')$$, '42501', null,
  'P-34 nor insert one');
reset role;

-- ----- grant_pass (service role, AC-008-3, BR-PAY-002) ------------------------------------------
delete from public.analytics_events where name = 'pass_purchased';
set local role service_role;
select is(public.grant_pass('00000000-0000-0000-0000-0000000041a1', 'cs_test_41', 'pi_test_41', 1500, 'aud', false) ->> 'repeat', 'false',
  'the webhook grants a pass');
select is(public.grant_pass('00000000-0000-0000-0000-0000000041a1', 'cs_test_41', 'pi_test_41', 1500, 'aud', false) ->> 'repeat', 'true',
  'AC-008-3 the same checkout twice is one pass');
reset role;
select is((select count(*)::int from public.seeker_passes where user_id = '00000000-0000-0000-0000-0000000041a1'), 1, 'only one row');
select ok((select ends_at - starts_at = interval '30 days' from public.seeker_passes where stripe_checkout_id = 'cs_test_41'), 'BR-PAY-002 it lasts 30 days');
select is((select count(*)::int from public.analytics_events where name = 'pass_purchased' and props ->> 'pass_days' = '30'), 1, 'pass_purchased is recorded once');

set local role service_role;
select lives_ok($$select public.grant_pass('00000000-0000-0000-0000-0000000041a1', 'cs_test_41b', 'pi_test_41b', 1500, 'aud', false)$$, 'a second pass');
reset role;
select ok((select starts_at = (select ends_at from public.seeker_passes where stripe_checkout_id = 'cs_test_41')
  from public.seeker_passes where stripe_checkout_id = 'cs_test_41b'), 'BR-PAY-002 a pass bought with one running starts when it ends');

-- ----- P-33 and the pass at work ----------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000041a2","role":"authenticated"}';
select is((select count(*)::int from public.seeker_passes), 0, 'P-33 another person does not see the passes');
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000041a1","role":"authenticated"}';
select is((select count(*)::int from public.seeker_passes), 2, 'P-33 the owner sees their passes');
select is(public.start_conversation('00000000-0000-0000-0000-0000000041b2', 'Hello', current_date + 3, current_date + 10) ->> 'ok', 'true',
  'with a pass the new conversation goes');
reset role;

-- ----- AC-008-5 expiry and BR-PAY-005 refund ----------------------------------------------------
-- 41a2 had a pass that ended yesterday. The refund ends 41a1's running pass; the queued one keeps
-- its dates (BR-PAY-005), so until it starts 41a1 has no valid pass.
insert into public.seeker_passes (user_id, starts_at, ends_at, amount_cents, currency, stripe_checkout_id)
  values ('00000000-0000-0000-0000-0000000041a2', now() - interval '31 days', now() - interval '1 day', 1500, 'aud', 'cs_old_41');
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000041a2","role":"authenticated"}';
select is(public.start_conversation('00000000-0000-0000-0000-0000000041b1', 'Hi', current_date + 3, current_date + 10) ->> 'reason', 'pass',
  'AC-008-5 an expired pass asks for a new one');
reset role;

set local role service_role;
select lives_ok($$select public.refund_pass('pi_test_41')$$, 'the webhook refunds');
reset role;
select is((select status from public.seeker_passes where stripe_checkout_id = 'cs_test_41'), 'refunded', 'BR-PAY-005 the pass is marked refunded');
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000041a1","role":"authenticated"}';
select is(public.start_conversation('00000000-0000-0000-0000-0000000041b3', 'Hi', current_date + 3, current_date + 10) ->> 'reason', 'pass',
  'BR-PAY-005 after the refund a new conversation needs a pass again');
-- AC-008-5: once the pass is over, the conversation started with it goes on (QA pass, Dec 2026).
select is(public.start_conversation('00000000-0000-0000-0000-0000000041b2', 'Still free?', current_date + 3, current_date + 10) ->> 'appended', 'true',
  'AC-008-5 without a valid pass the conversation started with one goes on');
select lives_ok($$insert into public.messages (conversation_id, sender_id, kind, body)
  select id, '00000000-0000-0000-0000-0000000041a1', 'text', 'One more line'
  from public.conversations where listing_id = '00000000-0000-0000-0000-0000000041b2'$$,
  'AC-008-5 and a reply in it goes too');
reset role;

select * from finish();
rollback;
