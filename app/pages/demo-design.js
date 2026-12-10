// Design demo (Maxi, 10 Dec 2026): "One home. Two swings." played with, on a page apart from the
// real screens. Pure logic from core/ (BR-ROS-002, BR-FIT-001, BR-FIT-002); works without a database.
import { swingPlayer } from '../ui/swing-demo.js';

// BR-AVL-005: the pilot runs in WA, so "today" is Perth's date.
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth' }).format(new Date());

swingPlayer(document.getElementById('swing-demo'), { today, days: 28, patterns: true });
swingPlayer(document.getElementById('home-swing'), { today, days: 14 });
