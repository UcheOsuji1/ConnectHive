// Child process spawned by prompt110-onboarding.mjs — see that file's
// banner comment for why this one lives in its own process. Runs its own
// fresh isolated PGlite fixture (this is a brand-new node process, so
// nothing is shared with the parent's fixture).
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile, readdir } from 'node:fs/promises';

process.env.DATABASE_URL = 'postgresql://isolated@127.0.0.1:1/prompt110_flag_on_test';
process.env.P71B_ISOLATED = '1';
process.env.RESEND_API_KEY = '';
process.env.ANTHROPIC_API_KEY = '';
process.env.SITE_ADMIN_EMAILS = 'someone-else@p110.invalid'; // deliberately not our test user
const require = createRequire(join(process.env.P71B_TEST_TOOLS || join(tmpdir(), 'truehive-p71b-tools'), 'package.json'));
const { PGlite } = await import(pathToFileURL(require.resolve('@electric-sql/pglite')).href);
const { pgcrypto } = await import(pathToFileURL(require.resolve('@electric-sql/pglite/contrib/pgcrypto')).href);
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
await db.exec(await readFile(new URL('../db/billing.sql', import.meta.url), 'utf8'));
for (const file of (await readdir(new URL('../db/migrations/', import.meta.url))).filter(f => f.endsWith('.sql')).sort()) {
  await db.exec(await readFile(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
}
const { pool } = await import('../db/index.js');
const query = async (sql, params) => { const result = await db.query(sql, params); return { ...result, rowCount: result.affectedRows ?? result.rows.length }; };
pool.query = query;
pool.connect = async () => ({ query, release() {} });
pool.end = () => db.close();

const { getMe } = await import('../controllers/authController.js');

const { rows: [u] } = await pool.query(
  `INSERT INTO users (email, password_hash) VALUES ('frank-flag-on@p110.invalid', NULL) RETURNING user_id`,
);

let status = 200, data;
const res = { status(n) { status = n; return this; }, json(v) { data = v; return this; } };
await getMe({ userId: u.user_id }, res);

if (status === 200 && data.user.appOnboardingV2 === true) {
  console.log('FLAG_ON_OK — APP_ONBOARDING_V2=true gives a normal, non-admin user appOnboardingV2:true');
} else {
  console.log(`FLAG_ON_FAILED — status=${status} appOnboardingV2=${data?.user?.appOnboardingV2}`);
  process.exitCode = 1;
}
