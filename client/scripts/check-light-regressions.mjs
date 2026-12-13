#!/usr/bin/env node
// Prompt 102b Part 0 — mechanically finds every CSS declaration changed by the
// dark-mode commits (d61d7c9, 23c2af9, and anything since) whose *light-mode*
// resolved value no longer equals the pre-102 literal. Compares against
// BASE_REF (the last commit before any dark-mode work) using `git show`, so
// it needs no running app and no screenshots.
//
// Usage: node client/scripts/check-light-regressions.mjs [--base <ref>]
//
// For each CSS file in FILES: extracts every (selector, property) pair from
// both the BASE_REF version and the current working-tree version, resolves
// every var(--token[, fallback]) and color-mix(in srgb, A P%, B) in the new
// value against the LIGHT (:root, not :root[data-theme="dark"]) token table,
// then compares colors found in the old literal against colors found in the
// resolved new value, channel-by-channel, with a small tolerance for
// harmless rounding. Anything outside tolerance is reported as a regression.
import { execSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..', '..'); // client/scripts -> client -> repo root

const args = process.argv.slice(2);
const baseIdx = args.indexOf('--base');
const BASE_REF = baseIdx !== -1 ? args[baseIdx + 1] : '18db144';

// Every CSS file touched by d61d7c9 or 23c2af9. Extend this list as later
// parts convert more files, so this script keeps catching regressions.
const CSS_FILES = [
  'client/src/styles/account.css',
  'client/src/styles/distance-slider.css',
  'client/src/styles/find-your-hive.css',
  'client/src/styles/globals.css',
  'client/src/styles/hive-invite.css',
  'client/src/styles/hivecard.css',
  'client/src/styles/home-redesign.css',
  'client/src/styles/memberprofile.css',
  'client/src/styles/messages.css',
  'client/src/styles/myhives.css',
  'client/src/styles/post.css',
  'client/src/styles/profile.css',
  'client/src/styles/safety.css',
  'client/src/styles/search.css',
  'client/src/styles/upgrade-sheet.css',
  'client/src/styles/hive-chat.css',
  'client/src/styles/hive-dashboard-layout.css',
  'client/src/styles/hive-home.css',
  'client/src/styles/hive.css',
  // Prompt 102b Parts 1-2.
  'client/src/styles/hive-plans.css',
  'client/src/styles/hive-members.css',
  'client/src/styles/hive-tasks.css',
  'client/src/styles/create-hive.css',
  'client/src/styles/admin-reports.css',
  // Prompt 102d.
  'client/src/styles/hive-docs.css',
  'client/src/styles/hive-checkins.css',
  'client/src/styles/hive-find-time.css',
  'client/src/styles/hive-goals.css',
  'client/src/styles/hive-ideas.css',
  'client/src/styles/hive-itinerary.css',
  'client/src/styles/hive-mentorship.css',
  'client/src/styles/hive-opportunities.css',
  'client/src/styles/hive-rides.css',
  'client/src/styles/hive-signup-lists.css',
  'client/src/styles/hive-split-costs.css',
  'client/src/styles/gender-policy.css',
  'client/src/styles/hive-chat-redesign.css',
  'client/src/styles/hive-manage-reports.css',
  'client/src/styles/hive-manage-rooms.css',
  'client/src/styles/hive-analytics.css',
  'client/src/styles/hive-manage-tools.css',
  'client/src/styles/hive-coffee-chats.css',
  'client/src/styles/apply-role-sheet.css',
  'client/src/styles/hive-requests.css',
  'client/src/styles/hive-media.css',
  'client/src/styles/signup.css',
  'client/src/styles/auth-simple.css',
  'client/src/styles/truehive-brand.css',
  'client/src/styles/settings-nav.css',
  'client/src/styles/settings-billing.css',
  'client/src/styles/network.css',
  'client/src/styles/onboarding-sequence.css',
  'client/src/styles/onboarding-progress.css',
  'client/src/styles/welcome.css',
  'client/src/styles/admin-funnel.css',
  'client/src/styles/admin-newsletter.css',
  'client/src/styles/billing.css',
  'client/src/styles/hive-about.css',
  'client/src/styles/hive-onboarding-page.css',
  'client/src/styles/ceremony.css',
  'client/src/styles/hive-plan-detail.css',
  'client/src/styles/hive-discovery.css',
  'client/src/styles/hive-workspace.css',
  'client/src/styles/profile-setup.css',
  'client/src/styles/area-location-input.css',
  'client/src/styles/category-deep-dive.css',
  'client/src/styles/hive-tools-hub.css',
  'client/src/styles/home.css',
];

// Token-defining files: their *light* (:root, not :root[data-theme="dark"])
// custom-property declarations feed the resolver.
const TOKEN_FILES = [
  'client/src/styles/globals.css',
  'client/src/styles/home-redesign.css',
  'client/src/styles/hive-dashboard-layout.css',
];

function gitShow(ref, relPath) {
  try {
    return execSync(`git show ${ref}:${relPath}`, { encoding: 'utf8', cwd: REPO_ROOT, maxBuffer: 20 * 1024 * 1024 });
  } catch {
    return null;
  }
}

function readWorkingTree(relPath) {
  const p = join(REPO_ROOT, relPath);
  if (!existsSync(p)) return null;
  return readFileSync(p, 'utf8');
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

// Brace-counting rule extractor. Returns [{ selector, body }] for every
// leaf rule (a block whose header doesn't start with '@') at any nesting
// depth — so rules inside @media are still found, keyed by their own
// (un-prefixed) selector.
function extractRules(cssRaw) {
  const css = stripComments(cssRaw);
  const rules = [];
  const stack = [];
  let headerStart = 0;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '{') {
      const header = css.slice(headerStart, i).trim();
      const isAtRule = header.startsWith('@');
      stack.push({ header, isAtRule, bodyStart: i + 1 });
      headerStart = i + 1;
    } else if (ch === '}') {
      const top = stack.pop();
      if (top && !top.isAtRule) {
        rules.push({ selector: top.header.replace(/\s+/g, ' '), body: css.slice(top.bodyStart, i) });
      }
      headerStart = i + 1;
    }
  }
  return rules;
}

function parseDeclarations(body) {
  const map = new Map();
  for (const raw of body.split(';')) {
    const decl = raw.trim();
    if (!decl) continue;
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim();
    const value = decl.slice(colonIdx + 1).trim();
    if (prop) map.set(prop, value);
  }
  return map;
}

// selector+property -> value, last occurrence wins (matches CSS cascade for
// equal-specificity repeats within one file).
function buildDeclMap(css) {
  const map = new Map();
  for (const { selector, body } of extractRules(css)) {
    for (const [prop, value] of parseDeclarations(body)) {
      map.set(`${selector}\u0000${prop}`, value);
    }
  }
  return map;
}

// ── Light token table ───────────────────────────────────────────────────────
function buildLightTokens() {
  const tokens = new Map();
  for (const relPath of TOKEN_FILES) {
    const content = readWorkingTree(relPath);
    if (!content) continue;
    for (const { selector, body } of extractRules(content)) {
      // Only the plain light block. Prompt 107's :root[data-surface="app"]
      // (Notebook, signed-in routes only) and the [data-direction="workbench"]
      // blocks are intentional design changes, so they're skipped on
      // purpose; the plain :root block they sit on top of is what public
      // pages read, and this check keeps holding it to its pre-102 values.
      if (selector !== ':root') continue;
      for (const [prop, value] of parseDeclarations(body)) {
        if (prop.startsWith('--')) tokens.set(prop, value);
      }
    }
  }
  return tokens;
}

// ── var() / color-mix() resolver ────────────────────────────────────────────
function resolveVars(value, tokens, depth = 0) {
  if (depth > 10) return value;
  const varRe = /var\(\s*(--[a-zA-Z0-9-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/;
  let m;
  let out = value;
  let guard = 0;
  while ((m = varRe.exec(out)) && guard++ < 20) {
    const [full, name, fallback] = m;
    let replacement;
    if (tokens.has(name)) replacement = resolveVars(tokens.get(name), tokens, depth + 1);
    else if (fallback !== undefined) replacement = resolveVars(fallback, tokens, depth + 1);
    else replacement = full; // unresolvable; leave as-is, will show up as a mismatch
    out = out.slice(0, m.index) + replacement + out.slice(m.index + full.length);
  }
  return out;
}

function parseColor(str) {
  str = str.trim();
  if (str === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  let m = /^#([0-9a-fA-F]{3})$/.exec(str);
  if (m) {
    const [r, g, b] = m[1].split('').map(c => parseInt(c + c, 16));
    return { r, g, b, a: 1 };
  }
  m = /^#([0-9a-fA-F]{6})$/.exec(str);
  if (m) {
    const h = m[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
  }
  m = /^#([0-9a-fA-F]{8})$/.exec(str);
  if (m) {
    const h = m[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: parseInt(h.slice(6, 8), 16) / 255 };
  }
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\)$/.exec(str);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] !== undefined ? +m[4] : 1 };
  return null;
}

function splitTopLevel(str, sep) {
  const parts = [];
  let depth = 0, cur = '';
  for (const ch of str) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === sep && depth === 0) { parts.push(cur); cur = ''; }
    else cur += ch;
  }
  parts.push(cur);
  return parts;
}

// Evaluates every color-mix(in srgb, A P%, B [Q%]) call in `value`,
// innermost first. A/B may themselves be resolved colors or nested
// color-mix results by the time this runs (var() already substituted).
function resolveColorMix(value) {
  const callRe = /color-mix\(([^()]*)\)/; // no nested parens left once vars are gone
  let out = value;
  let guard = 0;
  let m;
  while ((m = callRe.exec(out)) && guard++ < 20) {
    const inner = m[1];
    const parts = splitTopLevel(inner, ',').map(s => s.trim());
    // parts[0] is "in srgb" (or similar); parts[1], parts[2] are the two colors,
    // each optionally followed by a percentage.
    const colorParts = parts.slice(1);
    const parsed = colorParts.map(p => {
      const pm = /^(.*?)(?:\s+([\d.]+)%)?$/.exec(p.trim());
      return { colorStr: pm[1].trim(), pct: pm[2] !== undefined ? +pm[2] : null };
    });
    let [c1, c2] = parsed;
    if (c1.pct == null && c2.pct == null) { c1.pct = 50; c2.pct = 50; }
    else if (c1.pct == null) c1.pct = 100 - c2.pct;
    else if (c2.pct == null) c2.pct = 100 - c1.pct;
    const col1 = parseColor(c1.colorStr);
    const col2 = parseColor(c2.colorStr);
    let replacement;
    if (!col1 || !col2) {
      replacement = 'UNRESOLVED(' + inner + ')';
    } else {
      const total = c1.pct + c2.pct;
      const f1 = total > 0 ? c1.pct / total : 0.5;
      const f2 = total > 0 ? c2.pct / total : 0.5;
      const pm1 = { r: col1.r * col1.a, g: col1.g * col1.a, b: col1.b * col1.a, a: col1.a };
      const pm2 = { r: col2.r * col2.a, g: col2.g * col2.a, b: col2.b * col2.a, a: col2.a };
      const a = pm1.a * f1 + pm2.a * f2;
      const pr = pm1.r * f1 + pm2.r * f2, pg = pm1.g * f1 + pm2.g * f2, pb = pm1.b * f1 + pm2.b * f2;
      const result = a > 0 ? { r: pr / a, g: pg / a, b: pb / a, a } : { r: 0, g: 0, b: 0, a: 0 };
      replacement = `rgba(${Math.round(result.r)},${Math.round(result.g)},${Math.round(result.b)},${+result.a.toFixed(4)})`;
    }
    out = out.slice(0, m.index) + replacement + out.slice(m.index + m[0].length);
  }
  return out;
}

// Design D (Prompt 111): Hive headings moved from a literal Cormorant stack
// to var(--th-font-display), which resolves in light mode to the same
// Cormorant face with Georgia as an extra fallback. Collapse every
// Cormorant stack to one form so that swap isn't reported as a change —
// only the fallback list differs, never the face on screen. Narrow on
// purpose: any other font change still compares as before.
const CORMORANT_STACK_RE = /'Cormorant Garamond'(?:\s*,\s*(?:Georgia|serif|'Times New Roman'))*/g;
function resolveLight(value, tokens) {
  return resolveColorMix(resolveVars(value, tokens)).replace(CORMORANT_STACK_RE, "'Cormorant Garamond'");
}

// Extracts every color-looking substring from a (possibly shorthand) value,
// in order, plus the "skeleton" (value with each color blanked out) so two
// values can be compared structurally once colors are set aside.
const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\btransparent\b/g;
function extractColors(value) {
  const colors = [...value.matchAll(COLOR_RE)].map(m => m[0]);
  const skeleton = value.replace(COLOR_RE, '\u0001').replace(/\s+/g, ' ').trim();
  return { colors, skeleton };
}

function colorDiff(a, b) {
  const ca = parseColor(a), cb = parseColor(b);
  if (!ca || !cb) return a.trim() === b.trim() ? 0 : Infinity;
  return Math.max(Math.abs(ca.r - cb.r), Math.abs(ca.g - cb.g), Math.abs(ca.b - cb.b), Math.abs((ca.a ?? 1) - (cb.a ?? 1)) * 255);
}
const TOLERANCE = Number(process.env.LIGHT_TOL ?? 30);
function colorsClose(a, b, tol = TOLERANCE) {
  return colorDiff(a, b) <= tol;
}

// ── Main ─────────────────────────────────────────────────────────────────
const tokens = buildLightTokens();
console.log(`Light token table: ${tokens.size} tokens from ${TOKEN_FILES.join(', ')}\n`);

let totalChanged = 0;
let totalRegressions = 0;
const regressions = [];

for (const relPath of CSS_FILES) {
  const oldContent = gitShow(BASE_REF, relPath);
  const newContent = readWorkingTree(relPath);
  if (oldContent == null || newContent == null) {
    console.log(`(skip, missing at one side) ${relPath}`);
    continue;
  }
  const oldMap = buildDeclMap(oldContent);
  const newMap = buildDeclMap(newContent);
  for (const [key, oldValue] of oldMap) {
    if (!newMap.has(key)) continue; // rule/selector removed entirely — handled by design (e.g. dark-only blocks), not a light regression
    const newValueRaw = newMap.get(key);
    if (newValueRaw.replace(/\s+/g, ' ').trim() === oldValue.replace(/\s+/g, ' ').trim()) continue; // unchanged text
    totalChanged++;
    const resolved = resolveLight(newValueRaw, tokens);
    const resolvedNorm = resolved.replace(/\s+/g, ' ').trim();
    const oldNorm = resolveLight(oldValue, tokens).replace(/\s+/g, ' ').trim();
    if (resolvedNorm === oldNorm) continue; // resolves back to the same literal — fine

    const oldX = extractColors(oldNorm);
    const newX = extractColors(resolvedNorm);
    let colorMismatch = false;
    let maxDiff = 0;
    if (oldX.skeleton !== newX.skeleton) {
      colorMismatch = true; maxDiff = Infinity; // structural change beyond just the color(s) — flag for review
    } else if (oldX.colors.length !== newX.colors.length) {
      colorMismatch = true; maxDiff = Infinity;
    } else {
      for (let i = 0; i < oldX.colors.length; i++) {
        const d = colorDiff(oldX.colors[i], newX.colors[i]);
        maxDiff = Math.max(maxDiff, d);
        if (d > TOLERANCE) colorMismatch = true;
      }
    }
    if (colorMismatch) {
      totalRegressions++;
      const [selector, prop] = key.split('\u0000');
      regressions.push({ file: relPath, selector, prop, oldRaw: oldValue.replace(/\s+/g, ' ').trim(), old: oldNorm, newRaw: newValueRaw.replace(/\s+/g, ' ').trim(), resolved: resolvedNorm, maxDiff });
    }
  }
}

console.log(`Declarations changed (text differs from ${BASE_REF}): ${totalChanged}`);
console.log(`Light-mode regressions found (tolerance ${TOLERANCE}/255 per channel): ${totalRegressions}\n`);
regressions.sort((a, b) => b.maxDiff - a.maxDiff);
for (const r of regressions) {
  console.log(`[${r.file}] ${r.selector} { ${r.prop} }`);
  console.log(`  old (pre-102):      ${r.oldRaw}${r.oldRaw !== r.old ? `  (resolves to: ${r.old})` : ''}`);
  console.log(`  new (as written):   ${r.newRaw}`);
  console.log(`  new resolved light: ${r.resolved}`);
  console.log('');
}
process.exit(regressions.length > 0 ? 1 : 0);
