// Plan usage counts (Prompt 92) — mirrors billing_hive_create_guard and
// billing_membership_guard in server/src/db/billing.sql EXACTLY: same
// tables, same statuses, same "paid Hives don't count" rule, so this can
// never drift from what the triggers actually enforce. If either trigger's
// counting logic changes, this must change with it.
import { query } from '../db/index.js';
import { hasPlus } from './billingStore.js';
import { PLAN_LIMITS } from './billingPolicy.js';

export async function getPlanUsage(userId) {
  const [plus, { rows: [owned] }, { rows: [joins] }] = await Promise.all([
    hasPlus(userId),
    query(
      `SELECT COUNT(*)::int AS n FROM hives WHERE creator_user_id = $1 AND hive_status = 'active'`,
      [userId],
    ),
    query(
      `SELECT COUNT(*)::int AS n FROM hive_members hm JOIN hives h ON h.hive_id = hm.hive_id
        WHERE hm.user_id = $1 AND hm.membership_status = 'active' AND h.hive_status = 'active'
          AND NOT EXISTS (SELECT 1 FROM hive_monetization m WHERE m.hive_id = hm.hive_id)`,
      [userId],
    ),
  ]);

  const limits = plus ? PLAN_LIMITS.plus : PLAN_LIMITS.free;
  return {
    plan: plus ? 'plus' : 'free',
    ownedHives: { used: owned.n, limit: limits.ownedHives },
    freeHiveJoins: { used: joins.n, limit: limits.freeHiveJoins },
  };
}
