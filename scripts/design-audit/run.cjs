// Design audit: every page, at 375 and 1280, while loading (slow fake backend) and loaded, with a
// fake Supabase (routes intercepted, nothing leaves the machine; fake data only, never production).
// Run before any visual PR and attach the contact sheets (scripts/design-audit/sheet.py).
//   node tests/e2e/server.js 4173 &
//   node scripts/design-audit/run.cjs /tmp/audit            # logged out
//   LOGGED=1 node scripts/design-audit/run.cjs /tmp/audit   # signed in (admin)
//   MODE=empty|error, ONLY=home,results, WAIT=6000, CLICK='.account-toggle', SIZES='[[1000,800,"t"]]'
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '../..');
const OUT = process.argv[2];
const API = 'http://localhost:54321';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth' }).format(new Date());
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nights = (pattern) => Array.from({ length: 84 }, (_, i) => pattern(i) ? '1' : '0').join('');

const SUBURBS = {
  51230: { id: 51230, name: 'Perth', state: 'WA', lat: -31.95, lng: 115.86, timezone: 'Australia/Perth', is_city: true },
  50054: { id: 50054, name: 'Baldivis', state: 'WA', lat: -32.33, lng: 115.83, timezone: 'Australia/Perth', is_city: false },
};
const rows = [
  { id: '00000000-0000-4000-8000-000000000001', title: 'Room in Baldivis', suburb_name: 'Baldivis', state: 'WA', place_type: 'private_room', bathroom: 'own', weekly_price: 350, bills_included: true, distance_km: 2.1, published_at: '2026-11-20T00:00:00Z', cover_path: 'p/0.jpg', nights: nights((i) => (i % 14) < 7) },
  { id: '00000000-0000-4000-8000-000000000002', title: 'Room with own bathroom', suburb_name: 'Rockingham', state: 'WA', place_type: 'private_room', bathroom: 'own', weekly_price: 320, bills_included: true, distance_km: 8.4, published_at: '2026-11-19T00:00:00Z', cover_path: 'p/1.jpg', nights: nights(() => true) },
  { id: '00000000-0000-4000-8000-000000000003', title: 'Granny flat out the back', suburb_name: 'Mandurah', state: 'WA', place_type: 'entire_place', bathroom: 'own', weekly_price: 290, bills_included: false, distance_km: 12, published_at: '2026-11-18T00:00:00Z', cover_path: 'p/2.jpg', nights: nights((i) => i % 5 !== 0) },
];
const listing = {
  ...rows[0], status: 'active', is_owner: false, bond: 700, furnished: true, min_stay_weeks: null, household_size: 3, household_on_roster: 2,
  host_lives_onsite: true, airport_minutes: 35, couples_ok: false, pets_ok: false, smoking: 'outside', parking: 'off_street', features: [], perks: [], custom_items: [],
  description: 'A quiet 3-bed house ten minutes from the train. The host works 8 on, 6 off, so the room is empty most of the weeks you are home.',
  calendar_confirmed_on: addDays(today, -2), today, start: today, timezone: 'Australia/Perth', public_lat: -32.33, public_lng: 115.83,
  photos: [0, 1, 2, 0, 1].map((n, i) => ({ path: `p/${n}.jpg`, width: 1200, height: 900, position: i })),
  host: { display_name: 'Jake', phone_verified: true, created_at: '2025-03-01T00:00:00Z', photo_path: null, roster_pattern: { days_on: 8, days_off: 6 } },
};

const USER = { id: '00000000-0000-4000-8000-0000000000aa', aud: 'authenticated', role: 'authenticated', email: 'maxi@example.test', app_metadata: { role: 'admin', provider: 'email' }, user_metadata: {}, phone_confirmed_at: '2026-11-01T00:00:00Z', created_at: '2026-11-01T00:00:00Z' };
const SESSION = { access_token: 'x.eyJzdWIiOiIxIn0.y', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: USER };
const MODE = process.env.MODE || 'ok';
async function fake(route) {
  const req = route.request();
  if (route.request().url().includes('/rest/v1/') || route.request().url().includes('/functions/v1/')) await new Promise((r) => setTimeout(r, 2500));
  if (MODE === 'error' && route.request().url().includes('/rest/v1/rpc/')) return route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' });
  if (MODE === 'empty' && route.request().url().includes('/rest/v1/rpc/search_listings')) return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  const url = new URL(req.url());
  const p = url.pathname;
  const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (p.startsWith('/storage/v1/object/public/listing-photos/')) {
    const n = p.match(/(\d)\.jpg$/)?.[1] ?? '0';
    return route.fulfill({ status: 200, contentType: 'image/jpeg', body: fs.readFileSync(process.env.PHOTO_DIR ? path.join(process.env.PHOTO_DIR, `${n}.jpg`) : `${REPO}/scripts/uat/photos/${['bed-0', 'room-1', 'bed-5'][n] ?? 'bed-0'}.jpg`) });
  }
  if (p === '/rest/v1/suburbs') {
    const id = url.searchParams.get('id')?.replace('eq.', '');
    const name = url.searchParams.get('name')?.replace(/^ilike\./, '').replace(/[%*]/g, '').toLowerCase();
    let list = Object.values(SUBURBS);
    if (id) list = list.filter((s) => String(s.id) === id);
    if (name) list = list.filter((s) => s.name.toLowerCase().startsWith(name));
    const single = (req.headers().accept ?? '').includes('vnd.pgrst.object');
    return single ? json(list[0] ?? null) : json(list);
  }
  if (p === '/rest/v1/profiles' && process.env.LOGGED) return json({ id: USER.id, display_name: 'Maxi Albeldas', base_suburb_id: 51230, terms_accepted_at: '2026-11-01T00:00:00Z' });
  if (p === '/auth/v1/user' && process.env.LOGGED) return json(USER);
  if (p === '/rest/v1/rpc/search_listings') return json(rows);
  if (p === '/rest/v1/rpc/get_listing') return json(listing);
  if (p.startsWith('/rest/v1/')) return json([]);
  if (p.startsWith('/auth/v1/')) return json({ message: 'no session' }, 401);
  return json({});
}

(async () => {
  // The fake config replaces any local one for the run and the original comes back at the end,
  // also when the run fails or is stopped with Ctrl+C.
  const CONFIG = `${REPO}/app/config.local.json`;
  const saved = fs.existsSync(CONFIG) ? fs.readFileSync(CONFIG) : null;
  const restore = () => { if (saved) fs.writeFileSync(CONFIG, saved); else if (fs.existsSync(CONFIG)) fs.unlinkSync(CONFIG); };
  process.on('exit', restore);
  process.on('SIGINT', () => process.exit(130));
  fs.writeFileSync(CONFIG, JSON.stringify({ url: API, anonKey: 'fake-key', providers: ['google'] }));
  const browser = await chromium.launch();
  const pages = [
    ['home', '/'],
    ['results', '/search.html?place=50054&radius=15'], ['search', '/search.html'],
    ['detail', `/listing.html?id=${rows[0].id}&place=50054&radius=15&in=${addDays(today, 7)}&out=${addDays(today, 21)}`],
    ['find', '/find.html'], ['messages', '/messages.html'], ['list', '/list.html'], ['account', '/account.html'], ['admin', '/admin.html'],
    ['how', '/how-it-works.html'], ['host', '/host.html'], ['safety', '/safety.html'], ['terms', '/terms.html'], ['email', '/email-action.html'], ['nolisting', '/listing.html'], ['notfound', '/404.html'],
  ].filter(([n]) => !process.env.ONLY || process.env.ONLY.split(',').includes(n));
  for (const [w, h, tag] of (process.env.SIZES ? JSON.parse(process.env.SIZES) : [[375, 740, 'm'], [1280, 800, 'd']])) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, timezoneId: 'Australia/Perth', locale: 'en-AU' });
    await ctx.addInitScript(([sess, logged, first]) => { try { if (!first) { localStorage.setItem('swingmate.firstVisitDone', '1'); localStorage.setItem('swingmate.hostTourDone', '1'); localStorage.setItem('swingmate.homeTourDone', '1'); } if (logged) localStorage.setItem('sb-localhost-auth-token', sess); } catch {} }, [JSON.stringify(SESSION), !!process.env.LOGGED, !!process.env.FIRST]);
    await ctx.route(`${API}/**`, fake);
    await ctx.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ status: 404, body: '' }));
    for (const [name, url] of pages) {
      const page = await ctx.newPage();
      page.on('pageerror', (e) => console.log(tag, name, 'PAGEERR', e.message));
      page.on('console', (m) => { if (m.type() === 'error') console.log(tag, name, 'CONSOLE', m.text().slice(0, 160)); });
      await page.goto(`http://localhost:4173${url}`);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${OUT}/${tag}-${name}-loading.png` });
      await page.waitForTimeout(Number(process.env.WAIT || 3500));
      for (let n = 0; process.env.CLICK && n < Number(process.env.CLICKS || 1); n++) { const c = page.locator(process.env.CLICK).filter({ visible: true }).first(); if (await c.count()) await c.click(); await page.waitForTimeout(500); }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (overflow > 0) console.log(tag, name, 'OVERFLOW', overflow);
      await page.screenshot({ path: `${OUT}/${tag}-${name}-top.png` });
      await page.evaluate(() => document.querySelectorAll('.reveal').forEach((n) => n.classList.add('in')));
      await page.waitForTimeout(1000); // let the fade-in finish
      await page.screenshot({ path: `${OUT}/${tag}-${name}-full.png`, fullPage: true });
      await page.close();
    }
    await ctx.close();
  }
  await browser.close();
  restore();
})();
