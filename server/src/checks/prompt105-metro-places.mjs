// Prompt 105 Part D.2 — pure text check, no DB connection of any kind.
// Parses the metro seed migration as text and asserts the named LA/Orange
// County cities (and a handful of other major-metro sanity checks) have a
// row resolving to the right metro_key.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const seedPath = path.join(__dirname, '../db/migrations/007_seed_metros.sql');
const sql = readFileSync(seedPath, 'utf8');

// Matches: (normalize_place('City Name') || '|' || lower('ST'), 'Display', 'ST', 'metro-key', 'kind')
const rowRe = /normalize_place\('([^']+)'\)\s*\|\|\s*'\|'\s*\|\|\s*lower\('([A-Z]{2})'\),\s*'([^']+)',\s*'[A-Z]{2}',\s*'([a-z0-9-]+)',\s*'(city|neighborhood|metro)'/g;

const rows = [];
let m;
while ((m = rowRe.exec(sql))) {
  rows.push({ cityKey: m[1], state: m[2], display: m[3], metroKey: m[4], kind: m[5] });
}

function hasCity(name, metroKey, state = null) {
  return rows.some(r => r.display.toLowerCase() === name.toLowerCase() &&
    r.metroKey === metroKey && (!state || r.state === state));
}

const LA_OC_CITIES = [
  'Carson', 'Long Beach', 'Torrance', 'Compton', 'Gardena', 'Inglewood',
  'Lakewood', 'Downey', 'Whittier', 'Pomona', 'Lancaster', 'Palmdale',
  'Santa Clarita', 'Glendale', 'Pasadena', 'Burbank', 'Irvine', 'Anaheim',
  'Santa Ana', 'Huntington Beach', 'Costa Mesa', 'Newport Beach',
  'Fullerton', 'Orange', 'San Pedro', 'Wilmington',
];

const OTHER_METRO_CHECKS = [
  { name: 'San Diego', metroKey: 'san-diego' },
  { name: 'San Francisco', metroKey: 'san-francisco' },
  { name: 'San Jose', metroKey: 'san-jose' },
  { name: 'Sacramento', metroKey: 'sacramento' },
  { name: 'Fresno', metroKey: 'fresno' },
];

const missingLA = LA_OC_CITIES.filter(c => !hasCity(c, 'los-angeles'));
const missingOther = OTHER_METRO_CHECKS.filter(c => !hasCity(c.name, c.metroKey));

console.log(`Parsed ${rows.length} metro_places rows from 007_seed_metros.sql.`);
console.log(`LA/Orange County cities checked: ${LA_OC_CITIES.length}, missing: ${missingLA.length}`);
if (missingLA.length) console.log('  Missing (resolve to los-angeles):', missingLA.join(', '));
console.log(`Other metro sanity checks: ${OTHER_METRO_CHECKS.length}, missing: ${missingOther.length}`);
if (missingOther.length) console.log('  Missing:', missingOther.map(c => `${c.name} (${c.metroKey})`).join(', '));

if (missingLA.length || missingOther.length) {
  console.log('\nFAIL — missing places above.');
  process.exit(1);
} else {
  console.log('\nPASS — all checked places present.');
}
