// Design B (Prompt 109): which design direction a Hive-derived card or post
// uses, from its category name. Mirrors `designDirection` in
// server/src/lib/categoryConfig.js — only Professional Networking and
// Project Collaboration are Workbench; every other category, and anything
// unknown or missing, falls back to the default Notebook/Workshop pairing.
// Put the result on the card's root as data-direction; globals.css's
// [data-direction="workbench"] block does the rest. Keep this list in step
// with categoryConfig.js if a category's direction ever changes.
const WORKBENCH_CATEGORIES = new Set(['Professional Networking', 'Project Collaboration']);

export function hiveDirection(categoryName) {
  return WORKBENCH_CATEGORIES.has(categoryName) ? 'workbench' : 'notebook';
}
