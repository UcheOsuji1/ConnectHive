// Prompt 116: proves screen 05 (the story step) stays put until the member
// presses Continue or Skip, and always shows the story their answer picks.
//
//   node client/scripts/check-story-stays.mjs [distDir]
//
// With no distDir it builds the client into a temp folder first (same-origin
// API, no PostHog). Everything under /api/ is answered by a small stateful
// mock of the onboarding endpoints, so no database is touched. PUT /state is
// delayed (PUT_DELAY_MS) like a real round-trip, because a zero-latency mock
// hides anything that happens "while the save is in flight".
//
// Cases (Friends + Career, S1 = "Some interests, but not everything"):
//   click      click Continue on screen 04
//   enter      focus Continue on screen 04 and press Enter
//   dblclick   double-click Continue on screen 04 (1440 and 390 wide)
//   second     the same run again without Restart, on a journey whose
//              stories_shown already holds the story from the first pass
//   continue05 press Continue on screen 05 itself and watch what renders
//              between the click and the next screen
//   guard      a click inside 400ms of screen 05 entering is ignored; Back
//              to 04 and Continue shows the same story and still moves on
// Each run is done in preview (?preview=1, the way Uche ran it) and as a
// regular member.
//
// For 8s after screen 05 appears, the screen and story id are logged every
// 250ms. A case fails if the screen leaves 05, the story changes, or the
// story isn't the one the S1 answer picks (social.circles). Exit 1 on any
// failure.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CLIENT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await import(pathToFileURL(path.join(CLIENT, 'node_modules/playwright/index.mjs')).href);
const { buildRoute, resolvePrimaryPurpose } = await import(pathToFileURL(path.join(CLIENT, 'src/pages/onboarding/route.js')).href);
const { STORIES } = await import(pathToFileURL(path.join(CLIENT, 'src/pages/onboarding/stories.js')).href);

const PUT_DELAY_MS = 450;
const EXPECTED = 'social.circles';
const PORT = 4416;

let DIST = process.argv[2];
if (!DIST) {
  DIST = path.join(os.tmpdir(), 'th-check-story-stays-dist');
  console.log(`Building client into ${DIST} ...`);
  execSync(`npx vite build --outDir "${DIST}" --emptyOutDir`, {
    cwd: CLIENT, stdio: 'ignore', env: { ...process.env, VITE_API_URL: '', VITE_POSTHOG_KEY: '' },
  });
}

const server = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png' };
  res.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(PORT, r));

// Headline (joined) -> story id, so the log names ids, not prose.
// Spaces are dropped on both sides: the two headline lines are separate
// spans, so textContent runs them together.
const squash = t => t.replace(/\s+/g, '');
const HEADLINE_TO_ID = Object.fromEntries(Object.entries(STORIES).map(([id, s]) => [squash((s.headline ?? []).join('')), id]));
function storyIdFromHeadline(text) {
  if (!text) return null;
  if (text.startsWith('You’re building')) return 'insight.circles';
  return HEADLINE_TO_ID[squash(text)] ?? `?${text.slice(0, 40)}`;
}

// ── Stateful mock of /api/app-onboarding ──────────────────────────────
function freshJourney(preview) {
  return {
    journeyId: 'j-p116', version: 'v1', status: 'active', currentScreen: 'welcome', purposes: [], route: buildRoute({ purposes: [] }),
    stepIndex: 0, primaryPurpose: null, isPreview: preview, storiesShown: [], storyByStep: {}, identity: null, savedHiveIds: [],
    hiveDraft: null, planChoice: null, alertOptIn: false, responses: {}, resumed: false,
  };
}
function journeyView(j) { return JSON.parse(JSON.stringify(j)); }

async function mount(page, state) {
  await page.route(/\/api\//, async (r) => {
    const req = r.request();
    const u = new URL(req.url());
    const method = req.method();
    const body = req.postData() ? JSON.parse(req.postData()) : {};
    const json = (obj, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(obj) });
    const j = state.journey;

    if (u.pathname === '/api/auth/me') {
      return json({ user: { userId: 'u-p116', email: 'tester@example.com', fullName: 'Test Member', accessStatus: 'active', hasProfile: true,
        appOnboardingV2: true, onboarding: { needed: true, status: 'active' }, consentComplete: true, needsConsent: false, role: 'admin' } });
    }
    if (u.pathname === '/api/app-onboarding' && method === 'GET') {
      j.resumed = j.currentScreen !== 'welcome';
      return json(journeyView(j));
    }
    if (u.pathname === '/api/app-onboarding' && method === 'DELETE') {
      state.journey = freshJourney(j.isPreview);
      return json({ ok: true });
    }
    if (u.pathname === '/api/app-onboarding/state' && method === 'PUT') {
      state.puts.push({ at: Date.now(), body });
      await new Promise(res => setTimeout(res, PUT_DELAY_MS));
      if (body.purposes !== undefined) {
        j.purposes = body.purposes;
        j.primaryPurpose = resolvePrimaryPurpose(j.purposes, j.responses.U2?.answer ?? null);
        j.route = buildRoute({ purposes: j.purposes, primaryPurpose: j.primaryPurpose });
      }
      if (body.stepIndex !== undefined && body.stepIndex >= j.route.length) return json({ error: 'outside route' }, 400);
      if (body.currentScreen !== undefined) j.currentScreen = body.currentScreen;
      if (body.stepIndex !== undefined) j.stepIndex = body.stepIndex;
      if (body.storiesShown !== undefined) j.storiesShown = body.storiesShown;
      if (body.storyByStep !== undefined) j.storyByStep = body.storyByStep;
      return json(journeyView(j));
    }
    const ans = u.pathname.match(/^\/api\/app-onboarding\/answers\/(\w+)$/);
    if (ans && method === 'PUT') {
      j.responses[ans[1]] = body.skipped ? { answer: null, skipped: true } : { answer: body.answer, skipped: false };
      return json({ ok: true });
    }
    return json({});
  });
}

// In-page recorder: every 25ms, note which screen and story are showing.
const RECORDER = `
  window.__p116 = [];
  const t0 = performance.now();
  let last = '';
  setInterval(() => {
    const shell = document.querySelector('.onb-shell');
    const scr = shell ? ([...shell.classList].find(c => c.startsWith('onb-shell-')) || '').replace('onb-shell-', '') : '';
    const h1 = document.querySelector('.onb-story-h1');
    const head = h1 ? h1.textContent.replace(/\\s+/g, ' ').trim() : '';
    const key = scr + '|' + head;
    if (key !== last) { last = key; window.__p116.push({ t: Math.round(performance.now() - t0), scr, head }); }
  }, 25);
`;

async function sampleStory(page, ms, every = 250) {
  const log = [];
  const start = Date.now();
  while (Date.now() - start < ms) {
    log.push(await page.evaluate(() => {
      const shell = document.querySelector('.onb-shell');
      const scr = shell ? ([...shell.classList].find(c => c.startsWith('onb-shell-')) || '').replace('onb-shell-', '') : '';
      const h1 = document.querySelector('.onb-story-h1');
      return { scr, head: h1 ? h1.textContent.replace(/\s+/g, ' ').trim() : '' };
    }).then(x => ({ t: Date.now() - start, screen: x.scr, story: x.scr === 'story' ? x.head : null })));
    await page.waitForTimeout(every);
  }
  return log.map(x => ({ ...x, story: x.screen === 'story' ? storyIdFromHeadline(x.story) : null }));
}

async function runToScreen04(page, preview) {
  await page.goto(`http://localhost:${PORT}/onboarding${preview ? '?preview=1' : ''}`, { waitUntil: 'networkidle' });
  await page.locator('.onb-shell-welcome .onb-primary-btn').click();
  await page.locator('.onb-shell-purpose').waitFor();
  await page.waitForTimeout(500);
  { const c = page.locator('.onb-purpose-card', { hasText: 'Meaningful friendships' }); if (await c.getAttribute('aria-pressed') !== 'true') await c.click(); }
  { const c = page.locator('.onb-purpose-card', { hasText: 'Career opportunities' }); if (await c.getAttribute('aria-pressed') !== 'true') await c.click(); }
  await page.locator('.onb-shell-purpose .onb-primary-btn:visible').first().click();
  await page.locator('.onb-shell-life_chapter').waitFor();
  await page.waitForTimeout(500);
  await page.locator('.onb-shell-life_chapter .onb-skip-link').first().click();
  await page.locator('.onb-shell-question').waitFor();
  await page.waitForTimeout(500);
  await page.locator('.onb-option-row', { hasText: 'Some interests, but not everything' }).click();
}

async function continueOn04(page, how) {
  const btn = page.locator('.onb-shell-question .onb-primary-btn:visible').first();
  if (how === 'enter') { await btn.focus(); await page.keyboard.press('Enter'); }
  else if (how === 'dblclick') await btn.dblclick();
  else await btn.click();
  await page.locator('.onb-shell-story').waitFor({ timeout: 5000 });
}

const results = [];
function judge(name, log, extra = {}) {
  const onStory = log.filter(x => x.screen === 'story');
  const ids = [...new Set(onStory.map(x => x.story))];
  const left = log.some(x => x.screen !== 'story');
  const problems = [];
  if (left) problems.push(`left screen 05 without a click (at ${log.find(x => x.screen !== 'story').t}ms → ${log.find(x => x.screen !== 'story').screen})`);
  if (ids.length > 1) problems.push(`story changed on screen: ${ids.join(' → ')}`);
  if (ids[0] !== EXPECTED) problems.push(`showed ${ids[0]}, answer picks ${EXPECTED}`);
  if (extra.problem) problems.push(extra.problem);
  results.push({ name, ok: problems.length === 0, problems, ids });
  const compact = log.map(x => `${x.t}ms ${x.screen}${x.story ? `:${x.story}` : ''}`).join(', ');
  console.log(`\n[${problems.length ? 'FAIL' : 'PASS'}] ${name}\n  ${compact}${problems.length ? `\n  → ${problems.join('\n  → ')}` : ''}`);
}

const browser = await chromium.launch();
async function newPage(preview, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  await ctx.addInitScript(RECORDER);
  const page = await ctx.newPage();
  const state = { journey: freshJourney(preview), puts: [] };
  page.on('pageerror', e => console.log('  pageerror:', e.message));
  await mount(page, state);
  return { ctx, page, state };
}

for (const preview of [true, false]) {
  const tag = preview ? 'preview' : 'member';
  for (const how of ['click', 'enter', 'dblclick']) {
    const { ctx, page } = await newPage(preview);
    await runToScreen04(page, preview);
    await continueOn04(page, how);
    judge(`${tag} / ${how} Continue on 04`, await sampleStory(page, 8000));
    await ctx.close();
  }

  // Phone: screen 05's Continue sits where screen 04's did, so a double-tap
  // is the click-through case that matters most.
  {
    const { ctx, page } = await newPage(preview, { width: 390, height: 844 });
    await runToScreen04(page, preview);
    await continueOn04(page, 'dblclick');
    judge(`${tag} / 390px dblclick Continue on 04`, await sampleStory(page, 8000));
    await ctx.close();
  }

  // second pass: finish 05 once, then go round again without Restart.
  {
    const { ctx, page, state } = await newPage(preview);
    await runToScreen04(page, preview);
    await continueOn04(page, 'click');
    await page.waitForTimeout(800);
    await page.locator('.onb-shell-story .onb-primary-btn:visible').first().click();
    await page.locator('.onb-shell-story').waitFor({ state: 'detached', timeout: 5000 });
    Object.assign(state.journey, { currentScreen: 'welcome', stepIndex: 0 });
    await runToScreen04(page, preview);
    await continueOn04(page, 'click');
    judge(`${tag} / second pass, stories_shown = ${JSON.stringify(state.journey.storiesShown)}`, await sampleStory(page, 8000));
    await ctx.close();
  }

  // continue05: what renders between pressing Continue on 05 and the next screen.
  {
    const { ctx, page } = await newPage(preview);
    await runToScreen04(page, preview);
    await continueOn04(page, 'click');
    const before = await sampleStory(page, 1500);
    await page.evaluate(() => { window.__p116 = []; });
    await page.locator('.onb-shell-story .onb-primary-btn:visible').first().click();
    await page.locator('.onb-shell-story').waitFor({ state: 'detached', timeout: 5000 });
    await page.waitForTimeout(200);
    const trail = (await page.evaluate(() => window.__p116)).map(x => ({ ...x, story: x.scr === 'story' ? storyIdFromHeadline(x.head) : null }));
    const storiesDuringExit = [...new Set(trail.filter(x => x.scr === 'story').map(x => x.story))];
    const shownId = before.find(x => x.story)?.story;
    const flashed = storiesDuringExit.filter(id => id !== shownId);
    console.log(`  continue05 trail: ${trail.map(x => `${x.t}ms ${x.scr}${x.story ? `:${x.story}` : ''}`).join(', ')}`);
    judge(`${tag} / Continue on 05`, before, flashed.length ? { problem: `after Continue, ${flashed.join(', ')} rendered on screen 05 before it moved on` } : {});
    await ctx.close();
  }

  // guard: a click within 400ms of screen 05 entering is ignored; one after
  // it works. Then Back → 04 → Continue shows the same story again, and
  // Continue still moves on (the one-advance ref resets per step).
  {
    const { ctx, page, state } = await newPage(preview);
    await runToScreen04(page, preview);
    await continueOn04(page, 'click');
    const btn = page.locator('.onb-shell-story .onb-primary-btn:visible').first();
    // Click from inside the page the moment 05 is up: Playwright's own click
    // waits for the entering animation to settle, which is past 400ms.
    const earlyAt = await page.evaluate(() => {
      const b = [...document.querySelectorAll('.onb-shell-story .onb-primary-btn')].find(x => x.offsetParent);
      b.click();
      return Math.round(performance.now());
    });
    await page.waitForTimeout(2 * PUT_DELAY_MS + 600); // Continue on 05 saves twice: storiesShown, then the step
    const stayed = await page.locator('.onb-shell-story').count() === 1;
    if (!stayed) {
      const name = `${tag} / 400ms guard, then Back and Continue`, problem = 'a click inside the 400ms guard moved off screen 05';
      results.push({ name, ok: false, problems: [problem], ids: [] });
      console.log(`\n[FAIL] ${name}\n  → ${problem}`);
      await ctx.close();
      continue;
    }
    const first = await sampleStory(page, 1000);
    await page.locator('.onb-shell-story .onb-back-btn:visible').first().click();
    await page.locator('.onb-shell-question').waitFor();
    await page.waitForTimeout(600);
    await continueOn04(page, 'click');
    const again = await sampleStory(page, 1000);
    await btn.click();
    const moved = await page.locator('.onb-shell-story').waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false);
    const problem = [
      again[0]?.story !== first[0]?.story && `Back then Continue showed ${again[0]?.story}, first visit showed ${first[0]?.story}`,
      !moved && 'Continue after Back → 04 → 05 did not move on',
      JSON.stringify(state.journey.storyByStep) !== JSON.stringify({ 4: EXPECTED }) && `story_by_step saved as ${JSON.stringify(state.journey.storyByStep)}`,
    ].filter(Boolean).join('; ');
    judge(`${tag} / 400ms guard, then Back and Continue`, [...first, ...again], problem ? { problem } : {});
    await ctx.close();
  }
}

await browser.close();
server.close();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} cases passed.`);
process.exit(failed.length ? 1 : 0);
