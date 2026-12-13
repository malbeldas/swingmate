// For hosts (host.html, Maxi 3 Dec 2026): the page the home links to for people with a room. The
// sections' logic lives in app/ui/host-landing.js, shared with the home's "I have a room" view.
import { initHostLanding } from '../ui/host-landing.js';
import { initAccountMenu } from '../ui/account-menu.js';

initHostLanding();
initAccountMenu(document.getElementById('account'));
