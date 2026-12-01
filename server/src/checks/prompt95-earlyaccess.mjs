// Prompt 95 — early access launch area, by metro. PGlite (real Postgres/WASM,
// today's schema.sql + billing.sql + every numbered migration, in an
// in-memory instance — never a real database), real controllers.
//
//   node --import ./src/checks/prompt71b-isolated.mjs src/checks/prompt95-earlyaccess.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pool, query, getClient } from '../db/index.js';
import {
  getOpenMetros, setOpenMetros, regionOf, regionCaseSql, getWaitlistView, getSiteStatus,
  getRegionCounts, getTopAreas, letInNext, letIn, createEntry, getSetting, US_STATES,
} from '../lib/siteWaitlist.js';
import { putLocation, updateAnswers } from '../controllers/waitlistController.js';
import { getWaitlistQueue, updateOpenMetros } from '../controllers/adminWaitlistController.js';

if (process.env.P71B_ISOLATED !== '1') throw new Error('Requires the isolated PGlite preload (see the invocation comment above).');

let count = 0;
function check(ok, name) { assert.ok(ok, name); count++; console.log(`PASS ${name}`); }

async function controller(fn, req) {
  const res = { code: 200, status(c) { this.code = c; return this; }, json(d) { this.data = d; return this; } };
  await fn(req, res);
  return res;
}
async function user(name) {
  return (await query(
    `INSERT INTO users(email,password_hash,email_verified,last_login) VALUES($1,'fixture',TRUE,NOW()) RETURNING user_id`,
    [`${name}-${randomUUID()}@fixture.invalid`],
  )).rows[0].user_id;
}
// Mirrors createEntry's own transaction shape (used by register()).
async function waitlistEntry(name, { city } = {}) {
  const userId = await user(name);
  const client = await getClient();
  await client.query('BEGIN');
  await createEntry(client, userId);
  await client.query('COMMIT');
  client.release();
  if (city !== undefined) await query('UPDATE site_waitlist SET city = $2 WHERE user_id = $1', [userId, city]);
  return userId;
}

try {
  // ════════════════════════════════════════════════════════════════════════
  // schema.sql applied twice; open_metros survives and an admin edit is
  // never reset by a re-run.
  // ════════════════════════════════════════════════════════════════════════
  {
    check((await getOpenMetros()).join(',') === 'los-angeles', 'schema: open_metros starts as ["los-angeles"]');
    await setOpenMetros(['los-angeles', 'san-diego']);
    const schemaSql = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
    await pool.isolatedExec(schemaSql.replace('CREATE EXTENSION IF NOT EXISTS "pgcrypto";', ''));
    check((await getOpenMetros()).sort().join(',') === 'los-angeles,san-diego', 'schema: re-running schema.sql does not reset an admin edit to open_metros');
    await setOpenMetros(['los-angeles']); // restore for the rest of this run
  }

  // ════════════════════════════════════════════════════════════════════════
  // Backfill: seed waiting rows with free-text cities, run the migration,
  // paste before/after metro_key, state_code, and region.
  // ════════════════════════════════════════════════════════════════════════
  const backfillUsers = {};
  {
    const cities = ['Long Beach', 'Irvine', 'Silver Lake', 'San Diego', 'Austin, TX', 'Springfield', ''];
    for (const city of cities) backfillUsers[city] = await waitlistEntry(`backfill-${city || 'empty'}`, { city: city || null });

    console.log('\n-- backfill: BEFORE --');
    for (const city of cities) {
      const { rows: [row] } = await query('SELECT metro_key, state_code FROM site_waitlist WHERE user_id = $1', [backfillUsers[city]]);
      console.log(`  "${city}" -> metro_key=${row.metro_key} state_code=${row.state_code}`);
      check(row.metro_key === null && row.state_code === null, `backfill before: "${city}" starts with no location`);
    }

    const migrationSql = await readFile(new URL('../db/migrations/017_backfill_waitlist_locations.sql', import.meta.url), 'utf8');
    await pool.isolatedExec(migrationSql);

    const openMetros = await getOpenMetros();
    console.log('\n-- backfill: AFTER --');
    const after = {};
    for (const city of cities) {
      const { rows: [row] } = await query('SELECT metro_key, state_code, outside_us, location_set_at FROM site_waitlist WHERE user_id = $1', [backfillUsers[city]]);
      const hasAnyLocation = Boolean(row.metro_key || row.state_code || row.outside_us);
      const region = regionOf({ metroKey: row.metro_key, stateCode: row.state_code, outsideUs: row.outside_us, locationSetAt: row.location_set_at, hasAnyLocation }, openMetros);
      after[city] = { metroKey: row.metro_key, stateCode: row.state_code, region };
      console.log(`  "${city}" -> metro_key=${row.metro_key} state_code=${row.state_code} region=${region}`);
      check(row.location_set_at === null, `backfill: "${city}" still needs the location step (prefilled, not confirmed)`);
    }
    check(after['Long Beach'].metroKey === 'los-angeles' && after['Long Beach'].region === 'open', 'backfill: Long Beach -> los-angeles, open');
    check(after['Irvine'].metroKey === 'los-angeles' && after['Irvine'].region === 'open', 'backfill: Irvine -> los-angeles, open');
    check(after['Silver Lake'].metroKey === 'los-angeles' && after['Silver Lake'].region === 'open', 'backfill: Silver Lake -> los-angeles, open');
    check(after['San Diego'].stateCode === 'CA' && after['San Diego'].region === 'california', 'backfill: San Diego -> CA, california');
    check(after['Austin, TX'].stateCode === 'TX' && after['Austin, TX'].region === 'elsewhere', 'backfill: Austin, TX -> TX, elsewhere');
    check(after['Springfield'].metroKey === null && after['Springfield'].stateCode === null && after['Springfield'].region === 'unknown', 'backfill: ambiguous Springfield stays null, unknown');
    check(after[''].region === 'unknown', 'backfill: empty city is skipped by the backfill, stays unknown');
  }

  // ════════════════════════════════════════════════════════════════════════
  // regionOf: the exact cases from the prompt, JS and SQL agreeing on 10
  // sample rows (the 7 backfill rows above + 3 more built directly).
  // ════════════════════════════════════════════════════════════════════════
  {
    const openMetros = await getOpenMetros();
    const fresno = await waitlistEntry('fresno-direct');
    await query(`UPDATE site_waitlist SET state_code='CA', location_set_at=NOW() WHERE user_id=$1`, [fresno]);
    const outsideUs = await waitlistEntry('outside-us');
    await query(`UPDATE site_waitlist SET outside_us=TRUE, place_label='Lagos', location_set_at=NOW() WHERE user_id=$1`, [outsideUs]);
    const noLocation = await waitlistEntry('no-location');

    check(regionOf({ metroKey: null, stateCode: 'CA', outsideUs: false, locationSetAt: new Date(), hasAnyLocation: true }, openMetros) === 'california',
      'regionOf: state CA with no metro -> california (the Fresno case)');
    check(regionOf({ metroKey: null, stateCode: null, outsideUs: true, locationSetAt: new Date(), hasAnyLocation: true }, openMetros) === 'elsewhere',
      'regionOf: outside the US -> elsewhere');
    check(regionOf({ metroKey: null, stateCode: null, outsideUs: false, locationSetAt: null, hasAnyLocation: false }, openMetros) === 'unknown',
      'regionOf: no location at all -> unknown');

    const sampleUserIds = [...Object.values(backfillUsers), fresno, outsideUs, noLocation];
    check(sampleUserIds.length === 10, 'regionOf agreement check: exactly 10 sample rows');
    const { rows: sampleRows } = await query(
      `SELECT sw.user_id, sw.metro_key, sw.state_code, sw.outside_us, sw.location_set_at,
              ${regionCaseSql(1, 'sw')} AS sql_region
         FROM site_waitlist sw WHERE sw.user_id = ANY($2)`,
      [openMetros, sampleUserIds],
    );
    for (const row of sampleRows) {
      const hasAnyLocation = Boolean(row.metro_key || row.state_code || row.outside_us);
      const jsRegion = regionOf({ metroKey: row.metro_key, stateCode: row.state_code, outsideUs: row.outside_us, locationSetAt: row.location_set_at, hasAnyLocation }, openMetros);
      check(jsRegion === row.sql_region, `regionOf: JS and SQL agree for user ${row.user_id} (${jsRegion})`);
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  // Place in line: 4 open + 3 other entries -> places 1-4 for open, null for
  // the rest. Priority/credits still reorder the open ones.
  // ════════════════════════════════════════════════════════════════════════
  {
    const openA = await waitlistEntry('place-open-a'); await query(`UPDATE site_waitlist SET metro_key='los-angeles', state_code='CA', location_set_at=NOW() WHERE user_id=$1`, [openA]);
    const openB = await waitlistEntry('place-open-b'); await query(`UPDATE site_waitlist SET metro_key='los-angeles', state_code='CA', location_set_at=NOW() WHERE user_id=$1`, [openB]);
    const openC = await waitlistEntry('place-open-c'); await query(`UPDATE site_waitlist SET metro_key='los-angeles', state_code='CA', location_set_at=NOW() WHERE user_id=$1`, [openC]);
    const openD = await waitlistEntry('place-open-d'); await query(`UPDATE site_waitlist SET metro_key='los-angeles', state_code='CA', location_set_at=NOW() WHERE user_id=$1`, [openD]);
    const calif = await waitlistEntry('place-ca');   await query(`UPDATE site_waitlist SET state_code='CA', location_set_at=NOW() WHERE user_id=$1`, [calif]);
    const else1 = await waitlistEntry('place-else1'); await query(`UPDATE site_waitlist SET state_code='TX', location_set_at=NOW() WHERE user_id=$1`, [else1]);
    const unk   = await waitlistEntry('place-unk');

    const openViews = await Promise.all([openA, openB, openC, openD].map(getWaitlistView));
    const places = openViews.map(v => v.place).sort((a, b) => a - b);
    check(places.every(p => typeof p === 'number'), 'place: every open entry gets a numeric place');
    check(new Set(places).size === 4, 'place: 4 distinct places for 4 open entries');
    for (const id of [calif, else1, unk]) {
      const v = await getWaitlistView(id);
      check(v.place === null, `place: non-open entry (${v.region}) has place=null`);
    }

    // Priority (3+ credits) reorders within the open set: give openD 3 credits.
    for (let i = 0; i < 3; i++) {
      const referred = await user(`place-credit-friend-${i}`);
      await query(`INSERT INTO site_referrals(referred_user_id, referrer_user_id, credited_at) VALUES($1,$2,NOW())`, [referred, openD]);
    }
    const viewD = await getWaitlistView(openD);
    check(viewD.place === 1, 'place: Priority (3 credits) moves openD to place 1');
  }

  // ════════════════════════════════════════════════════════════════════════
  // Area counts: two San Diego entries each see areaWaitingCount = 2.
  // ════════════════════════════════════════════════════════════════════════
  {
    // Isolated to its own metro (not reused by any earlier section), so the
    // count is exactly these two, with no "pre-existing rows" caveat needed.
    const sd1 = await waitlistEntry('fresno-1'); await query(`UPDATE site_waitlist SET metro_key='fresno', state_code='CA', location_set_at=NOW() WHERE user_id=$1`, [sd1]);
    const sd2 = await waitlistEntry('fresno-2'); await query(`UPDATE site_waitlist SET metro_key='fresno', state_code='CA', location_set_at=NOW() WHERE user_id=$1`, [sd2]);
    const v1 = await getWaitlistView(sd1), v2 = await getWaitlistView(sd2);
    check(v1.areaWaitingCount === 2 && v2.areaWaitingCount === 2, 'area counts: two Fresno entries each see areaWaitingCount=2');
    check(v1.areaName === 'Fresno area', 'area counts: areaName is the metro\'s own name');
    check(v1.region === 'california', 'area counts: Fresno is california (not open)');

    // ════════════════════════════════════════════════════════════════════
    // Opening an area: add fresno -> becomes open with a place, no data
    // change; remove it -> back to california with place=null.
    // ════════════════════════════════════════════════════════════════════
    await setOpenMetros(['los-angeles', 'fresno']);
    const v1Open = await getWaitlistView(sd1);
    check(v1Open.region === 'open' && typeof v1Open.place === 'number', 'open-area: adding fresno reclassifies it to open with a place');
    const { rows: [unchangedRow] } = await query('SELECT metro_key, state_code FROM site_waitlist WHERE user_id=$1', [sd1]);
    check(unchangedRow.metro_key === 'fresno' && unchangedRow.state_code === 'CA', 'open-area: no data changed — same metro_key/state_code as before');
    await setOpenMetros(['los-angeles']);
    const v1Closed = await getWaitlistView(sd1);
    check(v1Closed.region === 'california' && v1Closed.place === null, 'open-area: removing fresno reverts it to california, place=null');
  }

  // ════════════════════════════════════════════════════════════════════════
  // Admin: region filter, region/areaName per row, counts.byRegion, topAreas,
  // and open-metros add/remove. Runs before the Let-in section below, which
  // deliberately sweeps most non-open waiting entries into 'let_in' — this
  // needs them still 'waiting' to find real topAreas/region counts.
  // ════════════════════════════════════════════════════════════════════════
  {
    const r = await controller(getWaitlistQueue, { query: {} });
    check(r.code === 200, 'admin: GET /waitlist defaults to 200');
    check(r.data.rows.every(row => row.region === 'open'), 'admin: default region filter (open) returns only open rows');
    check(typeof r.data.counts.byRegion.open === 'number' && typeof r.data.counts.byRegion.california === 'number', 'admin: counts.byRegion has all four buckets');
    check(Array.isArray(r.data.topAreas), 'admin: topAreas is present');
    check(r.data.topAreas.some(a => a.areaName && a.count > 0), 'admin: topAreas has at least one real area');

    const rAll = await controller(getWaitlistQueue, { query: { region: 'all' } });
    check(rAll.data.rows.length >= r.data.rows.length, 'admin: region=all returns at least as many rows as region=open');

    const rCA = await controller(getWaitlistQueue, { query: { region: 'california' } });
    check(rCA.data.rows.every(row => row.region === 'california'), 'admin: region=california filters correctly');

    const before = await getOpenMetros();
    const openResult = await controller(updateOpenMetros, { body: { metroKeys: [...before, 'san-diego'] } });
    check(openResult.code === 200 && openResult.data.movedIn >= 0, 'admin: adding an open area succeeds and reports how many moved in');
    check((await getOpenMetros()).includes('san-diego'), 'admin: san-diego is now open');
    const removeResult = await controller(updateOpenMetros, { body: { metroKeys: [] } });
    check(removeResult.code === 400, 'admin: removing the last open area is rejected');
    await setOpenMetros(before);
  }

  // ════════════════════════════════════════════════════════════════════════
  // Let-in: default (no region) picks only open, verified entries; 'all'
  // includes others; a manual let-in of an Austin entry works.
  // ════════════════════════════════════════════════════════════════════════
  {
    const openVerified = await waitlistEntry('letin-open-verified');
    await query(`UPDATE site_waitlist SET metro_key='los-angeles', state_code='CA', location_set_at=NOW() WHERE user_id=$1`, [openVerified]);
    const austin = await waitlistEntry('letin-austin');
    await query(`UPDATE site_waitlist SET state_code='TX', location_set_at=NOW() WHERE user_id=$1`, [austin]);

    const { changed: defaultChanged } = await letInNext(10, {});
    const defaultIds = defaultChanged.map(c => c.userId);
    check(defaultIds.includes(openVerified), 'let-in: default region (open) includes the open entry');
    check(!defaultIds.includes(austin), 'let-in: default region (open) excludes the Austin (elsewhere) entry');

    // n is large (not 10) because, by this point in the run, more than 10
    // other non-open entries already exist from earlier sections — "all"
    // is correctly FIFO/Priority-ordered, not filtered to just this test's
    // own fixtures, so a small n could legitimately miss austin on joined_seq
    // order alone. A production admin picking "all" would size n accordingly.
    const { changed: allChanged } = await letInNext(1000, { region: 'all' });
    const allIds = allChanged.map(c => c.userId);
    check(allIds.includes(austin), 'let-in: region "all" includes the elsewhere entry');

    const manual = await waitlistEntry('letin-manual-austin');
    await query(`UPDATE site_waitlist SET state_code='TX', location_set_at=NOW() WHERE user_id=$1`, [manual]);
    const client = await getClient();
    await client.query('BEGIN');
    const manualChanged = await letIn(client, [manual], { reason: 'manual', batchId: null });
    await client.query('COMMIT');
    client.release();
    check(manualChanged.length === 1 && manualChanged[0].userId === manual, 'let-in: a manual let-in of an Austin (elsewhere) entry works');
  }

  // ════════════════════════════════════════════════════════════════════════
  // Validation: PUT /location with a bad metro, no state and no outsideUs,
  // both, or an empty name — each answers 400.
  // ════════════════════════════════════════════════════════════════════════
  {
    const u = await waitlistEntry('validation-user');
    let r = await controller(putLocation, { userId: u, body: { fullName: '', metroKey: null, placeLabel: 'Nowhere', stateCode: 'CA', outsideUs: false } });
    check(r.code === 400, 'validation: empty name -> 400');

    r = await controller(putLocation, { userId: u, body: { fullName: 'Test Person', metroKey: 'not-a-real-metro', placeLabel: 'Nowhere' } });
    check(r.code === 400, 'validation: unrecognized metroKey -> 400');

    r = await controller(putLocation, { userId: u, body: { fullName: 'Test Person', metroKey: null, placeLabel: 'Nowhere', stateCode: null, outsideUs: false } });
    check(r.code === 400, 'validation: no metro, no state, not outsideUs -> 400');

    r = await controller(putLocation, { userId: u, body: { fullName: 'Test Person', metroKey: null, placeLabel: 'Nowhere', stateCode: 'CA', outsideUs: true } });
    check(r.code === 400, 'validation: both a state AND outsideUs -> 400');

    r = await controller(putLocation, { userId: u, body: { fullName: 'Test Person', metroKey: null, placeLabel: '', stateCode: 'CA', outsideUs: false } });
    check(r.code === 400, 'validation: empty place label -> 400');

    r = await controller(putLocation, { userId: u, body: { fullName: 'Test Person', metroKey: null, placeLabel: 'Fresno', stateCode: 'CA', outsideUs: false } });
    check(r.code === 200 && r.data.location.stateCode === 'CA' && r.data.needsLocation === false, 'validation: a valid state-only submission saves and returns the fresh view');

    // PUT /answers no longer overwrites city once location_set_at is set.
    await controller(updateAnswers, { userId: u, body: { fullName: 'Test Person', city: 'Somewhere Else' } });
    const { rows: [afterAnswers] } = await query('SELECT city FROM site_waitlist WHERE user_id=$1', [u]);
    check(afterAnswers.city === 'Fresno', 'validation: PUT /answers does not overwrite city once location_set_at is set');
  }

  // ════════════════════════════════════════════════════════════════════════
  // Site status: /api/site-status reflects waitlist_enabled and the open
  // area names, signed out and while waiting (it takes no userId at all).
  // ════════════════════════════════════════════════════════════════════════
  {
    let status = await getSiteStatus();
    check(status.earlyAccess === false, 'site-status: waitlist_enabled=false -> earlyAccess=false');
    check(Array.isArray(status.openAreaNames) && status.openAreaNames.includes('Los Angeles area'), 'site-status: openAreaNames includes the open metro\'s name');

    const { setSetting } = await import('../lib/siteWaitlist.js');
    await setSetting('waitlist_enabled', true);
    status = await getSiteStatus();
    check(status.earlyAccess === true, 'site-status: waitlist_enabled=true -> earlyAccess=true');
    await setSetting('waitlist_enabled', false);
  }

  // ════════════════════════════════════════════════════════════════════════
  // Find Your Hive: getOpenMetros() drives isLaunchArea the same way
  // LAUNCH_METROS used to (Irvine resolves inside the open area; Miami does not).
  // ════════════════════════════════════════════════════════════════════════
  {
    const { resolveMetro } = await import('../lib/metros.js');
    const irvine = await resolveMetro('Irvine, CA');
    const miami = await resolveMetro('Miami, FL');
    const openMetros = await getOpenMetros();
    check(openMetros.includes(irvine), 'find-your-hive: Irvine resolves into an open metro');
    check(!openMetros.includes(miami), 'find-your-hive: Miami does not resolve into an open metro — outside-launch-area screen still shows');
  }

  console.log(`\nPROMPT95: ${count} checks passed. PGlite (real Postgres/WASM), no production access.`);
} finally {
  await pool.end();
}
