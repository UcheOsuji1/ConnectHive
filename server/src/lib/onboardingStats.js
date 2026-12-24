// Prompt 111 §10.2 / Prompt 112 §2 — the founder dashboard's onboarding
// numbers and the unmet-demand table (Community Demand Intelligence).
//
// Population: every onboarding journey except preview journeys and anyone
// isPrivilegedTester() matches (site admins, +aliases of admin emails,
// exclude_from_stats accounts). Any cohort under 5 is returned as null and
// shown as "fewer than 5"; a share is returned only when both its cohort and
// its base are at least 5.
import { query } from '../db/index.js';
import { isPrivilegedTester } from './appOnboardingAccess.js';
import { PURPOSES, QUESTIONS } from './appOnboarding.js';
import { HIVE_CATEGORY_LABELS, hiveCategoryKeysFor } from './appOnboardingDiscover.js';
import { CATEGORY_KEY_FOR_NAME } from '../controllers/hivesController.js';
import { buildChecklist, loadUserArea } from '../controllers/appOnboardingStepsController.js';

export const MIN_COHORT = 5;
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

export function cohort(n) { return n >= MIN_COHORT ? n : null; }
export function share(n, base) {
  return n >= MIN_COHORT && base >= MIN_COHORT ? Math.round((n / base) * 100) : null;
}
function median(values) {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2);
}

// Journeys counted in the stats, with the fields every number needs.
export async function loadCountedJourneys() {
  const { rows } = await query(
    `SELECT j.*, u.email, u.exclude_from_stats AS "excludeFromStats"
       FROM app_onboarding_journeys j JOIN users u ON u.user_id = j.user_id
      WHERE j.is_preview = FALSE`,
  );
  return rows.filter(r => !isPrivilegedTester({ email: r.email, excludeFromStats: r.excludeFromStats }));
}

export async function computeOnboardingStats(now = Date.now()) {
  const journeys = await loadCountedJourneys();
  const started = journeys.length;
  const completed = journeys.filter(j => j.status === 'completed');
  const open = journeys.filter(j => j.status !== 'completed');
  const age = j => now - new Date(j.last_seen_at).getTime();

  const activeNow = open.filter(j => age(j) <= 30 * MIN);
  const paused = open.filter(j => age(j) > 30 * MIN && age(j) <= DAY);
  const incomplete = open.filter(j => age(j) > DAY && age(j) <= 7 * DAY);
  const abandoned = open.filter(j => age(j) > 7 * DAY);

  // Drop-off: where incomplete and abandoned journeys stopped.
  const stopped = {};
  for (const j of [...incomplete, ...abandoned]) stopped[j.current_screen] = (stopped[j.current_screen] ?? 0) + 1;
  const dropOff = Object.entries(stopped)
    .sort((a, b) => b[1] - a[1])
    .map(([screen, n]) => ({ screen, count: cohort(n) }));

  const purposes = PURPOSES.map(p => {
    const n = journeys.filter(j => (j.purposes ?? []).includes(p.id)).length;
    return { id: p.id, label: p.label, count: cohort(n), share: share(n, started) };
  });

  const ids = journeys.map(j => j.user_id);
  const { rows: l1 } = ids.length
    ? await query(`SELECT answer FROM app_onboarding_responses WHERE question_id = 'L1' AND skipped = FALSE AND user_id = ANY($1::uuid[])`, [ids])
    : { rows: [] };
  const lifeChapter = QUESTIONS.L1.options.map(o => {
    const n = l1.filter(r => Array.isArray(r.answer) && r.answer.includes(o.id)).length;
    return { id: o.id, label: o.label, count: cohort(n) };
  });

  // Prompt 120: B1 is private, so only per-option counts leave here, each
  // under the same fewer-than-5 rule as everything else.
  const { rows: b1 } = ids.length
    ? await query(`SELECT answer FROM app_onboarding_responses WHERE question_id = 'B1' AND skipped = FALSE AND user_id = ANY($1::uuid[])`, [ids])
    : { rows: [] };
  const blockers = QUESTIONS.B1.options.map(o => {
    const n = b1.filter(r => Array.isArray(r.answer) && r.answer.includes(o.id)).length;
    return { id: o.id, label: o.label, count: cohort(n) };
  });

  const recSeen = journeys.filter(j => j.rec_count != null);
  const withRecs = recSeen.filter(j => j.rec_count >= 1).length;
  const noMatch = recSeen.filter(j => j.rec_count === 0).length;

  // Checklist completion among completed journeys, from the same real-data
  // computation the homepage module uses.
  const itemTotals = {};
  for (const j of completed) {
    for (const item of await buildChecklist(j.user_id, j)) {
      const t = itemTotals[item.key] ?? (itemTotals[item.key] = { label: item.label, eligible: 0, done: 0 });
      t.eligible += 1;
      if (item.done) t.done += 1;
    }
  }
  const checklist = Object.entries(itemTotals).map(([key, t]) => ({
    key, label: t.label, done: cohort(t.done), share: share(t.done, t.eligible),
  }));

  const durations = completed
    .filter(j => j.completed_at)
    .map(j => new Date(j.completed_at) - new Date(j.started_at));

  return {
    minCohort: MIN_COHORT,
    started: cohort(started),
    completed: cohort(completed.length),
    completionRate: share(completed.length, started),
    medianMsToComplete: durations.length >= MIN_COHORT ? median(durations) : null,
    activeNow: cohort(activeNow.length),
    paused: cohort(paused.length),
    incomplete: cohort(incomplete.length),
    abandoned: cohort(abandoned.length),
    dropOff,
    purposes,
    lifeChapter,
    blockers,
    planChoice: {
      free: cohort(journeys.filter(j => j.plan_choice === 'free').length),
      plusCheckout: cohort(journeys.filter(j => j.plan_choice === 'plus_checkout').length),
    },
    recommendations: { coverage: share(withRecs, recSeen.length), noMatch: cohort(noMatch) },
    alertOptIns: cohort(journeys.filter(j => j.alert_opt_in).length),
    draftsSaved: cohort(journeys.filter(j => j.hive_draft != null).length),
    checklist,
    unmetDemand: await computeUnmetDemand(journeys),
  };
}

// Metro × category: active (un-notified) alerts plus no-match journeys that
// picked the category, next to the open discoverable Hives there. Sorted by
// demand. NULL metro = online.
export async function computeUnmetDemand(journeys) {
  const counted = new Set(journeys.map(j => j.user_id));
  const rows = new Map();
  const row = (metroKey, categoryKey) => {
    const k = `${metroKey ?? ''}|${categoryKey}`;
    if (!rows.has(k)) rows.set(k, { metroKey: metroKey ?? null, categoryKey, alerts: 0, noMatch: 0, hives: 0 });
    return rows.get(k);
  };

  const { rows: alerts } = await query(
    `SELECT user_id, category_key, metro_key FROM community_alerts WHERE notified_at IS NULL`,
  );
  for (const a of alerts) if (counted.has(a.user_id)) row(a.metro_key, a.category_key).alerts += 1;

  for (const j of journeys.filter(x => x.rec_count === 0)) {
    const { rows: [profile] } = await query('SELECT location FROM profiles WHERE user_id = $1', [j.user_id]);
    const area = await loadUserArea(j.user_id, profile ?? {});
    for (const key of hiveCategoryKeysFor(j.purposes ?? [])) row(area.onlineOnly ? null : area.metroKey, key).noMatch += 1;
  }
  if (!rows.size) return [];

  const { rows: hives } = await query(
    `SELECT h.metro_key, h.location_type, c.category_name
       FROM hives h LEFT JOIN categories c ON c.category_id = h.category_id
      WHERE h.discoverable = TRUE AND h.hive_status = 'active'
        AND NOT EXISTS (SELECT 1 FROM hive_monetization pm WHERE pm.hive_id = h.hive_id AND pm.state <> 'active')`,
  );
  for (const h of hives) {
    const key = CATEGORY_KEY_FOR_NAME[h.category_name];
    const metro = h.location_type === 'online' ? null : h.metro_key;
    const k = `${metro ?? ''}|${key}`;
    if (key && rows.has(k)) rows.get(k).hives += 1;
  }

  const { rows: metros } = await query('SELECT metro_key, name FROM metros');
  const metroName = Object.fromEntries(metros.map(m => [m.metro_key, m.name]));
  return [...rows.values()]
    .map(r => ({ ...r, demand: r.alerts + r.noMatch }))
    .sort((a, b) => (b.demand - a.demand) || (a.hives - b.hives))
    .map(r => ({
      area: r.metroKey ? (metroName[r.metroKey] ?? r.metroKey) : 'Online',
      category: HIVE_CATEGORY_LABELS[r.categoryKey] ?? r.categoryKey,
      demand: cohort(r.demand),
      alerts: cohort(r.alerts),
      noMatch: cohort(r.noMatch),
      hives: r.hives,
    }));
}
