// Prompt 112 §6 — community alerts for Hives that open without passing
// through createHive/updateHive: a paid Hive becomes discoverable when billing
// code publishes it, which this job never touches. Every 10 minutes it
// finds open, discoverable Hives whose alerts haven't run and that changed in
// the last 7 days, and runs notifyCommunityAlerts for each (which stamps
// hives.alerts_fired_at, so each Hive is handled once).
//
// First run only: a one-time backfill stamps every existing Hive, so Hives
// that opened before alerts existed never notify anyone. It is guarded by the
// `community_alerts_backfilled` site setting, claimed in the same transaction
// as the stamp, so it can't run twice even with two server instances.
import { pool, query } from '../db/index.js';
import { notifyCommunityAlerts } from '../lib/communityAlerts.js';
import { reportJobError } from '../lib/jobTick.js';

const INTERVAL_MS = 10 * 60 * 1000;
const BACKFILL_KEY = 'community_alerts_backfilled';

// Returns the number of Hives stamped, or null when it had already run.
export async function backfillAlertsFiredAt() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const claim = await client.query(
      `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, 'true'::jsonb, NOW())
       ON CONFLICT (key) DO NOTHING RETURNING key`,
      [BACKFILL_KEY],
    );
    if (!claim.rowCount) { await client.query('ROLLBACK'); return null; }
    const { rowCount } = await client.query('UPDATE hives SET alerts_fired_at = NOW() WHERE alerts_fired_at IS NULL');
    await client.query('COMMIT');
    // Loud on purpose (CLAUDE.md "Repairs must be loud"): a data write at
    // runtime should say what it did.
    console.warn(`[communityAlertJob] one-time backfill: stamped alerts_fired_at on ${rowCount} existing Hive(s); they will never send alerts`);
    return rowCount;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// One pass. Never throws: every failure is logged with what it was doing.
export async function runCommunityAlertSweep({ notify = notifyCommunityAlerts } = {}) {
  const result = { backfilled: null, checked: 0, failed: 0 };
  try {
    result.backfilled = await backfillAlertsFiredAt();
  } catch (err) {
    console.error('[communityAlertJob] backfill failed; skipping this sweep so old Hives can\'t alert', err);
    result.failed += 1;
    return result;
  }
  let due = [];
  try {
    ({ rows: due } = await query(
      `SELECT h.hive_id FROM hives h
        WHERE h.alerts_fired_at IS NULL
          AND h.discoverable = TRUE AND h.hive_status = 'active'
          AND NOT EXISTS (SELECT 1 FROM hive_monetization pm WHERE pm.hive_id = h.hive_id AND pm.state <> 'active')
          AND (h.created_at > NOW() - INTERVAL '7 days' OR h.updated_at > NOW() - INTERVAL '7 days'
               OR EXISTS (SELECT 1 FROM hive_monetization pm WHERE pm.hive_id = h.hive_id AND pm.updated_at > NOW() - INTERVAL '7 days'))
        ORDER BY h.created_at`,
    ));
  } catch (err) {
    console.error('[communityAlertJob] could not list Hives to check', err);
    result.failed += 1;
    return result;
  }
  for (const { hive_id: hiveId } of due) {
    result.checked += 1;
    try {
      await notify(hiveId);
    } catch (err) {
      result.failed += 1;
      console.error(`[communityAlertJob] notify failed for hive ${hiveId}`, err);
    }
  }
  return result;
}

let started = false;
export function startCommunityAlertJob() {
  if (started) return;
  started = true;
  runCommunityAlertSweep().catch(e => reportJobError('communityAlertJob', 'initial run', e));
  setInterval(() => {
    runCommunityAlertSweep().catch(e => reportJobError('communityAlertJob', 'run', e));
  }, INTERVAL_MS);
}
