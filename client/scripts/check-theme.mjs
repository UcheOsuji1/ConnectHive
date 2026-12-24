#!/usr/bin/env node
// Prompt 102b Part 3 — lints a CSS file for raw colors outside the --th-*
// token system. A signed-in page is "clean" when every color-bearing
// declaration resolves through a --th-* token (or a documented, explicitly
// marked exception) instead of a literal hex/rgb/hsl value, so dark mode
// gets it for free from globals.css's :root[data-theme="dark"] block.
//
// Usage:
//   node client/scripts/check-theme.mjs                 # checks CONVERTED_FILES
//   node client/scripts/check-theme.mjs <file> [file...] # checks exactly these
//
// A literal is allowed only when the *same line* (or the line directly
// above it) carries a `/* dm-fixed: <reason> */` comment — for chrome that
// must stay visually fixed regardless of theme (a scrim over a user photo,
// a spinner matching an unconverted neighbor, a deliberately always-dark
// decorative card). Every other literal outside a :root block is reported.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..', '..');

// Files this dark-mode pass (102b Parts 1-2) is converting. Add a file here
// once it passes with zero violations, so this script keeps catching a
// future raw-color regression in it. This intentionally does NOT include
// the earlier Group A/B/Hive-shell files converted before Part 3 existed —
// those were accepted without this linter and re-auditing them retroactively
// is a separate task, not what running check:theme on new work means.
const CONVERTED_FILES = [
  'client/src/styles/discovery-engine.css',
  'client/src/styles/hive-chat.css',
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
  'client/src/styles/myhives.css',
  'client/src/styles/hivecard.css',
  'client/src/styles/safety.css',
  'client/src/styles/settings-nav.css',
  'client/src/styles/settings-billing.css',
  'client/src/styles/profile.css',
  'client/src/styles/messages.css',
  'client/src/styles/find-your-hive.css',
  'client/src/styles/network.css',
  'client/src/styles/onboarding-sequence.css',
  // Prompt 120.
  'client/src/styles/onboarding-fix.css',
  'client/src/styles/onboarding-progress.css',
  'client/src/styles/welcome.css',
  'client/src/styles/admin-funnel.css',
  'client/src/styles/admin-newsletter.css',
  'client/src/styles/billing.css',
  'client/src/styles/hive.css',
  'client/src/styles/post.css',
  'client/src/styles/hive-about.css',
  'client/src/styles/hive-onboarding-page.css',
  'client/src/styles/ceremony.css',
  'client/src/styles/hive-plan-detail.css',
  'client/src/styles/hive-dashboard-layout.css',
  'client/src/styles/hive-home.css',
  'client/src/styles/hive-discovery.css',
  'client/src/styles/hive-workspace.css',
  'client/src/styles/profile-setup.css',
  'client/src/styles/area-location-input.css',
  // Prompt 110 — app onboarding v2 (not hive_onboarding's own files above).
  'client/src/styles/app-onboarding.css',
  // Prompt 119.
  'client/src/styles/identity-card.css',
  'client/src/styles/category-deep-dive.css',
  'client/src/styles/hive-invite.css',
  'client/src/styles/hive-tools-hub.css',
  'client/src/styles/account.css',
  'client/src/styles/memberprofile.css',
  'client/src/styles/search.css',
  'client/src/styles/distance-slider.css',
  'client/src/styles/upgrade-sheet.css',
  'client/src/styles/home.css',
  'client/src/styles/home-redesign.css',
  // Design B (Prompt 109).
  'client/src/styles/hive-card.css',
];

// Shadows/filters are ambient depth cues, not surface/text/border color —
// this codebase leaves them as raw rgba(0,0,0,x) in every already-shipped
// file (profile.css, hive.css, post.css, ...), so flagging them here would
// fail files that were already reviewed and accepted.
const SKIP_PROPS = new Set(['box-shadow', 'text-shadow', '-webkit-box-shadow', 'filter', 'backdrop-filter']);

function readWorkingTree(relPath) {
  const p = join(REPO_ROOT, relPath);
  if (!existsSync(p)) return null;
  return readFileSync(p, 'utf8');
}

// Brace-counting rule extractor (mirrors check-light-regressions.mjs).
// Returns [{ selector, body, bodyStartLine }] for every leaf rule, at any
// nesting depth, with comments stripped but line numbers preserved so
// violations can be reported with a real line number.
function extractRules(cssRaw) {
  // Strip comments but keep line counts stable by blanking non-newline chars.
  const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));
  const rules = [];
  const stack = [];
  let headerStart = 0;
  let line = 1;
  const lineAt = new Array(css.length);
  for (let i = 0; i < css.length; i++) {
    lineAt[i] = line;
    if (css[i] === '\n') line++;
  }
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '{') {
      const header = css.slice(headerStart, i).trim();
      const isAtRule = header.startsWith('@');
      stack.push({ header, isAtRule, bodyStart: i + 1, bodyStartLine: lineAt[i + 1] ?? line });
      headerStart = i + 1;
    } else if (ch === '}') {
      const top = stack.pop();
      if (top && !top.isAtRule) {
        rules.push({
          selector: top.header.replace(/\s+/g, ' '),
          body: css.slice(top.bodyStart, i),
          bodyStartLine: top.bodyStartLine,
        });
      }
      headerStart = i + 1;
    }
  }
  return rules;
}

const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\([^)]*\)/g;

function findViolations(relPath, cssRaw) {
  const lines = cssRaw.split('\n');
  const violations = [];
  for (const { selector, body, bodyStartLine } of extractRules(cssRaw)) {
    if (/^:root\b/.test(selector)) continue; // token definitions live here
    let searchPos = 0;
    for (const raw of body.split(';')) {
      // Track raw's real start position in body (not indexOf(raw) in
      // isolation, which can match an earlier identical declaration) so the
      // line number below is always this specific occurrence's line.
      const startPos = body.indexOf(raw, searchPos);
      searchPos = startPos + raw.length + 1; // +1 for the ';' this split ate
      const decl = raw.trim();
      if (!decl) continue;
      const colonIdx = decl.indexOf(':');
      if (colonIdx === -1) continue;
      const prop = decl.slice(0, colonIdx).trim();
      if (SKIP_PROPS.has(prop)) continue;
      const value = decl.slice(colonIdx + 1).trim();
      const matches = [...value.matchAll(COLOR_RE)];
      if (matches.length === 0) continue;
      // Locate the declaration's line by counting newlines up to where its
      // trimmed content actually starts (skipping raw's own leading
      // whitespace/newline, which otherwise undercounts by one line).
      const declContentStart = startPos + (raw.length - raw.trimStart().length);
      const declLine = bodyStartLine + (body.slice(0, declContentStart).match(/\n/g) || []).length;
      const thisLine = lines[declLine - 1] ?? '';
      const prevLine = lines[declLine - 2] ?? '';
      const exempt = /\/\*\s*dm-fixed\b[^*]*\*\//.test(thisLine) || /\/\*\s*dm-fixed\b[^*]*\*\//.test(prevLine);
      if (exempt) continue;
      for (const m of matches) {
        violations.push({ file: relPath, selector, prop, value, color: m[0], line: declLine });
      }
    }
  }
  return violations;
}

const argFiles = process.argv.slice(2);
const files = argFiles.length > 0 ? argFiles : CONVERTED_FILES;

let total = 0;
for (const relPath of files) {
  const content = readWorkingTree(relPath);
  if (content == null) {
    console.log(`(skip, not found) ${relPath}`);
    continue;
  }
  const violations = findViolations(relPath, content);
  if (violations.length === 0) {
    console.log(`OK    ${relPath}`);
    continue;
  }
  total += violations.length;
  console.log(`FAIL  ${relPath} — ${violations.length} raw color(s) outside tokens`);
  for (const v of violations) {
    console.log(`  ${relPath}:${v.line}  ${v.selector} { ${v.prop}: ${v.value} }  -> ${v.color}`);
  }
}

console.log(`\n${total === 0 ? 'check:theme passed' : `check:theme found ${total} raw color(s)`} across ${files.length} file(s).`);
if (total === 0) {
  console.log('Mark a deliberately theme-fixed literal with /* dm-fixed: <reason> */ on its own line or the line above to allowlist it.');
}
process.exit(total > 0 ? 1 : 0);
