// Shared localStorage-backed draft persistence for Hive Chat and standalone
// Direct Messages. Every key is namespaced by the authenticated user's id so
// one account never sees another's unsent text on a shared browser, and
// clearDraftsForUser lets logout sweep exactly (and only) the departing
// account's drafts.
//
// Every call is wrapped so a disabled, full, or otherwise unavailable
// localStorage degrades to "no persistence" rather than throwing — the
// in-memory draft state the caller already holds keeps working either way.

const HIVE_PREFIX = 'truehive-chat-draft:v1:';
const DM_PREFIX   = 'truehive-dm-draft:v1:';
const MAX_AGE_MS  = 30 * 24 * 60 * 60 * 1000; // 30 days

export function hiveDraftKey(userId, hiveId, channelId) {
  return `${HIVE_PREFIX}${userId ?? ''}:${hiveId ?? ''}:${channelId ?? ''}`;
}

export function dmDraftKey(userId, conversationId) {
  return `${DM_PREFIX}${userId ?? ''}:${conversationId ?? ''}`;
}

export function loadDraft(key) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    return typeof parsed?.text === 'string' ? parsed.text : '';
  } catch {
    return '';
  }
}

// picks (Prompt 125) are the mention and room-link choices for this text:
// ids and labels only. Drafts saved before picks existed load with none.
export function saveDraft(key, text, picks) {
  try {
    if (!text) { window.localStorage.removeItem(key); return; }
    const entry = { text, savedAt: Date.now() };
    if (picks && (picks.people?.length || picks.groups?.length || picks.rooms?.length)) entry.picks = picks;
    window.localStorage.setItem(key, JSON.stringify(entry));
  } catch { /* storage unavailable/full — in-memory state still works */ }
}

export function loadDraftPicks(key) {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) ?? 'null');
    return parsed && typeof parsed.picks === 'object' ? parsed.picks : null;
  } catch {
    return null;
  }
}

export function clearDraft(key) {
  try { window.localStorage.removeItem(key); } catch { /* ignore */ }
}

// Bulk-hydrate every room draft for one Hive in a single pass, so the rail's
// draft indicator (and the composer itself) are correct before the member
// has switched to every room this session — returns { [channelId]: text }.
export function scanHiveDrafts(userId, hiveId) {
  const found = {};
  try {
    const needle = `${HIVE_PREFIX}${userId ?? ''}:${hiveId ?? ''}:`;
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(needle)) continue;
      const text = loadDraft(key);
      if (text) found[key.slice(needle.length)] = text;
    }
  } catch { /* storage unavailable — nothing to hydrate */ }
  return found;
}

// Picks for every room draft in one Hive — returns { [channelId]: picks }.
export function scanHiveDraftPicks(userId, hiveId) {
  const found = {};
  try {
    const needle = `${HIVE_PREFIX}${userId ?? ''}:${hiveId ?? ''}:`;
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(needle)) continue;
      const picks = loadDraftPicks(key);
      if (picks) found[key.slice(needle.length)] = picks;
    }
  } catch { /* storage unavailable — nothing to hydrate */ }
  return found;
}

// Same idea for the DM conversation list — returns { [conversationId]: text }.
export function scanDmDrafts(userId) {
  const found = {};
  try {
    const needle = `${DM_PREFIX}${userId ?? ''}:`;
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(needle)) continue;
      const text = loadDraft(key);
      if (text) found[key.slice(needle.length)] = text;
    }
  } catch { /* storage unavailable — nothing to hydrate */ }
  return found;
}

// Removes every draft (both Hive and DM) belonging to one user — called on
// logout so the next account on this browser never sees them.
export function clearDraftsForUser(userId) {
  if (!userId) return;
  try {
    const toRemove = [];
    for (const prefix of [HIVE_PREFIX, DM_PREFIX]) {
      const needle = `${prefix}${userId}:`;
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key?.startsWith(needle)) toRemove.push(key);
      }
    }
    toRemove.forEach(key => window.localStorage.removeItem(key));
  } catch { /* ignore */ }
}

// Drops drafts older than the retention window, regardless of owner — run
// once per mount so abandoned drafts don't accumulate forever.
export function sweepExpiredDrafts() {
  try {
    const stale = [];
    for (const prefix of [HIVE_PREFIX, DM_PREFIX]) {
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (!key?.startsWith(prefix)) continue;
        try {
          const parsed = JSON.parse(window.localStorage.getItem(key));
          if (!parsed?.savedAt || Date.now() - parsed.savedAt > MAX_AGE_MS) stale.push(key);
        } catch { stale.push(key); }
      }
    }
    stale.forEach(key => window.localStorage.removeItem(key));
  } catch { /* ignore */ }
}
