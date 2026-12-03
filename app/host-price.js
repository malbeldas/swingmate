// The weekly rent a host tried on host.html, waiting for the wizard's price step. Only a number
// (no name, address or contact), kept for this browser session; gone when the tab closes.
import { parseHostPrice } from '../core/hosting.js';

const KEY = 'swingmate.hostPrice';

export function readHostPrice() {
  try { return parseHostPrice(sessionStorage.getItem(KEY)); } catch { return null; }
}

export function writeHostPrice(price) {
  try {
    if (price == null) sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, String(price));
  } catch { /* private mode: nothing to keep */ }
}
