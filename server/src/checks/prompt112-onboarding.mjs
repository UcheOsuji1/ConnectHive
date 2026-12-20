// node --import ./src/checks/prompt71b-isolated.mjs src/checks/prompt112-onboarding.mjs
//
// Prompt 112 — onboarding v2 follow-ups. Isolated PGlite fixture only; no
// production access.
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'prompt112-fixture-secret-not-for-deployment';
process.env.SITE_ADMIN_EMAILS = 'admin@p112.invalid';

assert.equal(process.env.P71B_ISOLATED, '1', 'Run using the isolated preload; production writes are forbidden.');
const log = console.log;
console.log = (...args) => { if (!String(args[0]).startsWith('[db]')) log(...args); };
let checks = 0;
function check(ok, name) { assert.ok(ok, name); checks++; log(`PASS ${name}`); }

const { pool } = await import('../db/index.js');
const { getJourney, putState } = await import('../controllers/appOnboardingController.js');
const steps = await import('../controllers/appOnboardingStepsController.js');

async function call(handler, userId, body = {}, params = {}, query = {}) {
  let status = 200, data;
  const res = { status(n) { status = n; return this; }, json(value) { data = value; return this; } };
  await handler({ userId, body, params, query }, res);
  return { status, data };
}
async function seedUser(name, { accessStatus = 'active', excludeFromStats = false, email } = {}) {
  const { rows: [u] } = await pool.query(
    `INSERT INTO users (email, password_hash, access_status, exclude_from_stats) VALUES ($1, NULL, $2, $3) RETURNING user_id`,
    [email ?? `${name}@p112.invalid`, accessStatus, excludeFromStats],
  );
  return u.user_id;
}

// ── §1 GET /identity: read-only, purposes fallback ───────────────────────
{
  const ann = await seedUser('ann');
  await pool.query(`INSERT INTO profiles (user_id, full_name, connection_purposes) VALUES ($1, 'Ann', '["professional","travel","nope"]'::jsonb)`, [ann]);
  const none = await call(steps.getIdentity, ann);
  const { rows: [{ n }] } = await pool.query('SELECT COUNT(*)::int AS n FROM app_onboarding_journeys WHERE user_id = $1', [ann]);
  check(none.status === 200 && none.data.identity === null && n === 0,
    'GET /identity without a journey: identity null, and no journey is created');
  check(JSON.stringify(none.data.purposes) === JSON.stringify(['career', 'travel']),
    'purposes fall back to connection_purposes mapped back to purpose ids (unknown keys dropped)');
  await call(getJourney, ann);
  await call(putState, ann, { purposes: ['friends', 'passions'] });
  await pool.query(`UPDATE app_onboarding_journeys SET identity_primary = 'social_connector', identity_secondary = 'passionate_pursuer' WHERE user_id = $1`, [ann]);
  const got = await call(steps.getIdentity, ann);
  check(got.data.identity.primary === 'social_connector' && got.data.identity.secondary === 'passionate_pursuer'
    && JSON.stringify(got.data.purposes) === JSON.stringify(['friends', 'passions']),
    'with a journey: its identity and its purposes');
}

// ── §2 founder-dashboard numbers and unmet demand ────────────────────────
{
  const { computeOnboardingStats, cohort, share } = await import('../lib/onboardingStats.js');
  check(cohort(4) === null && cohort(0) === null && cohort(5) === 5 && share(4, 100) === null && share(5, 4) === null && share(5, 10) === 50,
    'cohort/share: under 5 is suppressed, both sides of a share must be 5+');

  await pool.query('DELETE FROM app_onboarding_journeys'); // start this fixture clean
  // Six counted journeys, plus four that must never be counted.
  const mk = async (name, opts, row) => {
    const id = await seedUser(name, opts);
    await pool.query(
      `INSERT INTO app_onboarding_journeys (user_id, status, current_screen, purposes, started_at, last_seen_at, completed_at, rec_count, plan_choice, alert_opt_in, hive_draft, is_preview)
       VALUES ($1, $2, $3, $4::jsonb, NOW() - INTERVAL '10 days', NOW() - $5::interval, $6, $7, $8, $9, $10::jsonb, $11)`,
      [id, row.status ?? 'active', row.screen ?? 'discover', JSON.stringify(row.purposes ?? ['friends']), row.seen ?? '1 minute',
        row.completedAt ?? null, row.rec ?? null, row.plan ?? null, row.alert ?? false, row.draft ? JSON.stringify({ name: 'D' }) : null, row.preview ?? false],
    );
    return id;
  };
  const counted = [];
  counted.push(await mk('s1', {}, { purposes: ['friends', 'travel'], seen: '5 minutes', rec: 0, alert: true }));
  counted.push(await mk('s2', {}, { purposes: ['friends', 'travel'], seen: '2 hours', rec: 0, alert: true }));
  counted.push(await mk('s3', {}, { purposes: ['friends', 'travel'], seen: '3 days', screen: 'essentials', rec: 0, alert: true }));
  counted.push(await mk('s4', {}, { purposes: ['friends', 'travel'], seen: '10 days', screen: 'essentials', rec: 2, alert: true, draft: true }));
  counted.push(await mk('s5', {}, { purposes: ['friends', 'travel'], status: 'completed', screen: 'welcome_final', completedAt: new Date(), rec: 3, plan: 'free', alert: true }));
  counted.push(await mk('s6', {}, { purposes: ['friends', 'career'], status: 'completed', screen: 'welcome_final', completedAt: new Date(), rec: 1, plan: 'free' }));
  const ex = await mk('ex', { excludeFromStats: true }, { purposes: ['travel'], alert: true });
  await mk('adm', { email: 'admin@p112.invalid' }, { purposes: ['travel'] });
  await mk('alias', { email: 'admin+t1@p112.invalid' }, { purposes: ['travel'] });
  await mk('pre', {}, { purposes: ['travel'], preview: true });
  for (const u of [...counted.slice(0, 5), ex]) {
    await pool.query(`INSERT INTO community_alerts (user_id, category_key, metro_key) VALUES ($1, 'travel', 'los-angeles')`, [u]);
  }
  await pool.query('ALTER TABLE hives DISABLE TRIGGER billing_hive_creation_limit');
  const { rows: [cat] } = await pool.query(`SELECT category_id FROM categories WHERE category_name = 'Travel Buddies'`);
  await pool.query(`INSERT INTO hives (creator_user_id, category_id, hive_name, location, location_type, metro_key, discoverable, max_members, cadence)
                    VALUES ($1, $2, 'LA Trips', 'Los Angeles, CA', 'in-person', 'los-angeles', TRUE, 20, 'Weekly')`, [counted[5], cat.category_id]);

  const st = await computeOnboardingStats();
  check(st.started === 6, 'started counts 6: preview, admin, +alias and exclude_from_stats journeys are left out');
  check(st.completed === null && st.completionRate === null && st.medianMsToComplete === null,
    'completed (2) is under 5 -> "fewer than 5"; its rate and median are suppressed too');
  check(st.activeNow === null && st.paused === null && st.incomplete === null && st.abandoned === null,
    'each recency bucket (1 each) is under 5 -> suppressed');
  check(st.dropOff.length === 1 && st.dropOff[0].screen === 'essentials' && st.dropOff[0].count === null,
    'drop-off groups incomplete + abandoned by current_screen (and suppresses 2)');
  const p = Object.fromEntries(st.purposes.map(x => [x.id, x]));
  check(p.friends.count === 6 && p.friends.share === 100 && p.travel.count === 5 && p.travel.share === 83 && p.career.count === null,
    'purposes: share of journeys picking each; career (1) suppressed');
  check(st.alertOptIns === 5 && st.draftsSaved === null && st.planChoice.free === null && st.recommendations.noMatch === null
    && st.recommendations.coverage === null,
    'alert opt-ins 5; drafts, plan choice, no-match and coverage suppressed under 5');
  const la = st.unmetDemand.find(r => r.area !== 'Online' && r.category === 'Travel Buddies');
  check(la && la.alerts === 5 && la.hives === 1 && st.unmetDemand[0] === la,
    'unmet demand: LA x Travel has 5 active alerts (the excluded account\'s is not counted), 1 open Hive, sorted first');
  check(!JSON.stringify(st).includes('p112.invalid'), 'no email in the stats payload');
}

// ── §4 Hive alerts list/delete: own only ─────────────────────────────────
{
  const owner = await seedUser('al1');
  const other = await seedUser('al2');
  await call(getJourney, owner);
  await pool.query('UPDATE app_onboarding_journeys SET alert_opt_in = TRUE WHERE user_id = $1', [owner]);
  const { rows: mine } = await pool.query(
    `INSERT INTO community_alerts (user_id, category_key, metro_key) VALUES ($1, 'travel', 'los-angeles'), ($1, 'social', NULL) RETURNING alert_id`, [owner]);
  const { rows: [theirs] } = await pool.query(
    `INSERT INTO community_alerts (user_id, category_key, metro_key) VALUES ($1, 'travel', 'los-angeles') RETURNING alert_id`, [other]);
  const list = await call(steps.listAlerts, owner);
  check(list.status === 200 && list.data.alerts.length === 2
    && list.data.alerts.some(a => a.category === 'Travel Buddies' && a.area !== 'Online')
    && list.data.alerts.some(a => a.category === 'Social Groups' && a.area === 'Online')
    && !list.data.alerts.some(a => a.id === theirs.alert_id),
    'GET /alerts lists only my alerts, with category label and area (NULL metro = Online)');
  const steal = await call(steps.deleteAlert, owner, {}, { alertId: theirs.alert_id });
  const bad = await call(steps.deleteAlert, owner, {}, { alertId: 'not-a-uuid' });
  const { rows: [{ n }] } = await pool.query('SELECT COUNT(*)::int AS n FROM community_alerts WHERE alert_id = $1', [theirs.alert_id]);
  check(steal.status === 404 && bad.status === 404 && n === 1, "DELETE someone else's alert (or a malformed id) is a 404 and deletes nothing");
  const first = await call(steps.deleteAlert, owner, {}, { alertId: mine[0].alert_id });
  const { rows: [j1] } = await pool.query('SELECT alert_opt_in FROM app_onboarding_journeys WHERE user_id = $1', [owner]);
  check(first.status === 200 && first.data.remaining === 1 && j1.alert_opt_in === true, 'removing one of two keeps alert_opt_in on');
  const last = await call(steps.deleteAlert, owner, {}, { alertId: mine[1].alert_id });
  const { rows: [j2] } = await pool.query('SELECT alert_opt_in FROM app_onboarding_journeys WHERE user_id = $1', [owner]);
  check(last.status === 200 && last.data.remaining === 0 && j2.alert_opt_in === false, 'removing the last alert turns alert_opt_in off');
  check((await call(steps.listAlerts, owner)).data.alerts.length === 0, 'the list is then empty');
}

// ── §6 sweep: one-time backfill, paid Hives, never old Hives, never throws ─
{
  const { runCommunityAlertSweep } = await import('../jobs/communityAlertJob.js');
  const { notifyCommunityAlerts } = await import('../lib/communityAlerts.js');
  await pool.query('ALTER TABLE hives DISABLE TRIGGER billing_hive_creation_limit');
  const owner = await seedUser('sw-owner');
  const fan = await seedUser('sw-fan');
  const { rows: [cat] } = await pool.query(`SELECT category_id FROM categories WHERE category_name = 'Travel Buddies'`);
  const mkHive = async (name, extra = '') => (await pool.query(
    `INSERT INTO hives (creator_user_id, category_id, hive_name, location, location_type, metro_key, discoverable, max_members, cadence)
     VALUES ($1, $2, $3, 'Los Angeles, CA', 'in-person', 'los-angeles', TRUE, 20, 'Weekly') RETURNING hive_id`,
    [owner, cat.category_id, name])).rows[0].hive_id;
  const firedAt = async id => (await pool.query('SELECT alerts_fired_at FROM hives WHERE hive_id = $1', [id])).rows[0].alerts_fired_at;

  // Every Hive existing before the first sweep is "old" (fixtures above too).
  const old = await mkHive('Old Trips');
  await pool.query(`UPDATE hives SET updated_at = NOW() WHERE hive_id = $1`, [old]); // recently updated, still old
  const calls = [];
  const spy = async id => { calls.push(id); return notifyCommunityAlerts(id); };
  const first = await runCommunityAlertSweep({ notify: spy });
  const { rows: [{ v }] } = await pool.query(`SELECT value AS v FROM site_settings WHERE key = 'community_alerts_backfilled'`);
  const { rows: [{ unstamped }] } = await pool.query('SELECT COUNT(*)::int AS unstamped FROM hives WHERE alerts_fired_at IS NULL');
  check(first.backfilled >= 1 && v === true && unstamped === 0 && (await firedAt(old)) && !calls.includes(old),
    'first sweep: the backfill stamps every existing Hive (incl. a recently updated one) and sets the guard setting');
  const second = await runCommunityAlertSweep({ notify: spy });
  check(second.backfilled === null && second.checked === 0, 'the backfill runs once; a second sweep has nothing to do');

  // A new paid-style Hive: pending publication, then published by "billing".
  await pool.query(`INSERT INTO community_alerts (user_id, category_key, metro_key) VALUES ($1, 'travel', 'los-angeles')`, [fan]);
  const paid = await mkHive('Paid Trips');
  await pool.query(`INSERT INTO hive_monetization (hive_id, owner_id, state, monthly_price_cents, benefits, description, cancellation_policy)
                    VALUES ($1, $2, 'pending_approval', 1200, 'Trips', 'Paid travel crew', 'Cancel anytime')`, [paid, owner]);
  calls.length = 0;
  await runCommunityAlertSweep({ notify: spy });
  check(!calls.includes(paid) && !(await firedAt(paid)), 'a paid Hive waiting to publish is not alerted or stamped');
  await pool.query(`UPDATE hive_monetization SET state = 'active', approved_revision = 1, updated_at = NOW() WHERE hive_id = $1`, [paid]);
  const pub = await runCommunityAlertSweep({ notify: spy });
  const { rows: notes } = await pool.query(`SELECT title, body FROM notifications WHERE user_id = $1 AND type = 'community_alert'`, [fan]);
  check(pub.checked === 1 && calls.includes(paid) && notes.length === 1 && notes[0].body === 'Paid Trips' && (await firedAt(paid)),
    'once published, the sweep alerts the paid Hive and stamps it');
  calls.length = 0;
  await runCommunityAlertSweep({ notify: spy });
  const { rows: notes2 } = await pool.query(`SELECT 1 FROM notifications WHERE user_id = $1 AND type = 'community_alert'`, [fan]);
  check(!calls.includes(paid) && notes2.length === 1, 'the next sweep leaves it alone: alerted once');

  // A throwing notifier: logged, counted, never thrown; the Hive is retried.
  const boom = await mkHive('Boom Trips');
  const errLog = console.error; const logged = [];
  console.error = (...a) => logged.push(a.map(String).join(' '));
  let threw = false, res;
  try { res = await runCommunityAlertSweep({ notify: async () => { throw new Error('boom'); } }); } catch { threw = true; }
  console.error = errLog;
  check(!threw && res.failed === 1 && logged.some(l => l.includes(boom)) && !(await firedAt(boom)),
    'a throwing notifier: the sweep doesn\'t throw, logs the Hive id, and leaves it for the next run');
  await runCommunityAlertSweep();
  check(Boolean(await firedAt(boom)), 'the next sweep picks it up');
}

// ── §7 Find Your Hive ?cat= mapping ──────────────────────────────────────
{
  const { categoryKeyFromParam, CATEGORY_PARAM_TO_KEY } = await import('../../../client/src/lib/findHiveCategory.js');
  const { HIVE_CATEGORY_BY_PURPOSE, HIVE_CATEGORY_LABELS } = await import('../lib/appOnboardingDiscover.js');
  const expected = { social: 'social', professional: 'professional', travel: 'travel', project: 'project',
    events: 'event', event: 'event', specialized: 'specialized' };
  check(Object.entries(expected).every(([param, key]) => categoryKeyFromParam(param) === key),
    '?cat maps every key: social, professional, travel, project, events/event, specialized');
  check(categoryKeyFromParam('TRAVEL') === 'travel' && categoryKeyFromParam(' travel ') === 'travel',
    '?cat is case- and space-tolerant');
  check(['', 'nope', 'constructor', '__proto__', 'projects', null, undefined].every(v => categoryKeyFromParam(v) === null),
    'unknown ?cat values are ignored');
  check(Object.values(HIVE_CATEGORY_BY_PURPOSE).every(k => categoryKeyFromParam(k) === k)
    && Object.keys(HIVE_CATEGORY_LABELS).every(k => CATEGORY_PARAM_TO_KEY[k] === k),
    "every key screen 09's \"Related communities\" can link with is understood");
}

console.log(`\n${checks} checks passed.`);
await pool.end?.();
