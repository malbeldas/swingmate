// Tiny element builder for pages that draw from data. Text always goes in as text nodes, never
// as HTML, so names and titles typed by people can't inject markup.
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// Loading: centred in the space the content will take, and only shown when the wait is longer than
// a blink (CSS delays it), so fast loads never flash it. role=status reads the text once.
export function loadingState(text) {
  return el('div', { class: 'loading', role: 'status' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), el('span', {}, text));
}

// A small wait inside a card (a calendar, a photo going up): a spinner and one line, in the flow
// of the text, without the tall centred block of loadingState.
export function inlineLoading(text) {
  return el('p', { class: 'inline-loading small text-2', role: 'status' }, el('span', { class: 'spinner spinner-sm', 'aria-hidden': 'true' }), el('span', {}, text));
}

// Results loading: rows shaped like the real ones, so nothing jumps when they arrive.
export function skeletonResults(count = 3) {
  return el('div', { class: 'skeleton-list', role: 'status', 'aria-label': 'Loading homes…' },
    Array.from({ length: count }, () => el('div', { class: 'skeleton-result', 'aria-hidden': 'true' },
      el('span', { class: 'sk sk-photo' }),
      el('span', { class: 'sk-lines' }, el('span', { class: 'sk sk-line sk-title' }), el('span', { class: 'sk sk-line' }), el('span', { class: 'sk sk-line sk-short' })))));
}

// Empty, signed-out, error and done states: one centred panel with what happened and the next step
// (base.css .empty-state). New screens use this instead of a loose line of text.
export function emptyState({ id, title, text, actions = [], heading = 'h2' } = {}) {
  return el('div', { class: 'card stack empty-state', id },
    title && el(heading, {}, title),
    text && el('p', { class: 'text-2' }, text),
    actions.length > 0 && el('div', { class: 'cta-row' }, actions));
}
