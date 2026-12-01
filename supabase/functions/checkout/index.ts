// checkout (UC-008 step 3, INT-008). The person's own session calls it from the listing page; it
// creates a Stripe Checkout Session for the message pass and returns its URL. The logic is in
// _shared/stripe.js. STRIPE_SECRET_KEY is a Supabase secret and only test keys work (BR-PAY-006).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { runCheckout } from '../_shared/stripe.js';

const env = (name: string) => Deno.env.get(name) ?? '';
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json(405, { ok: false, reason: 'method' });
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const { data } = token ? await db.auth.getUser(token) : { data: null };
  const user = data?.user ?? null;
  const body = await req.json().catch(() => ({}));

  const store = {
    async billing() {
      const { data: row } = await db.from('billing_settings').select('mode, price_cents, currency, pass_days').eq('id', 1).maybeSingle();
      return row;
    },
    // BR-ACC-003: the same minimum profile start_conversation asks for.
    async profileReady(userId: string) {
      const { data: p } = await db.from('profiles')
        .select('display_name, base_suburb_id, is_seeking, is_hosting, terms_accepted_at, status').eq('id', userId).maybeSingle();
      return Boolean(user?.email_confirmed_at && p && String(p.display_name ?? '').trim() && p.base_suburb_id != null
        && (p.is_seeking || p.is_hosting) && p.terms_accepted_at && p.status !== 'suspended');
    },
  };

  const { status, body: out } = await runCheckout({ user, body, store, key: env('STRIPE_SECRET_KEY'), fetchImpl: fetch });
  return json(status, out);
});
