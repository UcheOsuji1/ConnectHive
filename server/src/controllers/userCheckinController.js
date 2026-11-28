// The 7-day check-in (Prompt 91) — a one-time Home feed card for users whose
// got-in time is at least 7 days in the past AND after checkin_since (the
// moment this feature shipped). Not the same thing as checkinsController.js,
// which is Prompt 61's per-plan RSVP attendance check-in.
import { query } from '../db/index.js';

const VALID_ANSWERS = ['yes', 'somewhat', 'not_yet'];
const VALID_REASONS = ['no_hive_near', 'too_quiet', 'not_my_kind', 'no_time'];
const SEVEN_DAYS_MS = 7 * 24 * 3600 * 1000;

async function checkinSince() {
  const { rows: [row] } = await query(`SELECT value FROM site_settings WHERE key = 'checkin_since'`);
  return row ? new Date(row.value) : null;
}

async function gotInAt(userId) {
  const { rows: [row] } = await query(
    `SELECT u.created_at, w.let_in_at
       FROM users u LEFT JOIN site_waitlist w ON w.user_id = u.user_id
      WHERE u.user_id = $1`,
    [userId],
  );
  if (!row) return null;
  return row.let_in_at ?? row.created_at;
}

// ── GET /api/checkin ──────────────────────────────────────────────────────────
export async function getCheckinStatus(req, res) {
  try {
    const since = await checkinSince();
    const gotIn = await gotInAt(req.userId);
    if (!since || !gotIn) return res.json({ show: false });

    const eligible = new Date(gotIn) >= since && new Date(gotIn).getTime() <= Date.now() - SEVEN_DAYS_MS;
    if (!eligible) return res.json({ show: false });

    const { rows: [existing] } = await query(
      `SELECT answer, dismissed FROM user_checkins WHERE user_id = $1`,
      [req.userId],
    );
    const alreadyHandled = existing && (existing.answer !== null || existing.dismissed);
    return res.json({ show: !alreadyHandled });
  } catch (err) {
    console.error('[checkin/getCheckinStatus]', err);
    res.status(500).json({ error: 'Failed to load the check-in.' });
  }
}

// ── POST /api/checkin ──────────────────────────────────────────────────────────
export async function submitCheckin(req, res) {
  try {
    const { answer, reasons, note } = req.body ?? {};
    if (!VALID_ANSWERS.includes(answer)) {
      return res.status(400).json({ error: 'A valid answer is required.' });
    }
    const cleanReasons = Array.isArray(reasons) ? reasons.filter(r => VALID_REASONS.includes(r)) : [];
    if (note !== undefined && note !== null && (typeof note !== 'string' || note.length > 500)) {
      return res.status(400).json({ error: 'Note must be 500 characters or fewer.' });
    }

    await query(
      `INSERT INTO user_checkins (user_id, answer, reasons, note, dismissed, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, FALSE, NOW())
       ON CONFLICT (user_id) DO UPDATE
         SET answer = EXCLUDED.answer, reasons = EXCLUDED.reasons, note = EXCLUDED.note,
             dismissed = FALSE, updated_at = NOW()`,
      [req.userId, answer, JSON.stringify(cleanReasons), note || null],
    );
    res.json({ answer, reasons: cleanReasons, note: note || null });
  } catch (err) {
    console.error('[checkin/submitCheckin]', err);
    res.status(500).json({ error: 'Failed to save your answer.' });
  }
}

// ── POST /api/checkin/dismiss ─────────────────────────────────────────────────
export async function dismissCheckin(req, res) {
  try {
    await query(
      `INSERT INTO user_checkins (user_id, dismissed, updated_at)
       VALUES ($1, TRUE, NOW())
       ON CONFLICT (user_id) DO UPDATE SET dismissed = TRUE, updated_at = NOW()`,
      [req.userId],
    );
    res.json({ dismissed: true });
  } catch (err) {
    console.error('[checkin/dismissCheckin]', err);
    res.status(500).json({ error: 'Failed to dismiss.' });
  }
}
