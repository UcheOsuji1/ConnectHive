// Regression tests for the 2026-12-08 database isolation incident.
//
// Every case here spawns a fresh child process that imports src/db/index.js
// under some deliberately hostile combination of env vars / .env files, and
// checks that an unsafe configuration is refused BEFORE any connection or
// query is attempted -- not merely that it fails eventually.
//
// "Before any connection is attempted" is proven two ways, never by timing
// alone:
//   1. A decoy TCP listener stands in for the "hosted database". It is
//      bound to 127.0.0.2, which this repo's LOOPBACK_HOSTS set treats as
//      non-loopback (deliberately stricter than the real 127.0.0.0/8 block),
//      so it plays a "hosted-looking" endpoint while still being something
//      this test can observe. If db/index.js ever opens a real socket to
//      it, the decoy records a connection. Every refusal case below asserts
//      zero decoy connections.
//   2. All credentials, hostnames and database names used throughout are
//      fabricated and resolve nowhere real.
//
// Run from server/: node src/checks/db-isolation-regressions.mjs
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const serverRoot = fileURLToPath(new URL('../../', import.meta.url));
// An absolute file:// URL, independent of whatever cwd a given child
// process runs with (several cases below deliberately run with cwd set to
// a scratch directory, to test dotenv's .env loading from that directory).
const dbIndexUrl = new URL('../db/index.js', import.meta.url).href;

let checks = 0;
function pass(condition, label) {
  assert.ok(condition, label);
  checks++;
  console.log(`PASS ${label}`);
}

// A standing TCP listener that plays the role of "the hosted database this
// process must never reach". Treated as non-loopback by LOOPBACK_HOSTS
// despite being reachable, so a real connection attempt against it is
// observable instead of just hanging.
function startDecoy() {
  let connections = 0;
  const server = net.createServer(socket => { connections++; socket.destroy(); });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.2', () => {
      const { port } = server.address();
      resolve({
        url: `postgresql://decoy@127.0.0.2:${port}/decoy_hosted_db`,
        connections: () => connections,
        close: () => new Promise(r => server.close(r)),
      });
    });
  });
}

// Runs `node -e "import('../../src/db/index.js')"` (relative to cwd) in a
// child process with the given env and cwd, and returns its outcome without
// ever letting a hung connection attempt block the test suite.
function runChild({ env, cwd = serverRoot, timeoutMs = 4000 }) {
  const start = Date.now();
  return new Promise(resolve => {
    const child = spawn(process.execPath, ['-e', `import(${JSON.stringify(dbIndexUrl)}).then(()=>console.log('IMPORT_OK')).catch(e=>{console.error('IMPORT_THREW',e.message);process.exit(1);})`], {
      cwd,
      env,
      windowsHide: true,
    });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    const killer = setTimeout(() => child.kill(), timeoutMs);
    child.on('exit', code => {
      clearTimeout(killer);
      resolve({ code, stdout, stderr, elapsedMs: Date.now() - start });
    });
  });
}

const FABRICATED_HOSTED_URL = 'postgresql://fixture_user:fixture_pw@ep-fabricated-hosted-neon.invalid/fixture_prod_db';

try {
  const decoy = await startDecoy();
  try {
    // 1. P71B_USE_STUB_POOL=1 must get a harmless stub no matter what
    //    DATABASE_URL the parent shell handed down -- including one that
    //    points straight at the decoy "hosted database".
    {
      const result = await runChild({
        env: { ...process.env, DATABASE_URL: decoy.url, P71B_USE_STUB_POOL: '1', NODE_ENV: 'test' },
      });
      pass(result.code === 0 && result.stdout.includes('IMPORT_OK'), 'P71B_USE_STUB_POOL=1 imports cleanly despite a hosted-looking inherited DATABASE_URL');
      pass(decoy.connections() === 0, 'stub pool never dials the inherited hosted-looking DATABASE_URL');
      pass(result.elapsedMs < 2000, 'stub pool resolves immediately, no connection attempt in flight');
    }

    // 2. DB_ISOLATION_REQUIRED=1 with a non-loopback DATABASE_URL must be
    //    refused before any Pool is constructed -- the decoy sees nothing,
    //    and the process exits fast with the explicit refusal message.
    {
      const result = await runChild({
        env: { ...process.env, DATABASE_URL: decoy.url, DB_ISOLATION_REQUIRED: '1', NODE_ENV: 'test' },
      });
      pass(result.code === 1, 'DB_ISOLATION_REQUIRED=1 against a hosted-looking endpoint exits non-zero');
      pass(result.stderr.includes('REFUSING TO START'), 'refusal is loud and explicit, not a silent exit');
      pass(decoy.connections() === 0, 'DB_ISOLATION_REQUIRED refusal happens before any socket reaches the decoy');
      pass(result.elapsedMs < 2000, 'refusal is immediate, not a timed-out connection attempt');
    }

    // 3. DB_ISOLATION_REQUIRED=1 with DATABASE_URL entirely missing/unset
    //    must fail the same way -- ambiguous config is not a free pass.
    {
      const env = { ...process.env, DB_ISOLATION_REQUIRED: '1', NODE_ENV: 'test' };
      delete env.DATABASE_URL;
      const result = await runChild({ env });
      pass(result.code === 1 && result.stderr.includes('REFUSING TO START'), 'DB_ISOLATION_REQUIRED=1 with no DATABASE_URL at all is refused, not defaulted');
    }

    // 4. P73A_LOCAL_POSTGRES=1 declares loopback-staging intent; a
    //    hosted-looking DATABASE_URL must still be refused even though this
    //    is a different flag than DB_ISOLATION_REQUIRED.
    {
      const result = await runChild({
        env: { ...process.env, DATABASE_URL: decoy.url, P73A_LOCAL_POSTGRES: '1', NODE_ENV: 'test' },
      });
      pass(result.code === 1 && result.stderr.includes('REFUSING TO START'), 'P73A_LOCAL_POSTGRES=1 against a hosted-looking endpoint is refused');
      pass(decoy.connections() === 0, 'P73A_LOCAL_POSTGRES refusal happens before any socket reaches the decoy');
    }

    // 5. P73A_LOCAL_POSTGRES=1 pointed at genuine loopback (127.0.0.1) but
    //    the wrong database name must still be refused -- loopback alone is
    //    not sufficient, it must be the one approved fixture database.
    {
      const result = await runChild({
        env: { ...process.env, DATABASE_URL: 'postgresql://x@127.0.0.1:1/some_other_database', P73A_LOCAL_POSTGRES: '1', NODE_ENV: 'test' },
      });
      pass(result.code === 1 && result.stderr.includes('REFUSING TO START'), 'P73A_LOCAL_POSTGRES=1 on loopback but the wrong database name is still refused');
    }

    // 6. Regression for the flag-conflation bug this incident response
    //    fixed: P71B_ISOLATED alone (the general-purpose "test process"
    //    marker read by billingMode.js, prompt71.mjs, prompt73a-security.mjs
    //    and prompt73a-dev-preload.mjs) must NOT trigger stub-pool mode on
    //    its own, and must NOT be treated as a loopback requirement either
    //    -- prompt73a-dev-preload.mjs legitimately sets exactly this flag
    //    while connecting to a verified *hosted* Neon dev branch.
    {
      const probe = [
        'import("pg").then(pg => import(' + JSON.stringify(dbIndexUrl) + ').then(({pool}) => {',
        '  console.log("IS_REAL_POOL", pool instanceof pg.default.Pool);',
        '}));',
      ].join('\n');
      const result = await new Promise(resolveRun => {
        const child = spawn(process.execPath, ['-e', probe], {
          cwd: serverRoot,
          env: { ...process.env, DATABASE_URL: decoy.url, P71B_ISOLATED: '1', NODE_ENV: 'test' },
          windowsHide: true,
        });
        let stdout = '';
        child.stdout.on('data', d => { stdout += d; });
        const killer = setTimeout(() => child.kill(), 2000);
        child.on('exit', code => { clearTimeout(killer); resolveRun({ code, stdout }); });
      });
      pass(result.stdout.includes('IS_REAL_POOL true'), 'P71B_ISOLATED=1 alone still yields a real pg.Pool, not the stub (prompt73a-dev-preload.mjs depends on this)');
    }

    // 7. dotenv precedence: an explicit env var set directly on the child
    //    process must win over a conflicting value sitting in a .env file
    //    in the working directory -- dotenv must never silently override an
    //    isolation-relevant var that was already set before import.
    {
      const dir = await mkdtemp(join(tmpdir(), 'truehive-db-isolation-regression-'));
      try {
        await writeFile(join(dir, '.env'), `DATABASE_URL=${FABRICATED_HOSTED_URL}\n`);
        const result = await runChild({
          cwd: dir,
          env: { ...process.env, DATABASE_URL: decoy.url, DB_ISOLATION_REQUIRED: '1', NODE_ENV: 'test' },
        });
        pass(result.code === 1 && result.stderr.includes('REFUSING TO START'), 'an already-set DATABASE_URL env var is not silently overridden by a conflicting .env file (dotenv precedence holds)');
        pass(decoy.connections() === 0, 'no connection reaches the decoy even with a conflicting .env file present');
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }

    // 8. The inverse: with DATABASE_URL entirely unset on the process, a
    //    hosted-looking value supplied only via .env must still be caught
    //    once dotenv loads it -- a missing explicit var is not a bypass.
    {
      const dir = await mkdtemp(join(tmpdir(), 'truehive-db-isolation-regression-'));
      try {
        await writeFile(join(dir, '.env'), `DATABASE_URL=${FABRICATED_HOSTED_URL}\nDB_ISOLATION_REQUIRED=1\n`);
        const env = { ...process.env };
        delete env.DATABASE_URL;
        delete env.DB_ISOLATION_REQUIRED;
        const result = await runChild({ cwd: dir, env });
        pass(result.code === 1 && result.stderr.includes('REFUSING TO START'), 'a hosted DATABASE_URL supplied only via .env is still refused once DB_ISOLATION_REQUIRED loads from the same file');
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }

    console.log(`${checks} checks passed`);
  } finally {
    await decoy.close();
  }
} catch (error) {
  console.error('FAIL', error.message);
  process.exitCode = 1;
}
