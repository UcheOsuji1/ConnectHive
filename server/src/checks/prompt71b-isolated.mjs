// Optional test-only preload. No network or production database connections.
// Install PGlite in the OS temp directory; see PROMPT71B_HANDOFF.md.
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile, readdir } from 'node:fs/promises';

process.env.DATABASE_URL = 'postgresql://isolated@127.0.0.1:1/prompt71b_test';
process.env.P71B_ISOLATED = '1';
// Narrower than P71B_ISOLATED: that flag is read by several other scripts
// and by billingMode.js purely as a general "this is a test process" marker.
// Only this preload wants db/index.js to skip constructing a real pg.Pool
// entirely, so it gets its own flag instead of overloading the shared one.
process.env.P71B_USE_STUB_POOL = '1';
process.env.RESEND_API_KEY = '';
process.env.ANTHROPIC_API_KEY = '';
const require = createRequire(join(process.env.P71B_TEST_TOOLS || join(tmpdir(), 'truehive-p71b-tools'), 'package.json'));
const { PGlite } = await import(pathToFileURL(require.resolve('@electric-sql/pglite')).href);
const { pgcrypto } = await import(pathToFileURL(require.resolve('@electric-sql/pglite/contrib/pgcrypto')).href);
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
await db.exec(await readFile(new URL('../db/billing.sql', import.meta.url), 'utf8'));
for (const file of (await readdir(new URL('../db/migrations/', import.meta.url))).filter(f => f.endsWith('.sql')).sort()) {
  await db.exec(await readFile(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
}
for (const name of ['Social Groups', 'Professional Networking', 'Travel Buddies', 'Project Collaboration', 'Event Buddies', 'Specialized Groups']) {
  await db.query('INSERT INTO categories (category_name) VALUES ($1)', [name]);
}
const { pool } = await import('../db/index.js');
// Defense in depth: P71B_USE_STUB_POOL=1 (set above, before this import)
// makes db/index.js export a harmless stub instead of a real pg.Pool -- there
// is no real Pool object in this process to accidentally reach a hosted
// database, even before the patch below runs. Assert that stub shape held,
// in case db/index.js's own guard is ever bypassed or miscopied elsewhere.
if (typeof pool.query !== 'function' || pool.constructor?.name === 'Pool') {
  throw new Error('[prompt71b-isolated] db/index.js did not export the expected stub pool -- refusing to proceed.');
}
const query = async (sql, params) => {
  const result = await db.query(sql, params);
  return { ...result, rowCount: result.rows.length || result.affectedRows };
};
pool.query = query;
pool.connect = async () => ({ query, release() {} });
pool.end = () => db.close();
pool.isolatedExec = sql => db.exec(sql); // test-only multi-statement migration verification
console.log('ISOLATED PostgreSQL/WASM fixture database: full schema and numbered migrations; production inaccessible.');
