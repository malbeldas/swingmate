// My places (UC-022, #14) in My account: the host's listings with pause, filled, reactivate, delete,
// and the calendar, where each tapped night is saved at once (AC-022-1). Texts from the prototype's
// host dashboard. A hidden listing shows its reason and nothing to press (AC-022-3). Pause asks for
// an optional return date and the listing comes back by itself that day (UC-022 A3, AC-022-4).
import { getClient } from '../db.js';
import { trackEvent } from '../events.js';
import { el, inlineLoading } from './dom.js';
import { BUSY_LABELS, busyClick } from './busy.js';
import { nightPicker } from './night-picker.js';
import { todayIn } from '../../core/dates.js';
import {
  calendarUpdatedText, exceptionChange, listingFromRow, pauseButtonText, pauseResultText, pauseUntilIssue, pauseUntilRange,
  placeActions, placeSavedNote, PLACES_TEXTS, placeStatusLabel, placeSummary, publishResultText, removeQuestion,
} from '../../core/listing.js';

const TZ = 'Australia/Perth'; // BR-AVL-005: the pilot's suburbs are in WA

async function loadPlaces() {
  const db = await getClient();
  const { data, error } = await db.rpc('my_listings');
  return { rows: data ?? [], error };
}

function cover(db, row) {
  if (!row.cover) return el('div', { class: 'place-cover empty', 'aria-hidden': 'true' });
  const img = el('img', { class: 'place-cover', src: db.storage.from('listing-photos').getPublicUrl(row.cover).data.publicUrl, alt: '', width: '96', height: '72' });
  img.addEventListener('error', () => img.replaceWith(el('div', { class: 'place-cover empty', 'aria-hidden': 'true' })));
  return img;
}

// ctx: { user, roster, listings } from the account page.
export function placesSection(ctx) {
  const list = el('div', { class: 'stack', id: 'places-list' });
  const section = el('section', { class: 'card stack', id: 'listings', 'aria-labelledby': 'places-title' },
    el('div', { class: 'results-head' },
      el('h2', { id: 'places-title' }, PLACES_TEXTS.title),
      el('a', { class: 'btn btn-primary btn-sm', href: 'list.html', id: 'list-new' }, PLACES_TEXTS.listNew)),
    list);
  const open = new Set(); // listings whose calendar is open

  const refresh = async () => {
    const { rows, error } = await loadPlaces();
    if (!error) ctx.listings = rows;
    draw();
  };

  // Keeps an open calendar as it is and only rewrites the lines that changed.
  const refreshLines = async (id) => {
    const { rows, error } = await loadPlaces();
    if (error) return;
    ctx.listings = rows;
    const row = rows.find((r) => r.id === id);
    const card = list.querySelector(`[data-listing="${id}"]`);
    if (!row || !card) return;
    card.querySelector('.place-summary').textContent = placeSummary(row);
    const updated = card.querySelector('.place-updated');
    if (updated) updated.textContent = calendarUpdatedText(row.calendar_confirmed_on, row.today);
  };

  function placeCard(db, row) {
    const actions = placeActions(row.status);
    const error = el('p', { class: 'form-error', role: 'alert', hidden: true });
    const fail = (text = PLACES_TEXTS.failed) => { error.textContent = text; error.hidden = false; };
    const calendarSlot = el('div', { class: 'place-calendar' });
    const buttons = el('div', { class: 'place-actions' });

    const setStatus = async (status) => {
      const { error: saveError } = await db.from('listings').update({ status }).eq('id', row.id);
      if (saveError) return fail();
      return refresh();
    };
    const goLive = async () => {
      const { data, error: rpcError } = await db.rpc('publish_listing', { p_listing_id: row.id, p_accuracy_declared: false });
      const text = rpcError ? PLACES_TEXTS.failed : publishResultText(data);
      if (text) return fail(text);
      return refresh();
    };
    // Pause, or change the return date of a paused listing: an optional date, then pause_listing.
    const askPause = () => {
      const { min, max } = pauseUntilRange(row.today);
      const inputId = `pause-until-${row.id}`;
      const input = el('input', { type: 'date', id: inputId, min, max, value: row.paused_until ?? '' });
      const go = el('button', { type: 'button', class: 'btn btn-primary btn-sm', 'data-action': 'pause-confirm' }, pauseButtonText(input.value));
      input.addEventListener('input', () => { go.textContent = pauseButtonText(input.value); error.hidden = true; });
      go.addEventListener('click', busyClick(async () => {
        const issue = pauseUntilIssue(input.value, row.today);
        if (issue) return fail(issue);
        const { data, error: rpcError } = await db.rpc('pause_listing', { p_listing_id: row.id, p_until: input.value || null });
        const text = rpcError ? PLACES_TEXTS.failed : pauseResultText(data);
        if (text) return fail(text);
        return refresh();
      }));
      buttons.replaceChildren(
        el('p', { class: 'small', id: `confirm-pause-${row.id}` }, PLACES_TEXTS.pauseQuestion),
        el('div', { class: 'field pause-until' },
          el('label', { for: inputId }, PLACES_TEXTS.pauseUntilLabel),
          input,
          el('span', { class: 'hint' }, PLACES_TEXTS.pauseUntilHint)),
        go,
        el('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'data-action': 'pause-cancel', onclick: () => { error.hidden = true; drawButtons(); } }, PLACES_TEXTS.cancel));
      input.focus();
    };

    const askRemove = () => {
      const question = removeQuestion(row.status);
      buttons.replaceChildren(...[
        el('p', { class: 'small', id: `confirm-remove-${row.id}` }, question.text),
        question.pauseInstead && el('button', { type: 'button', class: 'btn btn-primary btn-sm', 'data-action': 'pause-instead', onclick: askPause }, PLACES_TEXTS.pauseInstead),
        el('button', { type: 'button', class: 'btn btn-danger btn-sm', onclick: busyClick(() => setStatus('removed'), BUSY_LABELS.removing) }, PLACES_TEXTS.confirmRemoveYes),
        el('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'data-action': 'keep', onclick: () => drawButtons() }, PLACES_TEXTS.keep),
      ].filter(Boolean));
      buttons.querySelector('[data-action=keep]').focus();
    };

    const toggleCalendar = async () => {
      if (open.has(row.id)) {
        open.delete(row.id);
        calendarSlot.replaceChildren();
        return drawButtons();
      }
      open.add(row.id);
      drawButtons();
      await drawCalendar();
    };

    async function drawCalendar() {
      calendarSlot.replaceChildren(inlineLoading('Loading the calendar…'));
      const { data } = await db.rpc('my_listing', { p_listing_id: row.id });
      if (!data) { calendarSlot.replaceChildren(); return fail(); }
      const listing = listingFromRow(data, ctx.roster);
      const picker = nightPicker({
        listing,
        id: `calendar-${row.id}`,
        today: () => todayIn(TZ),
        onToggle: async (night, after, before) => {
          const change = exceptionChange(after, night);
          const table = db.from('listing_availability_exceptions');
          const { error: saveError } = change
            ? await table.upsert({ listing_id: row.id, ...change }, { onConflict: 'listing_id,night' })
            : await table.delete().eq('listing_id', row.id).eq('night', night);
          if (saveError) {
            fail();
            return false;
          }
          error.hidden = true;
          if (after.length > before.length) trackEvent('availability_exception_added', { listing_id: row.id, n_nights: 1 });
          refreshLines(row.id);
          return true;
        },
      });
      const confirm = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', id: `confirm-calendar-${row.id}`, onclick: busyClick(async () => {
        const { data: done, error: rpcError } = await db.rpc('confirm_calendar', { p_listing_id: row.id });
        if (rpcError || !done?.ok) return fail();
        trackEvent('calendar_confirmed', { listing_id: row.id, source: 'web' });
        return refreshLines(row.id);
      }) }, PLACES_TEXTS.upToDate);
      calendarSlot.replaceChildren(
        el('p', { class: 'small text-2 place-calendar-hint' }, PLACES_TEXTS.calendarHint),
        picker.box,
        el('div', { class: 'cta-row' },
          confirm,
          el('a', { class: 'btn-text', href: `list.html?id=${encodeURIComponent(row.id)}&step=4` }, 'Change the rule')));
    }

    function drawButtons() {
      const b = (key, text, onclick, cls = 'btn btn-secondary btn-sm') => actions[key] && el('button', { type: 'button', class: cls, 'data-action': key, onclick }, text);
      // The ones that call the server keep their button busy until the list is drawn again.
      const live = busyClick(goLive);
      const fill = busyClick(() => setStatus('filled'), BUSY_LABELS.saving);
      buttons.replaceChildren(...[
        actions.finish && el('a', { class: 'btn btn-primary btn-sm', href: `list.html?id=${encodeURIComponent(row.id)}` }, PLACES_TEXTS.finish),
        actions.edit && el('a', { class: 'btn btn-secondary btn-sm', href: `list.html?id=${encodeURIComponent(row.id)}` }, PLACES_TEXTS.edit),
        b('calendar', open.has(row.id) ? PLACES_TEXTS.closeCalendar : PLACES_TEXTS.calendar, toggleCalendar),
        b('pause', PLACES_TEXTS.pause, askPause),
        b('resume', PLACES_TEXTS.resume, live),
        b('returnDate', row.paused_until ? PLACES_TEXTS.changeReturn : PLACES_TEXTS.setReturn, askPause),
        b('fill', PLACES_TEXTS.fill, fill),
        b('reactivate', PLACES_TEXTS.reactivate, live),
        b('remove', PLACES_TEXTS.remove, askRemove, 'btn-text place-remove'),
      ].filter(Boolean));
    }
    drawButtons();

    const where = [row.suburb_name && `${row.suburb_name}, ${row.state}`, row.weekly_price && `$${row.weekly_price} / week`].filter(Boolean).join(' · ');
    const href = row.status === 'draft' ? `list.html?id=${encodeURIComponent(row.id)}` : `listing.html?id=${encodeURIComponent(row.id)}`;
    const card = el('article', { class: 'place-card stack-tight', 'data-listing': row.id, 'aria-labelledby': `place-${row.id}` },
      el('div', { class: 'place-top' },
        cover(db, row),
        el('div', { class: 'stack-tight place-text' },
          el('div', { class: 'place-title-row' },
            el('h3', { id: `place-${row.id}` }, el('a', { href }, row.title || 'Untitled listing')),
            el('span', { class: `place-status ${row.status}` }, placeStatusLabel(row))),
          where && el('span', { class: 'small text-2' }, where),
          el('span', { class: 'small place-summary' }, placeSummary(row)),
          row.status !== 'draft' && row.status !== 'hidden' && el('span', { class: 'small text-2 place-updated' }, calendarUpdatedText(row.calendar_confirmed_on, row.today)))),
      row.status === 'hidden' && el('p', { class: 'closed-note small', id: `hidden-${row.id}` }, PLACES_TEXTS.hidden(row.hidden_reason)),
      placeSavedNote(row.status, row.paused_until) && el('p', { class: 'small text-2 place-saved-note', id: `saved-note-${row.id}` }, placeSavedNote(row.status, row.paused_until)),
      buttons,
      error,
      calendarSlot);
    if (open.has(row.id)) drawCalendar();
    return card;
  }

  async function draw() {
    const db = await getClient();
    const rows = ctx.listings ?? [];
    list.replaceChildren(...(rows.length
      ? rows.map((row) => placeCard(db, row))
      : [el('p', { class: 'small text-2', id: 'places-empty' }, PLACES_TEXTS.none)]));
  }
  draw();
  return section;
}

export { loadPlaces };
