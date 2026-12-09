import pg from 'pg';
import 'dotenv/config';
import { reportProblem } from '../lib/reportProblem.js';

const { Pool } = pg;

// Loopback-only addresses an isolated process is ever allowed to target.
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

function parsedDatabaseUrl() {
  if (!process.env.DATABASE_URL) return null;
  try { return new URL(process.env.DATABASE_URL); } catch { return null; }
}

// Fail closed, before anything else in this module runs. A process that
// declares DB_ISOLATION_REQUIRED wants a real, loopback-only Pool and is
// validated synchronously, at import time, before that Pool is constructed
// below -- not patched afterward on an object that already exists. This is
// a general-purpose opt-in for a harness that wants a genuine local Postgres
// connection; it is deliberately NOT tied to P71B_ISOLATED, which several
// other scripts (billingMode.js, prompt71.mjs, prompt73a-security.mjs,
// prompt73a-dev-preload.mjs) read as a plain "this is a test process" marker
// unrelated to what DATABASE_URL points at -- prompt73a-dev-preload.mjs in
// particular legitimately targets a verified *hosted* Neon dev branch (its
// own pre-check validates the exact endpoint and branch id before this
// module is ever imported), so a loopback requirement keyed off P71B_ISOLATED
// would wrongly refuse that script's real, already-validated connection.
if (process.env.DB_ISOLATION_REQUIRED === '1') {
  const url = parsedDatabaseUrl();
  if (!url || !LOOPBACK_HOSTS.has(url.hostname)) {
    console.error(
      `[db] REFUSING TO START: DB_ISOLATION_REQUIRED=1 must target a loopback ` +
      `DATABASE_URL. Got: ${url ? `hostname=${url.hostname}` : 'missing or unparseable DATABASE_URL'}.`,
    );
    process.exit(1);
  }
}

// Same fail-closed treatment for the other existing declared-intent flag:
// P73A_LOCAL_POSTGRES=1 is itself a claim of local-only isolation. Previously,
// a mismatch here silently fell through to normal (still real, still
// network-capable) Pool construction -- "not local staging" rather than
// "refuse". Declaring local-only intent and then not getting it must be loud.
if (process.env.P73A_LOCAL_POSTGRES === '1') {
  const url = parsedDatabaseUrl();
  const matchesApprovedLocalStaging = url
    && LOOPBACK_HOSTS.has(url.hostname)
    && url.pathname === '/truehive_73a_staging';
  if (!matchesApprovedLocalStaging) {
    console.error(
      '[db] REFUSING TO START: P73A_LOCAL_POSTGRES=1 declares local-only intent ' +
      'but DATABASE_URL does not match the approved loopback staging target ' +
      '(127.0.0.1/localhost/::1, database truehive_73a_staging).',
    );
    process.exit(1);
  }
}

// Only an explicitly opted-in, loopback staging cluster may disable TLS.
const localStaging = process.env.P73A_LOCAL_POSTGRES === '1'
  && LOOPBACK_HOSTS.has(parsedDatabaseUrl()?.hostname)
  && parsedDatabaseUrl()?.pathname === '/truehive_73a_staging';

const connectionString = process.env.NODE_ENV === 'production'
  ? (() => { const url = new URL(process.env.DATABASE_URL); url.searchParams.set('sslmode', 'verify-full'); return url.href; })()
  : process.env.DATABASE_URL;

// refuseUntilPatched: the default behavior of every method on the stub pool
// below, until an isolation harness (prompt71b-isolated.mjs) installs its
// own fixture-backed implementations. A call that slips through before that
// happens fails loudly and immediately -- it does not fall back to any real
// connection, because there is no real Pool object to fall back to.
function refuseUntilPatched(name) {
  return () => {
    throw new Error(
      `[db] ${name}() called before the isolation harness installed its fixture ` +
      '-- refusing (P71B_USE_STUB_POOL=1). No real database connection exists in this process.',
    );
  };
}

// P71B_USE_STUB_POOL is a narrower, dedicated flag -- set only by
// prompt71b-isolated.mjs -- distinct from the general-purpose P71B_ISOLATED
// marker several other scripts read for unrelated reasons (see the comment
// above DB_ISOLATION_REQUIRED). When it is set, no real pg.Pool is ever
// constructed -- not even transiently, and regardless of what DATABASE_URL
// says. A harness that wants a real connection instead (e.g. a genuine
// loopback Postgres for integration tests) uses DB_ISOLATION_REQUIRED with a
// loopback DATABASE_URL, which passes the check above and falls through to
// a real (loopback-only) Pool below.
const useStubPool = process.env.P71B_USE_STUB_POOL === '1';

export const pool = useStubPool
  ? {
      query: refuseUntilPatched('query'),
      connect: refuseUntilPatched('connect'),
      end: refuseUntilPatched('end'),
      on() {},
    }
  : new Pool({
      connectionString,
      ssl: localStaging ? false : { rejectUnauthorized: process.env.NODE_ENV === 'production' },
    });

if (!useStubPool) {
  pool.on('error', error => reportProblem('[db] idle connection lost', { code: error.code || 'connection_error' }));
}

/**
 * Run a parameterised query through the pool.
 * Usage: await query('SELECT * FROM users WHERE id = $1', [id])
 */
export async function query(text, params) {
  const start = Date.now();
  const result = await pool.query(text, params);
  const duration = Date.now() - start;
  console.log(`[db] ${duration}ms — ${text.slice(0, 80)}`);
  return result;
}

/**
 * Grab a dedicated client for multi-statement transactions.
 * Remember to call client.release() when done.
 */
export async function getClient() {
  return pool.connect();
}

/**
 * Verify the connection is alive. Called once at server startup, strictly
 * before any background worker starts (see src/index.js) -- an isolated
 * process must have its fixture fully installed before this resolves, since
 * it runs through pool.query() same as everything else.
 */
export async function testConnection() {
  try {
    const { rows } = await pool.query('SELECT NOW() AS now');
    console.log(`[db] Connected to Neon — server time: ${rows[0].now}`);
  } catch (err) {
    console.error('[db] Connection failed:', err.message);
    console.error('     Check DATABASE_URL in server/.env and confirm SSL is enabled.');
    process.exit(1);
  }
}
