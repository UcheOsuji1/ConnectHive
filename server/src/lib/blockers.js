// Prompt 120: what a member said usually gets in the way (question B1) and
// everything that answer drives after onboarding: one line in the screen 08
// paragraph, a nudge in screen 09's ranking with a plain reason, and a
// first-week tip on the homepage. B1 is private: none of this ever reaches a
// card, a profile, a share image or another member. The founder dashboard
// only sees per-option counts (onboardingStats.js).
import { query } from '../db/index.js';
import { getToolDef } from './toolCatalog.js';
import { stripEmoji } from './appOnboardingDiscover.js';

export { BLOCKER_IDS, blockersFrom, paragraphLine, homeTip } from './blockerCopy.js';

// ── Screen 09 ───────────────────────────────────────────────────────────
// What each candidate Hive actually offers for these blockers, from real
// data only: upcoming plans (and whether they name a place) and whether
// Find a time is on. One query each, however many candidates.
export async function loadBlockerSignals(hiveIds, blockers) {
  const ids = [...new Set(hiveIds)].filter(Boolean);
  const out = { plans: new Map(), findTime: new Set() };
  if (!ids.length || !blockers.length) return out;

  if (blockers.some(b => b === 'starting' || b === 'flake' || b === 'where')) {
    const { rows } = await query(
      `SELECT hive_id, COUNT(*)::int AS upcoming, BOOL_OR(COALESCE(TRIM(event_location), '') <> '') AS has_place
         FROM hive_posts
        WHERE post_type = 'event' AND hive_id = ANY($1::uuid[])
          AND event_at > NOW() AND cancelled_at IS NULL
        GROUP BY hive_id`,
      [ids],
    );
    for (const r of rows) out.plans.set(r.hive_id, { upcoming: r.upcoming, hasPlace: r.has_place });
  }

  if (blockers.includes('time')) {
    const def = getToolDef('find_time');
    if (def?.available) {
      const { rows } = await query(
        `SELECT h.hive_id, ht.enabled AS override_enabled, c.category_name
           FROM hives h
           LEFT JOIN hive_tools ht ON ht.hive_id = h.hive_id AND ht.tool_key = 'find_time'
           LEFT JOIN categories c ON c.category_id = h.category_id
          WHERE h.hive_id = ANY($1::uuid[])`,
        [ids],
      );
      for (const r of rows) {
        const on = r.override_enabled !== null ? r.override_enabled : def.defaultOn.includes(r.category_name ?? '');
        if (on) out.findTime.add(r.hive_id);
      }
    }
  }
  return out;
}

function norm(s) {
  return stripEmoji(String(s ?? '')).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function joinAnd(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

// Ranking points are on scorePurpose's 0–100 scale. Small on purpose: B1
// reorders near-ties, it never lifts a poor fit over a good one.
const BONUS = 6;

// { bonus, reason } for one ranked entry. `reason` is plain language with no
// score in it (sanitizeReasons still runs over it).
export function blockerFit(entry, blockers, signals, profile = {}) {
  const hive = entry.hive;
  let bonus = 0;
  let reason = null;
  const plan = signals.plans.get(hive.hive_id);

  for (const b of blockers) {
    let hit = null;
    if (b === 'nearby' && hive.location_type !== 'online' && hive._raw_miles != null) {
      const miles = hive.distance_miles;
      const scale = Math.max(0, 1 - Math.min(hive._raw_miles, 25) / 25);
      bonus += BONUS * scale;
      if (miles != null && hive._raw_miles <= 10) hit = miles < 1 ? 'Meets less than a mile from you' : `Meets ${miles} ${miles === 1 ? 'mile' : 'miles'} from you`;
    } else if (b === 'starting' && plan?.upcoming) {
      bonus += BONUS;
      hit = 'Has a plan coming up you can say yes to';
    } else if (b === 'flake' && plan?.upcoming) {
      bonus += BONUS;
      hit = plan.upcoming > 1 ? `${plan.upcoming} plans on the calendar` : 'A plan on the calendar';
    } else if (b === 'where' && plan?.hasPlace) {
      bonus += BONUS;
      hit = 'Its plans come with a place to meet';
    } else if (b === 'time' && signals.findTime.has(hive.hive_id)) {
      bonus += BONUS / 2;
      hit = 'Picks times with a quick vote';
    } else if (b === 'like') {
      const mine = new Map((Array.isArray(profile.interests) ? profile.interests : []).map(i => [norm(i), stripEmoji(String(i)).trim()]));
      const shared = (Array.isArray(hive.tags) ? hive.tags : []).map(t => mine.get(norm(t))).filter(Boolean);
      if (shared.length) {
        bonus += BONUS * Math.min(shared.length, 2) / 2;
        hit = `You both love ${joinAnd(shared.slice(0, 2))}`;
      }
    } else if (b === 'industry' && entry.hiveCategoryKey === 'professional') {
      bonus += entry.factors?.industry === 100 ? BONUS : BONUS / 2;
    }
    if (hit && !reason) reason = hit;
  }
  return { bonus, reason };
}
