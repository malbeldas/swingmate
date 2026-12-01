// stripe-webhook (UC-008 step 5, INT-008, SEC-28). Stripe calls it; there is no user session, so it
// is deployed without JWT verification (config.toml) and the Stripe signature is its only door.
// The logic is in _shared/stripe.js; passes are written only through grant_pass and refund_pass (P-34).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { runWebhook } from '../_shared/stripe.js';

const env = (name: string) => Deno.env.get(name) ?? '';
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false, reason: 'method' });
  const payload = await req.text();
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  // Inside the local Supabase the functions reach the API at http://kong:8000.
  const isLocal = /^http:\/\/(kong|127\.0\.0\.1|localhost|host\.docker\.internal)(:\d+)?$/.test(env('SUPABASE_URL'));

  const store = {
    async grantPass(p: { userId: string; checkoutId: string; paymentIntent: string | null; amountCents: number; currency: string; livemode: boolean }) {
      const { error } = await db.rpc('grant_pass', {
        p_user_id: p.userId, p_checkout_id: p.checkoutId, p_payment_intent: p.paymentIntent,
        p_amount_cents: p.amountCents, p_currency: p.currency, p_livemode: p.livemode,
      });
      return { error };
    },
    async refundPass(paymentIntent: string) {
      const { error } = await db.rpc('refund_pass', { p_payment_intent: paymentIntent });
      return { error };
    },
  };

  const { status, body } = await runWebhook({
    payload, signature: req.headers.get('stripe-signature') ?? '', secret: env('STRIPE_WEBHOOK_SECRET'), isLocal, store,
  });
  return json(status, body);
});
