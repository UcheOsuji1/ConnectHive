/**
 * Prompt 89 — the site-wide waitlist. Single source of truth for:
 *   - site_settings (waitlist_enabled, next_group_size), cached 30s
 *   - place-in-line math (Priority first, then effective_seq, then joined_seq)
 *   - referral credits and the 3/10/25 reward tiers
 *   - letting people in (one transaction: site_waitlist + users.access_status)
 *
 * Unrelated to the `waitlist` table (category/location queue for Hive
 * matching, used elsewhere) — that table is untouched by this file.
 *
 * credits are never cached on site_waitlist. Every read recomputes
 * COUNT(*) FROM site_referrals WHERE referrer_user_id=$1 AND credited_at IS
 * NOT NULL. That is what lets account purge (site_referrals has two
 * ON DELETE CASCADE user FKs) correctly shrink a live count with zero extra
 * purge-job code — see purgeJob.js's dynamic FK scan, which already picks up
 * both new tables.
 */
import crypto from 'crypto';
import { query, getClient } from '../db/index.js';
import { CATEGORY_SLUGS } from './categoryConfig.js';

// CATEGORY_SLUGS mirrors hivesController's CATEGORY_NAME_MAP on purpose (see
// categoryConfig.js) — importing the controller directly from here closed a
// cycle back through email.js's CATEGORY_SHORT_LABELS import below.
export const CATEGORY_KEYS = Object.keys(CATEGORY_SLUGS); // social, professional, travel, project, event, specialized
export const MEET_PREFS = ['online', 'in_person', 'both'];

// Prompt 95 — early access launch area, by metro.
export const US_STATES = ['AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA',
  'KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND',
  'OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','DC'];
export const REGIONS = ['open', 'california', 'elsewhere', 'unknown'];

// Short display names for the waitlist's "you said you're looking for…" line
// and the admin table — CATEGORY_NAME_MAP's own names ("Social Groups") read
// stiff in a sentence, so this trims them the way the Prompt 89 mockup does.
export const CATEGORY_SHORT_LABELS = {
  social: 'Social', professional: 'Professional', travel: 'Travel',
  project: 'Project Collab', event: 'Event', specialized: 'Specialized',
};

const PRIORITY_CREDITS      = 3;
const SKIP_LINE_CREDITS     = 10;
const FREE_MONTH_CREDITS    = 25;
const MOVE_UP_PER_CREDIT    = 10;

// Alphabet excludes 0/O, 1/I/l — the ambiguous characters the prompt calls out.
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function _randomCode(len = 8) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

// ── site_settings ────────────────────────────────────────────────────────────

const SETTINGS_TTL_MS = 30_000;
let settingsCache = null; // Map<key, value> | null
let settingsCacheAt = 0;

function _clearSettingsCache() {
  settingsCache = null;
}

async function _loadSettings(db = query) {
  if (settingsCache && Date.now() - settingsCacheAt < SETTINGS_TTL_MS) return settingsCache;
  const { rows } = await db('SELECT key, value FROM site_settings');
  settingsCache = new Map(rows.map(r => [r.key, r.value]));
  settingsCacheAt = Date.now();
  return settingsCache;
}

export async function getSetting(key) {
  const settings = await _loadSettings();
  return settings.has(key) ? settings.get(key) : null;
}

export async function setSetting(key, value) {
  await query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value = $2::jsonb, updated_at = NOW()`,
    [key, JSON.stringify(value)],
  );
  _clearSettingsCache();
}

export async function isWaitlistOn() {
  return (await getSetting('waitlist_enabled')) === true;
}

// ── Early access regions (Prompt 95) ────────────────────────────────────────
// The region is NEVER stored — always computed from metro_key/state_code/
// outside_us plus this setting, so adding a metro to open_metros reclassifies
// everyone at once with no data change. Cached 30s via the same settings
// cache as waitlist_enabled/next_group_size.
export async function getOpenMetros() {
  const metros = await getSetting('open_metros');
  return Array.isArray(metros) && metros.length ? metros : ['los-angeles'];
}

// JS version — used by the route/controller layer. hasAnyLocation is
// `Boolean(metroKey || stateCode || outsideUs)`; it (not locationSetAt) is
// what makes a row 'unknown'. A row the one-time backfill matched (metro_key
// set, location_set_at still null because they haven't confirmed the step
// yet) is classified by its matched data immediately — "unknown" means no
// location was ever resolved at all, not merely "not yet confirmed." The
// SQL version below (regionCaseSql) must compute the exact same thing; the
// PGlite check runs both against the same 10 sample rows and asserts they agree.
export function regionOf({ metroKey, stateCode, outsideUs, locationSetAt, hasAnyLocation }, openMetros) {
  void locationSetAt; // accepted for symmetry with the row's columns; not part of the rule above
  if (!hasAnyLocation) return 'unknown';
  if (metroKey && openMetros.includes(metroKey)) return 'open';
  if (!outsideUs && stateCode === 'CA') return 'california';
  return 'elsewhere';
}

// SQL version of regionOf(), as a CASE expression. `idx` is the 1-based
// positional parameter holding the open-metros text[] array; `alias` is the
// site_waitlist table alias in the surrounding query.
export function regionCaseSql(idx, alias = 'sw') {
  return `CASE
    WHEN NOT (${alias}.metro_key IS NOT NULL OR ${alias}.state_code IS NOT NULL OR ${alias}.outside_us) THEN 'unknown'
    WHEN ${alias}.metro_key = ANY($${idx}::text[]) THEN 'open'
    WHEN NOT ${alias}.outside_us AND ${alias}.state_code = 'CA' THEN 'california'
    ELSE 'elsewhere'
  END`;
}

// ── Referral codes ───────────────────────────────────────────────────────────

// referral_codes is THE source for code lookups (Prompt 90) — uniqueness is
// checked against both referral_codes AND the legacy site_waitlist.referral_code
// column (still NOT NULL UNIQUE, still filled, nothing reads it) so the two
// namespaces never collide while any pre-90 code is still live.
// Get-or-create: a user who already has a row just gets its code back, so
// this is safe to call for an existing user (e.g. the /invite page, lazily,
// on first need) as well as a brand-new one (createEntry).
export async function getOrCreateReferralCode(db, userId) {
  const { rows: [existing] } = await db('SELECT code FROM referral_codes WHERE user_id = $1', [userId]);
  if (existing) return existing.code;

  for (let attempt = 0; attempt < 10; attempt++) {
    const code = _randomCode(8);
    const { rows: dup1 } = await db('SELECT 1 FROM referral_codes WHERE code = $1', [code]);
    if (dup1.length) continue;
    const { rows: dup2 } = await db('SELECT 1 FROM site_waitlist WHERE referral_code = $1', [code]);
    if (dup2.length) continue;
    await db(
      `INSERT INTO referral_codes (user_id, code) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING`,
      [userId, code],
    );
    const { rows: [final] } = await db('SELECT code FROM referral_codes WHERE user_id = $1', [userId]);
    return final.code;
  }
  throw new Error('Could not generate a unique referral code after 10 attempts.');
}

// Looks refCode up in referral_codes, ignores a bad/missing code or
// self-referral, and inserts site_referrals. Called on EVERY new account
// that came with a ref — email or Google, waitlist on or off — not just
// ones that also get a site_waitlist row (createEntry calls this instead
// of doing its own insert, so it happens exactly once either way).
export async function recordReferral(client, newUserId, refCode) {
  if (!refCode || !/^[A-Za-z0-9]{8}$/.test(refCode)) return null;

  const { rows: [row] } = await client.query(
    `SELECT user_id FROM referral_codes WHERE code = $1`,
    [refCode],
  );
  if (!row || row.user_id === newUserId) return null;

  await client.query(
    `INSERT INTO site_referrals (referred_user_id, referrer_user_id) VALUES ($1, $2)
     ON CONFLICT (referred_user_id) DO NOTHING`,
    [newUserId, row.user_id],
  );
  return { referrerUserId: row.user_id };
}

// ── createEntry ───────────────────────────────────────────────────────────────

// client is a pg client already inside the caller's transaction (the same one
// that just inserted the new user row). Never throws on a bad/missing refCode
// — an invalid code is ignored silently, per spec.
//
// joinedSeq: set when this person first joined by email only (an
// early_access_leads row claimed in the same transaction — see
// lib/earlyAccess.js). Reusing that number keeps their original place in
// line; without it the column default takes the next number as before.
export async function createEntry(client, userId, { refCode, joinedSeq } = {}) {
  const referralCode = await getOrCreateReferralCode((...a) => client.query(...a), userId);
  const referral = await recordReferral(client, userId, refCode);

  await client.query(
    `INSERT INTO site_waitlist (user_id, referral_code, referred_by, joined_seq)
     VALUES ($1, $2, $3, COALESCE($4::bigint, nextval('site_waitlist_seq')))`,
    [userId, referralCode, referral?.referrerUserId ?? null, joinedSeq ?? null],
  );

  return { referralCode, referrerUserId: referral?.referrerUserId ?? null };
}

// ── Tiers ─────────────────────────────────────────────────────────────────────

async function _liveCredits(db, userId) {
  const { rows } = await db(
    `SELECT COUNT(*)::int AS n FROM site_referrals WHERE referrer_user_id = $1 AND credited_at IS NOT NULL`,
    [userId],
  );
  return rows[0]?.n ?? 0;
}

// Re-checks an inviter's current live credit count against the 10/25 tiers.
// Safe to call any number of times: free_month_earned_at only ever gets set
// once (COALESCE), and letIn no-ops on anyone not currently 'waiting'.
export async function checkReferralTiers(client, userId) {
  const credits = await _liveCredits((...a) => client.query(...a), userId);

  // referral_codes, not site_waitlist — anyone can earn this, waiting or
  // active, and only referral_codes is guaranteed to have a row for both.
  if (credits >= FREE_MONTH_CREDITS) {
    await client.query(
      `UPDATE referral_codes SET free_month_earned_at = COALESCE(free_month_earned_at, NOW())
        WHERE user_id = $1`,
      [userId],
    );
  }

  if (credits >= SKIP_LINE_CREDITS) {
    const { rows } = await client.query(
      `SELECT sw.status, u.email_verified FROM site_waitlist sw
       JOIN users u ON u.user_id = sw.user_id WHERE sw.user_id = $1`,
      [userId],
    );
    if (rows.length && rows[0].status === 'waiting' && rows[0].email_verified) {
      await letIn(client, [userId], { reason: 'referrals_10', batchId: null });
    }
  }

  return { credits };
}

// Credits the inviter of `referredUserId`, if any, and applies their tiers.
// Idempotent: a referral already credited is a no-op.
export async function creditReferral(client, referredUserId) {
  const { rows } = await client.query(
    `SELECT referrer_user_id, credited_at FROM site_referrals WHERE referred_user_id = $1`,
    [referredUserId],
  );
  if (!rows.length || rows[0].credited_at) return null;

  const referrerUserId = rows[0].referrer_user_id;
  await client.query(
    `UPDATE site_referrals SET credited_at = NOW() WHERE referred_user_id = $1`,
    [referredUserId],
  );

  return checkReferralTiers(client, referrerUserId);
}

// ── Place in line ────────────────────────────────────────────────────────────

// One query, one window function — no JS loop over the whole line. Exported
// so the admin queue listing can build on the exact same ordering/credits
// logic instead of a second, driftable copy of it.
//
// Prompt 95: `place` is numbered ONLY within the open region (PARTITION BY
// membership in open_metros) — non-open rows get a NULL place, straight from
// the ROW_NUMBER() CASE below, never a second filtered query. `overall_rank`
// carries the exact same priority/credits/joined_seq ordering across EVERY
// waiting entry regardless of region, so group let-ins into California/
// elsewhere/unknown still respect Priority and move-up credits — nobody's
// invite rewards stop working just because their region isn't open yet.
// `idx` is the 1-based positional parameter for the open-metros text[] array;
// every caller must include that array in its params at that position.
export function rankedCte(idx) {
  const order = `ORDER BY (COALESCE(c.credits, 0) >= ${PRIORITY_CREDITS}) DESC,
                      (sw.joined_seq - ${MOVE_UP_PER_CREDIT} * COALESCE(c.credits, 0)) ASC,
                      sw.joined_seq ASC`;
  return `
  WITH credits_cte AS (
    SELECT referrer_user_id AS user_id, COUNT(*)::int AS credits
      FROM site_referrals WHERE credited_at IS NOT NULL GROUP BY referrer_user_id
  ),
  ranked AS (
    SELECT sw.user_id,
           ${regionCaseSql(idx, 'sw')} AS region,
           CASE WHEN sw.metro_key = ANY($${idx}::text[])
                THEN ROW_NUMBER() OVER (PARTITION BY (sw.metro_key = ANY($${idx}::text[])) ${order})
           END AS place,
           ROW_NUMBER() OVER (${order}) AS overall_rank
      FROM site_waitlist sw
      LEFT JOIN credits_cte c ON c.user_id = sw.user_id
     WHERE sw.status = 'waiting'
  )`;
}
// Kept as a function, not a plain string, now that the ranking depends on
// the (dynamic) open_metros setting — adminWaitlistController.js calls this
// directly rather than interpolating a static constant.
export const PLACE_CTE = rankedCte;

export async function getPlace(userId) {
  const openMetros = await getOpenMetros();
  const { rows } = await query(
    `${rankedCte(2)} SELECT place FROM ranked WHERE user_id = $1`,
    [userId, openMetros],
  );
  return rows[0]?.place ?? null;
}

// ── Reads ─────────────────────────────────────────────────────────────────────

function _tierState(credits, reward) {
  const reached = credits >= reward;
  return { credits: reward, reached, remaining: reached ? 0 : reward - credits };
}

export async function getWaitlistView(userId) {
  const { rows: [entry] } = await query(
    `SELECT sw.status, sw.wants, sw.city, sw.meet_pref, u.email_verified,
            rc.code AS referral_code, rc.show_on_leaderboard, rc.free_month_earned_at,
            sw.metro_key, sw.state_code, sw.outside_us, sw.place_label, sw.location_set_at,
            m.name AS metro_name
       FROM site_waitlist sw JOIN users u ON u.user_id = sw.user_id
       LEFT JOIN referral_codes rc ON rc.user_id = sw.user_id
       LEFT JOIN metros m ON m.metro_key = sw.metro_key
      WHERE sw.user_id = $1`,
    [userId],
  );
  if (!entry) return null;

  const hasAnyLocation = Boolean(entry.metro_key || entry.state_code || entry.outside_us);
  const openMetros = await getOpenMetros();
  const region = regionOf({
    metroKey: entry.metro_key, stateCode: entry.state_code, outsideUs: entry.outside_us,
    locationSetAt: entry.location_set_at, hasAnyLocation,
  }, openMetros);
  const areaName = entry.metro_name || entry.place_label || null;

  const [{ rows: [counts] }, credits, place, settings, { rows: [areaCounts] }, { rows: openMetroRows }] = await Promise.all([
    query(
      `SELECT
         (SELECT COUNT(*)::int FROM site_waitlist WHERE status = 'waiting') AS waiting_count,
         (SELECT COUNT(*)::int FROM site_waitlist WHERE status = 'let_in') AS let_in_count`,
    ),
    _liveCredits(query, userId),
    getPlace(userId),
    (async () => ({
      waitlistEnabled: (await getSetting('waitlist_enabled')) === true,
      nextGroupSize:   await getSetting('next_group_size'),
    }))(),
    query(
      `SELECT COUNT(*)::int AS n FROM site_waitlist
        WHERE status = 'waiting' AND CASE
          WHEN $1::text IS NOT NULL THEN metro_key = $1
          WHEN $3::boolean THEN outside_us = TRUE
          WHEN $2::text IS NOT NULL THEN metro_key IS NULL AND state_code = $2
          ELSE FALSE
        END`,
      [entry.metro_key, entry.state_code, entry.outside_us],
    ),
    query(`SELECT name FROM metros WHERE metro_key = ANY($1) ORDER BY rank ASC NULLS LAST`, [openMetros]),
  ]);

  const leaderboard = await _leaderboard(userId);

  return {
    place,
    region,
    areaName,
    areaWaitingCount: hasAnyLocation ? areaCounts.n : 0,
    openAreaNames: openMetroRows.map(r => r.name),
    needsLocation: entry.location_set_at === null,
    location: {
      metroKey: entry.metro_key, metroName: entry.metro_name,
      stateCode: entry.state_code, outsideUs: entry.outside_us, placeLabel: entry.place_label,
    },
    waitingCount: counts.waiting_count,
    letInCount:   counts.let_in_count,
    nextGroupSize: settings.nextGroupSize,
    referralLink: `${(process.env.CLIENT_URL || '').replace(/\/$/, '')}/join/${entry.referral_code}`,
    referralCode: entry.referral_code,
    credits,
    tiers: {
      priority:  _tierState(credits, PRIORITY_CREDITS),
      skipLine:  _tierState(credits, SKIP_LINE_CREDITS),
      freeMonth: { ...(_tierState(credits, FREE_MONTH_CREDITS)), earned: Boolean(entry.free_month_earned_at) },
    },
    answers: {
      fullName: null, // filled by the route from profiles.full_name
      wants: entry.wants,
      city: entry.city,
      meetPref: entry.meet_pref,
    },
    showOnLeaderboard: entry.show_on_leaderboard,
    emailVerified: entry.email_verified,
    status: entry.status,
    leaderboard,
  };
}

async function _leaderboard(viewerUserId) {
  const { rows } = await query(
    `SELECT sr.referrer_user_id AS user_id, COUNT(*)::int AS week_credits
       FROM site_referrals sr
      WHERE sr.credited_at >= NOW() - INTERVAL '7 days'
      GROUP BY sr.referrer_user_id
      ORDER BY week_credits DESC`,
  );
  if (!rows.length) {
    return { top: [], viewer: null, empty: true };
  }

  const userIds = rows.map(r => r.user_id);
  // referral_codes, not site_waitlist — an active top-inviter (no
  // site_waitlist row at all) still needs to show up here.
  const { rows: people } = await query(
    `SELECT rc.user_id, rc.show_on_leaderboard, p.full_name
       FROM referral_codes rc LEFT JOIN profiles p ON p.user_id = rc.user_id
      WHERE rc.user_id = ANY($1)`,
    [userIds],
  );
  const byId = new Map(people.map(p => [p.user_id, p]));

  const display = (fullName) => {
    if (!fullName) return 'Someone';
    const parts = fullName.trim().split(/\s+/);
    const first = parts[0];
    const lastInitial = parts.length > 1 ? `${parts[parts.length - 1][0]}.` : '';
    return lastInitial ? `${first} ${lastInitial}` : first;
  };

  const ranked = rows.map((r, i) => ({
    userId: r.user_id,
    rank: i + 1,
    credits: r.week_credits,
    name: display(byId.get(r.user_id)?.full_name),
  }));

  const top = ranked.filter(r => byId.get(r.userId)?.show_on_leaderboard !== false).slice(0, 3);
  const viewerRanked = ranked.find(r => r.userId === viewerUserId);
  const viewer = viewerRanked
    ? { ...viewerRanked, name: 'You' }
    : { userId: viewerUserId, rank: null, credits: 0, name: 'You' };

  return { top, viewer, empty: false };
}

export async function getYoureInView(userId) {
  const { rows: [entry] } = await query(
    `SELECT sw.status, sw.let_in_reason, sw.let_in_batch_id, sw.let_in_at, p.full_name
       FROM site_waitlist sw LEFT JOIN profiles p ON p.user_id = sw.user_id
      WHERE sw.user_id = $1`,
    [userId],
  );
  if (!entry || entry.status !== 'let_in') return null;

  const credits = await _liveCredits(query, userId);

  let groupCount = 1;
  if (entry.let_in_batch_id) {
    const { rows: [g] } = await query(
      `SELECT COUNT(*)::int AS n FROM site_waitlist WHERE let_in_batch_id = $1`,
      [entry.let_in_batch_id],
    );
    groupCount = g.n;
  }

  return {
    reason: entry.let_in_reason,
    groupCount,
    letInAt: entry.let_in_at,
    credits,
    firstName: entry.full_name ? entry.full_name.trim().split(/\s+/)[0] : null,
    founderCallUrl: process.env.FOUNDER_CALL_URL || null,
  };
}

// Prompt 90 — the Invite friends page (/invite). Unlike getWaitlistView,
// this works for ANY user with a referral_codes row: waiting or active.
// Lazily creates that row (getOrCreateReferralCode) rather than requiring
// one already exist, since an active user may never have needed a code
// before their first visit to /invite.
export async function getInviteStats(userId) {
  const code = await getOrCreateReferralCode(query, userId);
  const [{ rows: [rc] }, credits, leaderboard] = await Promise.all([
    query('SELECT show_on_leaderboard, free_month_earned_at FROM referral_codes WHERE user_id = $1', [userId]),
    _liveCredits(query, userId),
    _leaderboard(userId),
  ]);

  return {
    referralCode: code,
    referralLink: `${(process.env.CLIENT_URL || '').replace(/\/$/, '')}/join/${code}`,
    credits,
    freeMonth: { ..._tierState(credits, FREE_MONTH_CREDITS), earned: Boolean(rc.free_month_earned_at) },
    showOnLeaderboard: rc.show_on_leaderboard,
    leaderboard,
  };
}

// ── Letting people in ────────────────────────────────────────────────────────

// Transaction: flips site_waitlist.status -> 'let_in' and users.access_status
// -> 'active' together. Skips (does not throw on) anyone not currently
// 'waiting' or not email-verified. Returns the users actually changed, with
// each one's place AT THE MOMENT OF LETTING IN (captured before the UPDATE,
// since once status flips to 'let_in' they drop out of the ranked query).
// requireVerifiedEmail defaults true for every existing caller (group
// batches, manual, the 10-friend tier). A Hive invite sign-up (reason =
// 'hive_invite') hasn't verified anything yet — the whole point is they go
// straight in — so register() passes false there, and only there.
export async function letIn(client, userIds, { reason, batchId, requireVerifiedEmail = true }) {
  if (!userIds.length) return [];

  const { rows: eligible } = await client.query(
    `SELECT sw.user_id FROM site_waitlist sw JOIN users u ON u.user_id = sw.user_id
      WHERE sw.user_id = ANY($1) AND sw.status = 'waiting' AND ($2 = FALSE OR u.email_verified = TRUE)`,
    [userIds, requireVerifiedEmail],
  );
  if (!eligible.length) return [];
  const eligibleIds = eligible.map(r => r.user_id);

  const openMetros = await getOpenMetros();
  const { rows: placed } = await client.query(
    `${rankedCte(2)} SELECT user_id, place FROM ranked WHERE user_id = ANY($1)`,
    [eligibleIds, openMetros],
  );
  const placeByUser = new Map(placed.map(r => [r.user_id, r.place]));

  await client.query(
    `UPDATE site_waitlist SET status = 'let_in', let_in_at = NOW(), let_in_reason = $2,
            let_in_batch_id = $3, updated_at = NOW()
      WHERE user_id = ANY($1)`,
    [eligibleIds, reason, batchId ?? null],
  );
  await client.query(`UPDATE users SET access_status = 'active' WHERE user_id = ANY($1)`, [eligibleIds]);

  return eligibleIds.map(userId => ({ userId, place: placeByUser.get(userId) ?? null }));
}

// Picks from the top of the (filtered) line, in order, up to n verified
// users — skipping (and counting) any unverified rows encountered along the
// way. Returns the candidate userIds plus the skip count; the caller runs
// the actual letIn transaction and the post-commit side effects.
//
// Prompt 95: filters.region defaults to 'open' — the default group let-in
// only ever picks open-region people. 'all' skips the region filter
// entirely. Within the open region, order is r.place (open-only numbering);
// for every other region bucket there is no "place" to sort by, so order
// falls back to r.overall_rank — the same Priority/credits/joined_seq
// formula, just not exposed as a line position. Nobody's invite rewards
// stop mattering just because their region isn't open yet.
export async function letInCandidates(n, filters = {}) {
  const region = filters.region ?? 'open';
  if (region !== 'all' && !REGIONS.includes(region)) throw Object.assign(new Error('Invalid region filter.'), { status: 400 });
  const openMetros = await getOpenMetros();
  const clauses = [`sw.status = 'waiting'`];
  const vals = [openMetros];
  if (region !== 'all') { vals.push(region); clauses.push(`r.region = $${vals.length}`); }
  if (filters.city) { vals.push(`%${filters.city}%`); clauses.push(`sw.city ILIKE $${vals.length}`); }
  if (filters.wants) { vals.push(JSON.stringify(filters.wants)); clauses.push(`sw.wants @> $${vals.length}::jsonb`); }
  if (filters.meet) { vals.push(filters.meet); clauses.push(`sw.meet_pref = $${vals.length}`); }

  const orderCol = region === 'open' ? 'r.place' : 'r.overall_rank';
  const { rows } = await query(
    `${rankedCte(1)}
     SELECT sw.user_id, u.email_verified, r.place
       FROM site_waitlist sw
       JOIN users u ON u.user_id = sw.user_id
       JOIN ranked r ON r.user_id = sw.user_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY ${orderCol} ASC NULLS LAST`,
    vals,
  );

  const chosen = [];
  let skippedUnverified = 0;
  for (const row of rows) {
    if (chosen.length >= n) break;
    if (!row.email_verified) { skippedUnverified++; continue; }
    chosen.push(row.user_id);
  }
  return { userIds: chosen, skippedUnverified };
}

// GET /api/site-status (Prompt 95) — public, no auth, read before login.
// Exported as a plain function (not inlined in index.js) so it's testable
// against the PGlite fixture without booting the whole app.
export async function getSiteStatus() {
  const [earlyAccess, openMetros] = await Promise.all([isWaitlistOn(), getOpenMetros()]);
  const { rows } = await query('SELECT name FROM metros WHERE metro_key = ANY($1) ORDER BY rank ASC NULLS LAST', [openMetros]);
  return { earlyAccess, openAreaNames: rows.map(r => r.name) };
}

// ── Admin: open areas + region counts (Prompt 95) ──────────────────────────

export async function setOpenMetros(metroKeys) {
  if (!Array.isArray(metroKeys) || !metroKeys.length) throw Object.assign(new Error('At least one open area is required.'), { status: 400 });
  const unique = [...new Set(metroKeys)];
  const { rows } = await query('SELECT metro_key FROM metros WHERE metro_key = ANY($1)', [unique]);
  if (rows.length !== unique.length) throw Object.assign(new Error('One or more metro keys do not exist.'), { status: 400 });
  await setSetting('open_metros', unique);
}

export async function getRegionCounts() {
  const openMetros = await getOpenMetros();
  const { rows } = await query(
    `SELECT ${regionCaseSql(1, 'sw')} AS region, COUNT(*)::int AS n
       FROM site_waitlist sw WHERE sw.status = 'waiting' GROUP BY 1`,
    [openMetros],
  );
  const counts = { open: 0, california: 0, elsewhere: 0, unknown: 0 };
  for (const r of rows) counts[r.region] = r.n;
  return counts;
}

// The 10 areas (outside the open region) with the most people waiting —
// the data for choosing the next city. Grouped by metro_key when resolved,
// else by state_code (US, no recognized metro), else individually by the
// free-text place_label (outside the US).
export async function getTopAreas() {
  const openMetros = await getOpenMetros();
  const { rows } = await query(
    `SELECT sw.metro_key, sw.state_code, COALESCE(m.name, sw.state_code, sw.place_label) AS area_name,
            COUNT(*)::int AS n
       FROM site_waitlist sw LEFT JOIN metros m ON m.metro_key = sw.metro_key
      WHERE sw.status = 'waiting' AND NOT (sw.metro_key = ANY($1::text[]))
        AND (sw.metro_key IS NOT NULL OR sw.state_code IS NOT NULL OR sw.outside_us)
      GROUP BY sw.metro_key, sw.state_code, COALESCE(m.name, sw.state_code, sw.place_label)
      ORDER BY n DESC LIMIT 10`,
    [openMetros],
  );
  return rows.map(r => ({ areaName: r.area_name, metroKey: r.metro_key, stateCode: r.state_code, count: r.n }));
}

export async function letInNext(n, filters = {}) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { userIds, skippedUnverified } = await letInCandidates(n, filters);
    const batchId = crypto.randomUUID();
    const changed = await letIn(client, userIds, { reason: 'group', batchId });
    await client.query('COMMIT');
    return { changed, skippedUnverified, batchId };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
