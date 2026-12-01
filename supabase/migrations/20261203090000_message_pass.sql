-- The message pass for the UAT (DEC-020, business-rules.md §13b, schema.md §7b, UC-008, UC-042,
-- roles-permissions.md P-33 to P-36). Billing starts off; with it on, a new conversation needs a
-- valid pass (BR-PAY-003). Passes are written only by the Stripe webhook through grant_pass and
-- refund_pass (service_role), never from the web.

create table public.billing_settings (
  id smallint primary key default 1 check (id = 1),
  mode text not null default 'off' check (mode in ('off', 'on')),
  price_cents int not null default 1500 check (price_cents > 0),
  currency text not null default 'aud',
  pass_days int not null default 30 check (pass_days between 1 and 366),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.billing_settings (id) values (1);

alter table public.billing_settings enable row level security;
-- P-35: admins read the row; everyone else reads it through billing_status. P-36: nobody writes it
-- directly; set_billing_mode changes it.
create policy "P-35 billing_settings admins read" on public.billing_settings
  for select to authenticated
  using (public.is_admin());
revoke all on public.billing_settings from anon, authenticated;
grant select on public.billing_settings to authenticated;

create table public.seeker_passes (
  id uuid primary key default gen_random_uuid(),
  -- BR-ACC-007: after the account is deleted the pass stays as a payment record, without its owner.
  user_id uuid references public.profiles (id) on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  amount_cents int not null,
  currency text not null,
  status text not null default 'paid' check (status in ('paid', 'refunded')),
  stripe_checkout_id text not null unique,
  stripe_payment_intent text unique,
  livemode boolean not null default false,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index seeker_passes_user_idx on public.seeker_passes (user_id, ends_at desc);

alter table public.seeker_passes enable row level security;

-- P-33: the owner and admins read; P-34: nobody writes from the web.
create policy "P-33 seeker_passes owner or admin reads" on public.seeker_passes
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

revoke all on public.seeker_passes from anon, authenticated;
grant select on public.seeker_passes to authenticated;

-- The end of the caller's valid pass, or null (BR-PAY-002).
create or replace function public.active_pass_end(p_user_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select max(ends_at) from public.seeker_passes
   where user_id = p_user_id and status = 'paid' and starts_at <= now() and ends_at > now();
$$;
revoke all on function public.active_pass_end(uuid) from public, anon, authenticated;

-- billing_status (P-35): what the page needs to know; the pass only of whoever calls.
create or replace function public.billing_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'mode', b.mode, 'price_cents', b.price_cents, 'currency', b.currency, 'pass_days', b.pass_days,
    'pass_ends_at', case when auth.uid() is null then null else public.active_pass_end(auth.uid()) end)
  from public.billing_settings b where b.id = 1;
$$;
revoke all on function public.billing_status() from public;
grant execute on function public.billing_status() to anon, authenticated;

-- set_billing_mode (P-36, UC-042): admins only.
create or replace function public.set_billing_mode(p_mode text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_mode not in ('off', 'on') then raise exception 'mode must be off or on' using errcode = '22023'; end if;
  update public.billing_settings set mode = p_mode, updated_at = now(), updated_by = auth.uid() where id = 1;
  return public.billing_status();
end;
$$;
revoke all on function public.set_billing_mode(text) from public, anon;
grant execute on function public.set_billing_mode(text) to authenticated;

-- What admins see in "Billing" (UC-042 step 2).
create or replace function public.billing_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return public.billing_status() || jsonb_build_object(
    'active_listings', (select count(*) from public.listings where status = 'active'),
    'active_passes', (select count(*) from public.seeker_passes where status = 'paid' and starts_at <= now() and ends_at > now()),
    'updated_at', (select updated_at from public.billing_settings where id = 1));
end;
$$;
revoke all on function public.billing_overview() from public, anon;
grant execute on function public.billing_overview() to authenticated;

-- grant_pass (P-34): only the Stripe webhook, with the service role. A repeated checkout id does
-- nothing (AC-008-3). A pass bought while one is running starts when it ends (BR-PAY-002).
create or replace function public.grant_pass(
  p_user_id uuid, p_checkout_id text, p_payment_intent text, p_amount_cents int, p_currency text, p_livemode boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  n_days int;
  current_end timestamptz;
  starts timestamptz;
  new_id uuid;
begin
  if exists (select 1 from public.seeker_passes where stripe_checkout_id = p_checkout_id) then
    return jsonb_build_object('ok', true, 'repeat', true);
  end if;
  -- One grant at a time per person, so two payments at once never compute the same start.
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_user');
  end if;
  select pass_days into n_days from public.billing_settings where id = 1;
  current_end := public.active_pass_end(p_user_id);
  starts := greatest(now(), coalesce(current_end, now()));
  insert into public.seeker_passes (user_id, starts_at, ends_at, amount_cents, currency, stripe_checkout_id, stripe_payment_intent, livemode)
    values (p_user_id, starts, starts + make_interval(days => n_days), coalesce(p_amount_cents, 0), coalesce(p_currency, 'aud'),
            p_checkout_id, p_payment_intent, coalesce(p_livemode, false))
    on conflict (stripe_checkout_id) do nothing
    returning id into new_id;
  if new_id is not null then
    perform public.log_event('pass_purchased', p_user_id, jsonb_build_object('pass_days', n_days));
  end if;
  return jsonb_build_object('ok', true, 'repeat', new_id is null);
end;
$$;
revoke all on function public.grant_pass(uuid, text, text, int, text, boolean) from public, anon, authenticated;
grant execute on function public.grant_pass(uuid, text, text, int, text, boolean) to service_role;

-- refund_pass (P-34, BR-PAY-005): the pass ends now; conversations already started go on.
create or replace function public.refund_pass(p_payment_intent text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  n int;
begin
  update public.seeker_passes
     set status = 'refunded', ends_at = greatest(starts_at + interval '1 second', least(ends_at, now()))
   where stripe_payment_intent = p_payment_intent and status = 'paid';
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'refunded', n);
end;
$$;
revoke all on function public.refund_pass(text) from public, anon, authenticated;
grant execute on function public.refund_pass(text) to service_role;

-- ---------------------------------------------------------------------------
-- start_conversation: the same checks as before plus BR-PAY-003, after the daily limit and only
-- for a new conversation. Reason code 'pass', as canStartConversation in core/messaging.js.
-- ---------------------------------------------------------------------------
create or replace function public.start_conversation(
  p_listing_id uuid, p_body text, p_stay_from date, p_stay_to date
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  body text := btrim(coalesce(p_body, ''));
  me record;
  l record;
  missing text[] := '{}';
  today date;
  my_day_start timestamptz;
  started integer;
  existing uuid;
  conv uuid;
  summary text;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'reason', 'profile', 'missing', jsonb_build_array('emailVerified'));
  end if;

  if body = '' then return jsonb_build_object('ok', false, 'reason', 'empty'); end if;
  if char_length(body) > 1000 then return jsonb_build_object('ok', false, 'reason', 'tooLong'); end if;

  select p.display_name, p.base_suburb_id, p.is_seeking, p.is_hosting, p.terms_accepted_at, p.status,
         u.email_confirmed_at, u.phone_confirmed_at, u.created_at as account_created_at,
         coalesce(s.timezone, 'Australia/Sydney') as timezone
    into me
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.suburbs s on s.id = p.base_suburb_id
    where u.id = uid;

  if me.email_confirmed_at is null then missing := array_append(missing, 'emailVerified'); end if;
  if nullif(btrim(coalesce(me.display_name, '')), '') is null then missing := array_append(missing, 'displayName'); end if;
  if me.base_suburb_id is null then missing := array_append(missing, 'baseSuburb'); end if;
  if not coalesce(me.is_seeking or me.is_hosting, false) then missing := array_append(missing, 'intent'); end if;
  if me.terms_accepted_at is null then missing := array_append(missing, 'terms'); end if;
  if cardinality(missing) > 0 then
    return jsonb_build_object('ok', false, 'reason', 'profile', 'missing', to_jsonb(missing));
  end if;

  if me.status = 'suspended' then return jsonb_build_object('ok', false, 'reason', 'suspended'); end if;

  select li.id, li.owner_id, li.status, h.status as host_status, h.message_rule, su.timezone
    into l
    from public.listings li
    join public.profiles h on h.id = li.owner_id
    join public.suburbs su on su.id = li.suburb_id
    where li.id = p_listing_id;

  if not found or l.status <> 'active' or l.host_status <> 'active' then
    return jsonb_build_object('ok', false, 'reason', 'inactive');
  end if;
  if l.owner_id = uid then return jsonb_build_object('ok', false, 'reason', 'owner'); end if;
  if exists (select 1 from public.blocks where blocker_id = l.owner_id and blocked_id = uid) then
    return jsonb_build_object('ok', false, 'reason', 'blocked');
  end if;
  if l.message_rule = 'phone' and me.phone_confirmed_at is null then
    return jsonb_build_object('ok', false, 'reason', 'phone');
  end if;

  today := (now() at time zone l.timezone)::date;
  if p_stay_from is null or p_stay_to is null or p_stay_from < today
     or p_stay_from > (today + interval '1 year')::date or p_stay_to <= p_stay_from then
    return jsonb_build_object('ok', false, 'reason', 'dates');
  end if;

  select id into existing from public.conversations where listing_id = l.id and seeker_id = uid;

  if existing is null and me.account_created_at > now() - interval '7 days' then
    my_day_start := date_trunc('day', now() at time zone me.timezone) at time zone me.timezone;
    select count(*) into started from public.conversations
      where seeker_id = uid and created_at >= my_day_start;
    if started >= 10 then return jsonb_build_object('ok', false, 'reason', 'dailyLimit'); end if;
  end if;

  -- BR-PAY-003: with billing on, a new conversation needs a valid pass.
  if existing is null
     and (select mode from public.billing_settings where id = 1) = 'on'
     and public.active_pass_end(uid) is null then
    return jsonb_build_object('ok', false, 'reason', 'pass');
  end if;

  select format('%s:%s roster', days_on, days_off) into summary from public.rosters where user_id = uid;

  insert into public.conversations (listing_id, seeker_id, host_id, stay_from, stay_to, roster_summary)
    values (l.id, uid, l.owner_id, p_stay_from, p_stay_to, summary)
    on conflict (listing_id, seeker_id) do update
      set stay_from = excluded.stay_from, stay_to = excluded.stay_to, roster_summary = excluded.roster_summary
    returning id into conv;

  insert into public.messages (conversation_id, sender_id, kind, body, stay_from, stay_to)
    values (conv, uid, 'inquiry', body, p_stay_from, p_stay_to);

  return jsonb_build_object('ok', true, 'conversation_id', conv, 'appended', existing is not null);
end;
$$;

revoke execute on function public.start_conversation(uuid, text, date, date) from public, anon;
grant execute on function public.start_conversation(uuid, text, date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- observability.md §2: three new events. The lists are the same as EVENTS and SERVER_EVENTS in
-- core/analytics.js; tests/unit/analytics.test.js reads them from the newest migration.
-- ---------------------------------------------------------------------------
alter table public.analytics_events drop constraint analytics_events_name_check;
alter table public.analytics_events add constraint analytics_events_name_check check (name in (
    'landing_viewed', 'search_performed', 'near_matches_opened', 'listing_viewed', 'fit_reasons_opened',
    'listing_saved', 'alert_created', 'roster_completed', 'roster_updated', 'message_draft_started',
    'send_message_clicked', 'auth_gate_opened', 'signup_started', 'signup_completed', 'profile_completed',
    'phone_verified', 'conversation_started', 'message_sent', 'first_reply_received', 'conversation_opened',
    'listing_created', 'listing_published', 'availability_exception_added', 'calendar_confirmed',
    'pass_offer_shown', 'checkout_started', 'pass_purchased',
    'report_created', 'user_blocked', 'outcome_asked', 'outcome_answered', 'email_clicked', 'client_error'
  ));

drop policy "P-26 analytics_events browser events" on public.analytics_events;
create policy "P-26 analytics_events browser events" on public.analytics_events
  for insert to anon, authenticated
  with check (name in (
    'landing_viewed', 'search_performed', 'near_matches_opened', 'listing_viewed', 'fit_reasons_opened',
    'listing_saved', 'alert_created', 'roster_completed', 'roster_updated', 'message_draft_started',
    'send_message_clicked', 'auth_gate_opened', 'signup_started', 'profile_completed', 'conversation_opened',
    'availability_exception_added', 'calendar_confirmed', 'pass_offer_shown', 'checkout_started',
    'outcome_answered', 'email_clicked', 'client_error'
  ));
