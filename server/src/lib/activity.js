import { query } from '../db/index.js';

// Throttles users.last_active_at writes to at most once per 5 minutes per
// user — called on every authenticated request and socket connect, so an
// unthrottled UPDATE would be one of the hottest queries in the app.
const THROTTLE_MS = 5 * 60 * 1000;
const lastTouch = new Map(); // userId → ms timestamp of the last DB write

export function touchLastActive(userId) {
  const now = Date.now();
  const prev = lastTouch.get(userId);
  if (prev && now - prev < THROTTLE_MS) return;
  lastTouch.set(userId, now);
  query(`UPDATE users SET last_active_at = NOW() WHERE user_id = $1`, [userId])
    .catch(err => console.error('[activity] last_active_at update failed:', err));
}

// user_active_days (Prompt 91) — one row per user per Los Angeles calendar
// day, written at most once per day per server process via this in-memory
// guard (a second process, or a restart, just re-inserts the same day —
// ON CONFLICT DO NOTHING makes that free). Called from the same throttled
// spots as touchLastActive above, not on every request.
const lastDayTouch = new Map(); // userId → LA date string already written

function laDateString(d = new Date()) {
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }); // 'YYYY-MM-DD'
}

export function touchActiveDay(userId) {
  const today = laDateString();
  if (lastDayTouch.get(userId) === today) return;
  lastDayTouch.set(userId, today);
  query(`INSERT INTO user_active_days (user_id, day) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [userId, today])
    .catch(err => console.error('[activity] user_active_days insert failed:', err));
}
