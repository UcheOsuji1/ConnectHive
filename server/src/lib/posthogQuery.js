// Server-side PostHog queries for the founder dashboard (Prompt 91) — one
// HogQL query per section (per-day uniques, cities, sources, pages), run
// against PostHog's query API. Never fails the dashboard: missing env vars
// or an error from PostHog both resolve to { connected: false }, logged
// once (not once per request — see loggedOnce below).
import { reportProblem } from './reportProblem.js';

const HOST = process.env.POSTHOG_HOST || 'https://us.posthog.com';
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map(); // range -> { at, data }
let loggedOnce = false;

function configured() {
  return Boolean(process.env.POSTHOG_PERSONAL_API_KEY && process.env.POSTHOG_PROJECT_ID);
}

function logProblemOnce(message, extra) {
  if (loggedOnce) return;
  loggedOnce = true;
  reportProblem(message, extra);
}

const LA_OFFSET_FMT = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', timeZoneName: 'shortOffset' });

// The UTC instant for LA midnight on `instant`'s LA calendar date — reads
// the real, DST-aware offset from Intl's timezone database instead of
// hardcoding -08:00, which put "Today" at 1 AM LA for most of the year
// (Mar-Nov, while LA observes PDT/-07:00).
function laMidnightUtc(instant) {
  const laDateStr = instant.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }); // 'YYYY-MM-DD'
  // The offset right at UTC-midnight of that date is the same offset LA
  // midnight itself uses — DST transitions happen at 2 AM local, not at
  // midnight, so this never straddles a transition.
  const probe = new Date(`${laDateStr}T00:00:00Z`);
  const offsetName = LA_OFFSET_FMT.formatToParts(probe).find(p => p.type === 'timeZoneName')?.value ?? 'GMT-8';
  const match = offsetName.match(/GMT([+-]\d+)(?::(\d+))?/);
  const hours = match ? parseInt(match[1], 10) : -8;
  const minutes = match?.[2] ? parseInt(match[2], 10) : 0;
  const sign = hours < 0 ? '-' : '+';
  const hh = String(Math.abs(hours)).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  return new Date(`${laDateStr}T00:00:00${sign}${hh}:${mm}`);
}

// LA-time range boundaries. 'today' is used by callers to decide whether to
// bucket the per-day chart by hour instead of by day. `now` is overridable
// so tests can simulate "the clock reads a July date" without touching the
// system clock.
export function rangeBounds(range, now = new Date()) {
  const to = now;
  if (range === 'today') return { from: laMidnightUtc(to), to };
  if (range === '7d')  return { from: new Date(to.getTime() - 7  * 86400e3), to };
  if (range === '30d') return { from: new Date(to.getTime() - 30 * 86400e3), to };
  return { from: new Date('2024-01-01T00:00:00Z'), to }; // 'all'
}

async function runHogQL(hogql) {
  const res = await fetch(`${HOST}/api/projects/${process.env.POSTHOG_PROJECT_ID}/query/`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.POSTHOG_PERSONAL_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query: hogql } }),
  });
  if (!res.ok) {
    throw new Error(`PostHog query API returned ${res.status}: ${await res.text().catch(() => '')}`);
  }
  const body = await res.json();
  return body.results ?? [];
}

// Top 4 by count + an "Other" row summing the rest. Rows already sorted
// descending by the caller's ORDER BY.
function top4PlusOther(rows) {
  const top = rows.slice(0, 4).map(([label, count]) => ({ label, count: Number(count) }));
  const restTotal = rows.slice(4).reduce((sum, [, count]) => sum + Number(count), 0);
  if (restTotal > 0) top.push({ label: 'Other', count: restTotal });
  return top;
}

function sourceBucketExpr() {
  // Pathname-specific (invite links) checked before the empty/"$direct"
  // catch-all, so a link opened with no referrer (texted/DM'd, not typed)
  // is attributed to "Invite links" rather than "Typed it in".
  return `multiIf(
    properties.\$referring_domain = 'tiktok.com', 'TikTok',
    properties.\$referring_domain IN ('instagram.com', 'l.instagram.com'), 'Instagram',
    properties.\$referring_domain LIKE 'google.%' OR properties.\$referring_domain LIKE '%.google.%', 'Google',
    startsWith(properties.\$pathname, '/join/') OR startsWith(properties.\$pathname, '/i/'), 'Invite links',
    properties.\$referring_domain = '' OR properties.\$referring_domain IS NULL OR properties.\$referring_domain = '\$direct', 'Typed it in',
    'Other sites'
  )`;
}

function pageBucketExpr() {
  return `multiIf(
    startsWith(properties.\$pathname, '/i/'), 'Hive invite',
    startsWith(properties.\$pathname, '/join/'), 'Invite link',
    properties.\$pathname = '/', 'Home',
    properties.\$pathname
  )`;
}

// { connected, totalVisitors, perDay, cities, sources, pages } or
// { connected: false }. Cached 10 minutes per range.
export async function getVisitorData(range) {
  if (!configured()) return { connected: false };

  const cached = cache.get(range);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.data;

  const { from, to } = rangeBounds(range);
  const fromSql = from.toISOString();
  const toSql = to.toISOString();
  const byHour = range === 'today';

  try {
    const [perDayRows, cityRows, sourceRows, pageRows, totalRows] = await Promise.all([
      runHogQL(`
        SELECT toStartOf${byHour ? 'Hour' : 'Day'}(timestamp, 'America/Los_Angeles') AS bucket, count(DISTINCT person_id) AS uniques
        FROM events
        WHERE event = '$pageview' AND timestamp >= toDateTime('${fromSql}') AND timestamp <= toDateTime('${toSql}')
        GROUP BY bucket ORDER BY bucket ASC
      `),
      runHogQL(`
        SELECT properties.\$geoip_city_name AS city, count(DISTINCT person_id) AS uniques
        FROM events
        WHERE event = '$pageview' AND timestamp >= toDateTime('${fromSql}') AND timestamp <= toDateTime('${toSql}')
          AND properties.\$geoip_city_name IS NOT NULL
        GROUP BY city ORDER BY uniques DESC LIMIT 20
      `),
      runHogQL(`
        SELECT ${sourceBucketExpr()} AS source, count(DISTINCT person_id) AS uniques
        FROM events
        WHERE event = '$pageview' AND timestamp >= toDateTime('${fromSql}') AND timestamp <= toDateTime('${toSql}')
        GROUP BY source ORDER BY uniques DESC
      `),
      runHogQL(`
        SELECT ${pageBucketExpr()} AS page, count(DISTINCT person_id) AS uniques
        FROM events
        WHERE event = '$pageview' AND timestamp >= toDateTime('${fromSql}') AND timestamp <= toDateTime('${toSql}')
        GROUP BY page ORDER BY uniques DESC LIMIT 20
      `),
      runHogQL(`
        SELECT count(DISTINCT person_id) AS uniques
        FROM events
        WHERE event = '$pageview' AND timestamp >= toDateTime('${fromSql}') AND timestamp <= toDateTime('${toSql}')
      `),
    ]);

    const data = {
      connected: true,
      totalVisitors: Number(totalRows[0]?.[0] ?? 0),
      perDay: perDayRows.map(([bucket, count]) => ({ label: bucket, count: Number(count) })),
      cities: top4PlusOther(cityRows),
      sources: top4PlusOther(sourceRows),
      pages: top4PlusOther(pageRows),
    };
    cache.set(range, { at: Date.now(), data });
    return data;
  } catch (err) {
    logProblemOnce('POSTHOG QUERY FAILED — founder dashboard visitors card disabled', { error: err.message });
    const data = { connected: false };
    cache.set(range, { at: Date.now(), data });
    return data;
  }
}
