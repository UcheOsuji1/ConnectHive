// Founder dashboard (Prompt 91) — visitors, sign-ups/sign-ins, the waitlist,
// where people and Hives are, and "is it working?" health measures. Every
// number and list here excludes site admins, FUNNEL_EXCLUDE_EMAILS and any
// exclude_from_stats account — see lib/statsExclude.js, shared with
// /admin/funnel so the two pages never disagree.
import { query } from '../db/index.js';
import { excludedEmails } from '../lib/statsExclude.js';
import { getVisitorData, rangeBounds } from '../lib/posthogQuery.js';
import { resolveMetro } from '../lib/metros.js';
import { PLACE_CTE } from '../lib/siteWaitlist.js';

const PAGE_SIZE = 50;
const METRO_CACHE_MS = 24 * 3600 * 1000;
const metroCache = new Map(); // normalized location text -> { at, metroKey }

async function metroForLocation(text) {
  if (!text) return null;
  const key = text.trim().toLowerCase();
  const cached = metroCache.get(key);
  if (cached && Date.now() - cached.at < METRO_CACHE_MS) return cached.metroKey;
  // DB-only lookup against the pre-seeded metros/metro_places reference
  // tables — never the live geocoder.
  const metroKey = await resolveMetro(text).catch(() => null);
  metroCache.set(key, { at: Date.now(), metroKey });
  return metroKey;
}

function rangeParam(req) {
  const r = req.query.range;
  return ['today', '7d', '30d', 'all'].includes(r) ? r : '30d';
}

async function getExcludedCount() {
  const { rows: [row] } = await query(`SELECT COUNT(*)::int AS n FROM users WHERE exclude_from_stats = TRUE`);
  return row.n;
}

// ── GET /admin/dashboard?range= ──────────────────────────────────────────────
export async function getDashboard(req, res) {
  try {
    const range = rangeParam(req);
    const { from, to } = rangeBounds(range);
    const excluded = excludedEmails();

    const [
      visitors,
      excludedCount,
      { rows: [headlineRows] },
      { rows: letInBreakdownRows },
      { rows: [hiveTile] },
      { rows: categoryRows },
      { rows: newestHives },
      { rows: [starter] },
      { rows: whereRows },
      { rows: [onlineHives] },
      { rows: [noCityGiven] },
      { rows: [sharing] },
      { rows: [activation] },
      { rows: [cameBack] },
      { rows: [foundPeople] },
    ] = await Promise.all([
      getVisitorData(range),
      getExcludedCount(),
      query(
        `SELECT
           (SELECT COUNT(*)::int FROM users
             WHERE created_at BETWEEN $1 AND $2 AND exclude_from_stats = FALSE
               AND NOT (lower(email) = ANY($3::text[]))) AS signed_up,
           (SELECT COUNT(DISTINCT uad.user_id)::int FROM user_active_days uad
              JOIN users u ON u.user_id = uad.user_id
             WHERE uad.day BETWEEN ($1::timestamptz AT TIME ZONE 'America/Los_Angeles')::date AND ($2::timestamptz AT TIME ZONE 'America/Los_Angeles')::date AND u.exclude_from_stats = FALSE
               AND NOT (lower(u.email) = ANY($3::text[]))) AS signed_in,
           (SELECT COUNT(*)::int FROM site_waitlist sw JOIN users u ON u.user_id = sw.user_id
             WHERE sw.status = 'waiting' AND u.exclude_from_stats = FALSE
               AND NOT (lower(u.email) = ANY($3::text[]))) AS waiting,
           (SELECT COUNT(*)::int FROM site_waitlist sw JOIN users u ON u.user_id = sw.user_id
             WHERE sw.status = 'let_in' AND sw.let_in_at BETWEEN $1 AND $2
               AND u.exclude_from_stats = FALSE AND NOT (lower(u.email) = ANY($3::text[]))) AS let_in`,
        [from.toISOString(), to.toISOString(), excluded],
      ),
      query(
        `SELECT sw.let_in_reason, COUNT(*)::int AS n
           FROM site_waitlist sw JOIN users u ON u.user_id = sw.user_id
          WHERE sw.status = 'let_in' AND sw.let_in_at BETWEEN $1 AND $2
            AND u.exclude_from_stats = FALSE AND NOT (lower(u.email) = ANY($3::text[]))
          GROUP BY sw.let_in_reason`,
        [from.toISOString(), to.toISOString(), excluded],
      ),
      query(
        `SELECT
           (SELECT COUNT(*)::int FROM hives h
             WHERE h.hive_status = 'active' AND h.deleted_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM users ux WHERE ux.user_id = h.creator_user_id AND ux.exclude_from_stats)) AS active,
           (SELECT COUNT(*)::int FROM hives h
             WHERE h.hive_status = 'active' AND h.deleted_at IS NULL AND h.created_at BETWEEN $1 AND $2
               AND NOT EXISTS (SELECT 1 FROM users ux WHERE ux.user_id = h.creator_user_id AND ux.exclude_from_stats)) AS new`,
        [from.toISOString(), to.toISOString()],
      ),
      query(
        `SELECT c.category_name AS name, COUNT(*)::int AS n
           FROM hives h LEFT JOIN categories c ON c.category_id = h.category_id
          WHERE h.hive_status = 'active' AND h.deleted_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM users ux WHERE ux.user_id = h.creator_user_id AND ux.exclude_from_stats)
          GROUP BY c.category_name ORDER BY n DESC`,
      ),
      query(
        `SELECT h.hive_id, h.hive_name, h.location, h.created_at,
                (SELECT COUNT(*)::int FROM hive_members hm JOIN users u2 ON u2.user_id = hm.user_id
                  WHERE hm.hive_id = h.hive_id AND hm.membership_status = 'active' AND u2.is_system = FALSE) AS members
           FROM hives h
          WHERE h.hive_status = 'active' AND h.deleted_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM users ux WHERE ux.user_id = h.creator_user_id AND ux.exclude_from_stats)
          ORDER BY h.created_at DESC LIMIT 5`,
      ),
      query(
        `SELECT COUNT(*)::int AS n FROM hives h
          WHERE h.hive_status = 'active' AND h.deleted_at IS NULL
            AND EXISTS (SELECT 1 FROM users ux WHERE ux.user_id = h.creator_user_id AND ux.exclude_from_stats)`,
      ),
      // People per free-text location, bucketed below by metro.
      query(
        `SELECT COALESCE(p.location, sw.city) AS loc, COUNT(*)::int AS people,
                COUNT(*) FILTER (WHERE sw.status = 'waiting')::int AS waiting
           FROM users u
           LEFT JOIN profiles p ON p.user_id = u.user_id
           LEFT JOIN site_waitlist sw ON sw.user_id = u.user_id
          WHERE u.exclude_from_stats = FALSE AND NOT (lower(u.email) = ANY($1::text[]))
          GROUP BY loc`,
        [excluded],
      ),
      query(
        `SELECT COUNT(*)::int AS n FROM hives h
          WHERE h.hive_status = 'active' AND h.deleted_at IS NULL AND h.location_type = 'online'
            AND NOT EXISTS (SELECT 1 FROM users ux WHERE ux.user_id = h.creator_user_id AND ux.exclude_from_stats)`,
      ),
      query(
        `SELECT COUNT(*)::int AS n FROM users u
           LEFT JOIN profiles p ON p.user_id = u.user_id
           LEFT JOIN site_waitlist sw ON sw.user_id = u.user_id
          WHERE u.exclude_from_stats = FALSE AND NOT (lower(u.email) = ANY($1::text[]))
            AND COALESCE(p.location, sw.city) IS NULL`,
        [excluded],
      ),
      // Sharing — % of signups in range with >=1 credited friend.
      query(
        `WITH cohort AS (
           SELECT user_id FROM users
            WHERE created_at BETWEEN $1 AND $2 AND exclude_from_stats = FALSE
              AND NOT (lower(email) = ANY($3::text[]))
         )
         SELECT COUNT(*)::int AS denom,
                COUNT(*) FILTER (WHERE EXISTS (
                  SELECT 1 FROM site_referrals sr WHERE sr.referrer_user_id = cohort.user_id AND sr.credited_at IS NOT NULL
                ))::int AS numer
           FROM cohort`,
        [from.toISOString(), to.toISOString(), excluded],
      ),
      // Activation — % of people who got in during the range with a Hive
      // join or a sent message within 7 days of getting in.
      query(
        `WITH cohort AS (
           SELECT u.user_id, COALESCE(w.let_in_at, u.created_at) AS got_in_at
             FROM users u LEFT JOIN site_waitlist w ON w.user_id = u.user_id
            WHERE u.access_status = 'active' AND u.exclude_from_stats = FALSE
              AND NOT (lower(u.email) = ANY($3::text[]))
              AND (w.user_id IS NULL OR w.status = 'let_in')
              AND COALESCE(w.let_in_at, u.created_at) BETWEEN $1 AND $2
         )
         SELECT COUNT(*)::int AS denom,
                COUNT(*) FILTER (WHERE
                  EXISTS (SELECT 1 FROM hive_members hm WHERE hm.user_id = cohort.user_id AND hm.membership_status = 'active' AND hm.joined_at <= cohort.got_in_at + INTERVAL '7 days')
                  OR EXISTS (SELECT 1 FROM messages m WHERE m.sender_user_id = cohort.user_id AND m.sent_at <= cohort.got_in_at + INTERVAL '7 days')
                  OR EXISTS (SELECT 1 FROM dm_messages dm WHERE dm.sender_id = cohort.user_id AND dm.created_at <= cohort.got_in_at + INTERVAL '7 days')
                )::int AS numer
           FROM cohort`,
        [from.toISOString(), to.toISOString(), excluded],
      ),
      // Came back — % of people who got in >=14 days ago with an active day
      // in days 8-14 after getting in.
      query(
        `WITH cohort AS (
           SELECT u.user_id, COALESCE(w.let_in_at, u.created_at) AS got_in_at
             FROM users u LEFT JOIN site_waitlist w ON w.user_id = u.user_id
            WHERE u.access_status = 'active' AND u.exclude_from_stats = FALSE
              AND NOT (lower(u.email) = ANY($3::text[]))
              AND (w.user_id IS NULL OR w.status = 'let_in')
              AND COALESCE(w.let_in_at, u.created_at) BETWEEN $1 AND $2
              AND COALESCE(w.let_in_at, u.created_at) <= NOW() - INTERVAL '14 days'
         )
         SELECT COUNT(*)::int AS denom,
                COUNT(*) FILTER (WHERE EXISTS (
                  SELECT 1 FROM user_active_days uad
                   WHERE uad.user_id = cohort.user_id
                     AND uad.day BETWEEN ((cohort.got_in_at + INTERVAL '7 days') AT TIME ZONE 'America/Los_Angeles')::date AND ((cohort.got_in_at + INTERVAL '14 days') AT TIME ZONE 'America/Los_Angeles')::date
                ))::int AS numer
           FROM cohort`,
        [from.toISOString(), to.toISOString(), excluded],
      ),
      // Found their people — % of check-in answers that are "Yes".
      query(
        `SELECT COUNT(*)::int AS denom, COUNT(*) FILTER (WHERE c.answer = 'yes')::int AS numer
           FROM user_checkins c JOIN users u ON u.user_id = c.user_id
          WHERE c.answer IS NOT NULL AND c.updated_at BETWEEN $1 AND $2
            AND u.exclude_from_stats = FALSE AND NOT (lower(u.email) = ANY($3::text[]))`,
        [from.toISOString(), to.toISOString(), excluded],
      ),
    ]);

    const letInByReason = Object.fromEntries(letInBreakdownRows.map(r => [r.let_in_reason, r.n]));
    const groups = (letInByReason.group ?? 0) + (letInByReason.manual ?? 0);
    const hiveInvites = letInByReason.hive_invite ?? 0;
    const byFriends = letInByReason.referrals_10 ?? 0;

    // Bucket free-text locations into metro rows — people and Hives are
    // keyed the SAME way (resolved metro_key when there is one, else a
    // raw-text bucket), so a Hive stored with "Los Angeles, CA" and no
    // metro_key lands on the same row as people whose location resolves to
    // the "Los Angeles" metro, and a city with Hives but no people (or vice
    // versa) still gets its own row instead of silently disappearing or
    // dropping out of the Hives total. DB-only lookups (cached), never the
    // live geocoder.
    const { rows: hiveLocRows } = await query(
      `SELECT h.metro_key, h.location, COUNT(*)::int AS n
         FROM hives h
        WHERE h.hive_status = 'active' AND h.deleted_at IS NULL AND h.location_type <> 'online'
          AND NOT EXISTS (SELECT 1 FROM users ux WHERE ux.user_id = h.creator_user_id AND ux.exclude_from_stats)
        GROUP BY h.metro_key, h.location`,
    );

    // `knownMetroKey` lets a Hive (which already stores its own metro_key)
    // skip the resolve step people always need, since profiles/site_waitlist
    // have no metro_key column of their own.
    async function bucketKeyFor(locationText, knownMetroKey) {
      if (knownMetroKey) return { bucketKey: knownMetroKey, metroKey: knownMetroKey, rawLabel: null };
      if (!locationText) return null; // no location at all — counted separately, never guessed into a bucket
      const resolved = await metroForLocation(locationText);
      if (resolved) return { bucketKey: resolved, metroKey: resolved, rawLabel: null };
      return { bucketKey: `raw:${locationText.toLowerCase().trim()}`, metroKey: null, rawLabel: locationText };
    }

    const metroTotals = new Map(); // bucketKey -> { metroKey, rawLabel, people, waiting, hives }
    function bucketFor(b) {
      let entry = metroTotals.get(b.bucketKey);
      if (!entry) {
        entry = { metroKey: b.metroKey, rawLabel: b.rawLabel, people: 0, waiting: 0, hives: 0 };
        metroTotals.set(b.bucketKey, entry);
      } else if (!entry.rawLabel && b.rawLabel) {
        entry.rawLabel = b.rawLabel;
      }
      return entry;
    }

    for (const row of whereRows) {
      if (!row.loc) continue; // counted separately as "No city given"
      const b = await bucketKeyFor(row.loc, null);
      const entry = bucketFor(b);
      entry.people += row.people;
      entry.waiting += row.waiting;
    }

    // In-person Hives with neither a metro_key nor a location string add to
    // the "No city given" row's Hives cell instead of a bucket of their own.
    let noCityHives = 0;
    for (const row of hiveLocRows) {
      const b = await bucketKeyFor(row.location, row.metro_key);
      if (!b) { noCityHives += row.n; continue; }
      bucketFor(b).hives += row.n;
    }

    const metroKeys = [...metroTotals.values()].map(v => v.metroKey).filter(Boolean);
    const metroNames = metroKeys.length
      ? await query(`SELECT metro_key, name FROM metros WHERE metro_key = ANY($1)`, [metroKeys])
      : { rows: [] };
    const nameByKey = Object.fromEntries(metroNames.rows.map(r => [r.metro_key, r.name]));

    const whereCityRows = [...metroTotals.values()]
      .map(v => ({
        city: v.metroKey ? (nameByKey[v.metroKey] ?? v.metroKey) : v.rawLabel,
        people: v.people, waiting: v.waiting, hives: v.hives,
      }))
      .sort((a, b) => b.people - a.people);

    let insight = null;
    const candidate = whereCityRows
      .filter(r => r.waiting >= 3 && r.hives < r.waiting / 3)
      .sort((a, b) => b.waiting - a.waiting)[0];
    if (candidate) {
      insight = `${candidate.city} has ${candidate.waiting} waiting and only ${candidate.hives} Hive${candidate.hives === 1 ? '' : 's'}.`;
    }

    const pct = (numer, denom) => (denom > 0 ? Math.round((numer / denom) * 100) : null);

    res.json({
      excludedCount,
      range,
      headline: {
        visitors: { count: visitors.connected ? visitors.totalVisitors : null, connected: visitors.connected },
        signedUp: {
          count: headlineRows.signed_up,
          pctOfVisitors: visitors.connected && visitors.totalVisitors > 0
            ? Math.round((headlineRows.signed_up / visitors.totalVisitors) * 1000) / 10 : null,
        },
        signedIn: { count: headlineRows.signed_in },
        waiting:  { count: headlineRows.waiting },
        letIn:    { count: headlineRows.let_in, groups, hiveInvites, byFriends },
        hives:    { active: hiveTile.active, new: hiveTile.new },
      },
      visitors,
      where: {
        rows: whereCityRows,
        onlineHives: onlineHives.n,
        noCityGiven: { people: noCityGiven.n, waiting: whereRows.filter(r => !r.loc).reduce((s, r) => s + r.waiting, 0), hives: noCityHives },
        insight,
      },
      hives: {
        categories: categoryRows.map(r => ({ name: r.name ?? 'Uncategorized', count: r.n })),
        newest: newestHives.map(r => ({ name: r.hive_name, city: r.location, members: r.members, createdAt: r.created_at })),
        starterCount: starter.n,
      },
      health: {
        sharing:       sharing.denom       ? { pct: pct(sharing.numer, sharing.denom), denom: sharing.denom } : null,
        activation:    activation.denom    ? { pct: pct(activation.numer, activation.denom), denom: activation.denom } : null,
        cameBack:      cameBack.denom      ? { pct: pct(cameBack.numer, cameBack.denom), denom: cameBack.denom } : null,
        foundPeople:   foundPeople.denom   ? { pct: pct(foundPeople.numer, foundPeople.denom), denom: foundPeople.denom } : null,
      },
    });
  } catch (err) {
    console.error('[adminDashboard/getDashboard]', err);
    res.status(500).json({ error: 'Failed to load the dashboard.' });
  }
}

// ── Status pill + "came through" shared by /admin/people and the CSV ───────
function statusPill(row) {
  if (row.waitlistStatus === 'waiting') return `Waiting · #${row.place}`;
  if (row.waitlistStatus === 'let_in' && row.letInAt && Date.now() - new Date(row.letInAt).getTime() <= 14 * 86400e3) {
    return `Let in ${new Date(row.letInAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  }
  if (!row.emailVerified) return 'Not verified';
  return 'Active';
}

function cameThrough(row) {
  if (row.inviteHiveName) return `Hive invite · ${row.inviteHiveName}`;
  if (row.referrerName) return `Friend · ${row.referrerName}`;
  return '—';
}

function displayInitial(fullName) {
  if (!fullName) return null;
  const parts = fullName.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
}

async function peopleBaseQuery({ tab, q, city, range }) {
  const excluded = excludedEmails();
  const { from, to } = rangeBounds(range);
  const clauses = [];
  const vals = [];
  function addVal(v) { vals.push(v); return `$${vals.length}`; }

  if (tab === 'testSeed') {
    clauses.push(`u.exclude_from_stats = TRUE`);
  } else {
    clauses.push(`u.exclude_from_stats = FALSE`, `NOT (lower(u.email) = ANY(${addVal(excluded)}::text[]))`);
  }
  if (tab === 'waiting')     clauses.push(`sw.status = 'waiting'`);
  if (tab === 'letIn')       clauses.push(`sw.status = 'let_in'`, `sw.let_in_at BETWEEN ${addVal(from.toISOString())} AND ${addVal(to.toISOString())}`);
  if (tab === 'signedInWeek') clauses.push(`EXISTS (SELECT 1 FROM user_active_days uad WHERE uad.user_id = u.user_id AND uad.day >= ((NOW() - INTERVAL '7 days') AT TIME ZONE 'America/Los_Angeles')::date)`);
  if (q) {
    const p = addVal(`%${q}%`);
    clauses.push(`(p.full_name ILIKE ${p} OR u.email ILIKE ${p})`);
  }
  if (city) clauses.push(`COALESCE(p.location, sw.city) ILIKE ${addVal(`%${city}%`)}`);

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return { where, vals };
}

// Shared by PEOPLE_SELECT below and getPeople's filtered count — the `r`
// (waitlist place) join only matters for the SELECT list, never for a
// WHERE clause peopleBaseQuery builds, so the count query skips it.
const PEOPLE_JOINS = `
    FROM users u
    LEFT JOIN profiles p ON p.user_id = u.user_id
    LEFT JOIN site_waitlist sw ON sw.user_id = u.user_id
`;

const PEOPLE_SELECT = `
  SELECT u.user_id, u.email, u.email_verified, u.created_at, u.exclude_from_stats,
         p.full_name, COALESCE(p.location, sw.city) AS city,
         sw.status AS waitlist_status, sw.let_in_at, r.place,
         (SELECT COUNT(*)::int FROM hive_members hm WHERE hm.user_id = u.user_id AND hm.membership_status = 'active') AS hives,
         (SELECT MAX(created_at) FROM sign_in_events se WHERE se.user_id = u.user_id) AS last_sign_in_event,
         u.last_login,
         (SELECT h.hive_name FROM hive_invite_joins j JOIN hives h ON h.hive_id = j.hive_id
           WHERE j.user_id = u.user_id ORDER BY j.created_at ASC LIMIT 1) AS invite_hive_name,
         (SELECT p2.full_name FROM site_referrals sr LEFT JOIN profiles p2 ON p2.user_id = sr.referrer_user_id
           WHERE sr.referred_user_id = u.user_id LIMIT 1) AS referrer_full_name
    ${PEOPLE_JOINS}
    LEFT JOIN (${PLACE_CTE} SELECT user_id, place FROM ranked) r ON r.user_id = u.user_id
`;

function mapPeopleRow(r) {
  const row = {
    waitlistStatus: r.waitlist_status, place: r.place, letInAt: r.let_in_at, emailVerified: r.email_verified,
    inviteHiveName: r.invite_hive_name, referrerName: displayInitial(r.referrer_full_name),
  };
  return {
    userId: r.user_id,
    name: r.full_name || r.email,
    email: r.email,
    city: r.city || null,
    status: statusPill(row),
    signedUpAt: r.created_at,
    lastSignedIn: r.last_sign_in_event ?? r.last_login ?? null,
    hives: r.hives,
    cameThrough: cameThrough(row),
    excluded: r.exclude_from_stats,
  };
}

// ── GET /admin/people?tab=&q=&city=&page=&range= ────────────────────────────
export async function getPeople(req, res) {
  try {
    const tab = ['everyone', 'waiting', 'letIn', 'signedInWeek', 'testSeed'].includes(req.query.tab) ? req.query.tab : 'everyone';
    const range = rangeParam(req);
    const q = (req.query.q || '').trim();
    const city = (req.query.city || '').trim();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);

    const excluded = excludedEmails();
    const { from, to } = rangeBounds(range);

    const [counts, { where, vals }] = await Promise.all([
      query(
        `SELECT
           (SELECT COUNT(*)::int FROM users u WHERE u.exclude_from_stats = FALSE AND NOT (lower(u.email) = ANY($1::text[]))) AS everyone,
           (SELECT COUNT(*)::int FROM site_waitlist sw JOIN users u ON u.user_id = sw.user_id
             WHERE sw.status = 'waiting' AND u.exclude_from_stats = FALSE AND NOT (lower(u.email) = ANY($1::text[]))) AS waiting,
           (SELECT COUNT(*)::int FROM site_waitlist sw JOIN users u ON u.user_id = sw.user_id
             WHERE sw.status = 'let_in' AND sw.let_in_at BETWEEN $2 AND $3
               AND u.exclude_from_stats = FALSE AND NOT (lower(u.email) = ANY($1::text[]))) AS let_in,
           (SELECT COUNT(DISTINCT uad.user_id)::int FROM user_active_days uad JOIN users u ON u.user_id = uad.user_id
             WHERE uad.day >= ((NOW() - INTERVAL '7 days') AT TIME ZONE 'America/Los_Angeles')::date AND u.exclude_from_stats = FALSE AND NOT (lower(u.email) = ANY($1::text[]))) AS signed_in_week,
           (SELECT COUNT(*)::int FROM users WHERE exclude_from_stats = TRUE) AS test_seed`,
        [excluded, from.toISOString(), to.toISOString()],
      ),
      peopleBaseQuery({ tab, q, city, range }),
    ]);

    // matchCount/pageCount reflect the CURRENT tab + search + city filter —
    // the tab badge counts above stay unfiltered on purpose, so a search
    // never changes what "Waiting 58" etc. reads.
    const [{ rows }, { rows: [matchRow] }] = await Promise.all([
      query(
        `${PEOPLE_SELECT} ${where} ORDER BY u.created_at DESC LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`,
        vals,
      ),
      query(`SELECT COUNT(*)::int AS n ${PEOPLE_JOINS} ${where}`, vals),
    ]);
    const matchCount = matchRow.n;

    res.json({
      counts: {
        everyone: counts.rows[0].everyone,
        waiting: counts.rows[0].waiting,
        letIn: counts.rows[0].let_in,
        signedInWeek: counts.rows[0].signed_in_week,
        testSeed: counts.rows[0].test_seed,
      },
      rows: rows.map(mapPeopleRow),
      page,
      matchCount,
      pageCount: Math.max(1, Math.ceil(matchCount / PAGE_SIZE)),
    });
  } catch (err) {
    console.error('[adminDashboard/getPeople]', err);
    res.status(500).json({ error: 'Failed to load people.' });
  }
}

function csvEscape(v) {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// ── GET /admin/people.csv?tab=&q=&city=&range= ──────────────────────────────
export async function getPeopleCsv(req, res) {
  try {
    const tab = ['everyone', 'waiting', 'letIn', 'signedInWeek', 'testSeed'].includes(req.query.tab) ? req.query.tab : 'everyone';
    const range = rangeParam(req);
    const q = (req.query.q || '').trim();
    const city = (req.query.city || '').trim();

    const { where, vals } = await peopleBaseQuery({ tab, q, city, range });
    const { rows } = await query(`${PEOPLE_SELECT} ${where} ORDER BY u.created_at DESC LIMIT 20000`, vals);
    const mapped = rows.map(mapPeopleRow);

    const header = ['Name', 'Email', 'City', 'Status', 'Signed up', 'Last signed in', 'Hives', 'Came through'];
    const lines = [header.join(',')];
    for (const r of mapped) {
      lines.push([
        r.name, r.email, r.city ?? '', r.status,
        new Date(r.signedUpAt).toISOString(), r.lastSignedIn ? new Date(r.lastSignedIn).toISOString() : '',
        r.hives, r.cameThrough,
      ].map(csvEscape).join(','));
    }

    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="truehive-people-${tab}-${date}.csv"`);
    res.send(lines.join('\n'));
  } catch (err) {
    console.error('[adminDashboard/getPeopleCsv]', err);
    res.status(500).json({ error: 'Failed to export people.' });
  }
}

// ── GET /admin/people/:id — the person drawer ────────────────────────────────
export async function getPerson(req, res) {
  try {
    const userId = req.params.id;
    const [
      { rows: [user] },
      { rows: [waitlist] },
      { rows: friendRows },
      { rows: hiveRows },
      { rows: [checkin] },
      { rows: signIns },
      { rows: [activeDays] },
    ] = await Promise.all([
      query(
        `SELECT u.user_id, u.email, u.email_verified, u.created_at, u.exclude_from_stats,
                p.full_name, COALESCE(p.location, sw.city) AS city
           FROM users u
           LEFT JOIN profiles p ON p.user_id = u.user_id
           LEFT JOIN site_waitlist sw ON sw.user_id = u.user_id
          WHERE u.user_id = $1`,
        [userId],
      ),
      query(
        `${PLACE_CTE}
         SELECT sw.status, sw.let_in_at, sw.let_in_reason, r.place,
                (SELECT h.hive_name FROM hive_invite_joins j JOIN hives h ON h.hive_id = j.hive_id
                  WHERE j.user_id = sw.user_id ORDER BY j.created_at ASC LIMIT 1) AS invite_hive_name,
                p2.full_name AS referrer_full_name
           FROM site_waitlist sw
           LEFT JOIN ranked r ON r.user_id = sw.user_id
           LEFT JOIN users u2 ON u2.user_id = sw.referred_by
           LEFT JOIN profiles p2 ON p2.user_id = sw.referred_by
          WHERE sw.user_id = $1`,
        [userId],
      ),
      query(
        `SELECT p.full_name, u.access_status, u.email_verified
           FROM site_referrals sr JOIN users u ON u.user_id = sr.referred_user_id
           LEFT JOIN profiles p ON p.user_id = sr.referred_user_id
          WHERE sr.referrer_user_id = $1 ORDER BY sr.created_at DESC`,
        [userId],
      ),
      query(
        `SELECT h.hive_id, h.hive_name, hm.role, hm.joined_at
           FROM hive_members hm JOIN hives h ON h.hive_id = hm.hive_id
          WHERE hm.user_id = $1 AND hm.membership_status = 'active' ORDER BY hm.joined_at DESC`,
        [userId],
      ),
      query(`SELECT answer, reasons, note FROM user_checkins WHERE user_id = $1`, [userId]),
      query(`SELECT method, created_at FROM sign_in_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`, [userId]),
      query(`SELECT COUNT(*)::int AS n FROM user_active_days WHERE user_id = $1 AND day >= ((NOW() - INTERVAL '30 days') AT TIME ZONE 'America/Los_Angeles')::date`, [userId]),
    ]);

    if (!user) return res.status(404).json({ error: 'Not found.' });

    res.json({
      userId: user.user_id,
      email: user.email,
      emailVerified: user.email_verified,
      city: user.city,
      createdAt: user.created_at,
      excluded: user.exclude_from_stats,
      waitlist: waitlist ? {
        status: waitlist.status,
        place: waitlist.place,
        letInAt: waitlist.let_in_at,
        letInReason: waitlist.let_in_reason,
        invitedBy: waitlist.invite_hive_name ? `Hive invite · ${waitlist.invite_hive_name}`
          : waitlist.referrer_full_name ? `Friend · ${displayInitial(waitlist.referrer_full_name)}` : null,
      } : null,
      friendsBrought: friendRows.map(f => ({
        name: displayInitial(f.full_name) ?? 'A friend',
        status: !f.email_verified ? "Hasn't verified email" : f.access_status === 'waiting' ? 'Waiting in line' : 'On TrueHive',
      })),
      hives: hiveRows.map(h => ({ hiveId: h.hive_id, name: h.hive_name, role: h.role, joinedAt: h.joined_at })),
      checkin: checkin ? { answer: checkin.answer, reasons: checkin.reasons, note: checkin.note } : null,
      signIns: signIns.map(s => ({ method: s.method, at: s.created_at })),
      activeDaysLast30: activeDays.n,
    });
  } catch (err) {
    console.error('[adminDashboard/getPerson]', err);
    res.status(500).json({ error: 'Failed to load this person.' });
  }
}

// ── PUT /admin/people/exclude ─────────────────────────────────────────────────
export async function setExcluded(req, res) {
  try {
    const { userIds, exclude } = req.body ?? {};
    if (!Array.isArray(userIds) || userIds.length === 0 || userIds.length > 200) {
      return res.status(400).json({ error: 'userIds must be an array of 1 to 200 ids.' });
    }
    if (typeof exclude !== 'boolean') return res.status(400).json({ error: 'exclude must be a boolean.' });

    await query(`UPDATE users SET exclude_from_stats = $2 WHERE user_id = ANY($1::uuid[])`, [userIds, exclude]);
    res.json({ excludedCount: await getExcludedCount() });
  } catch (err) {
    console.error('[adminDashboard/setExcluded]', err);
    res.status(500).json({ error: 'Failed to update.' });
  }
}
