// Prompt 125 — client rules for group mentions and #room links.
//
// Stored text holds ":hive-room-<channel_id>:" and never a room's name. The
// composer and edit box show "#Room name" instead and keep which label meant
// which room beside the text (and in the draft), so a plain "#general" the
// person typed without choosing it stays plain text, the same as a typed
// "@everyone". labelAppears mirrors server/src/lib/chatMentions.js.

export const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const ROOM_TOKEN_SOURCE = `:hive-room-(${UUID}):`;
export const roomTokenPattern = () => new RegExp(ROOM_TOKEN_SOURCE, 'gi');
export const roomToken = id => `:hive-room-${String(id).toLowerCase()}:`;
export const UNAVAILABLE_ROOM = '#unavailable room';
export const MAX_TYPED = 2000;

const escapeRe = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function withoutCode(text) {
  return String(text ?? '')
    .replace(/```[\s\S]*?(```|$)/g, m => ' '.repeat(m.length))
    .replace(/`[^`\n]*`/g, m => ' '.repeat(m.length));
}

// "@label" as a whole word, outside code, case-insensitive.
export function labelAppears(text, label) {
  if (!label) return false;
  return new RegExp(`(^|[^\\w@])@${escapeRe(label)}(?![\\w])`, 'iu').test(withoutCode(text));
}

export function groupLabel(group) {
  if (!group) return '';
  if (group.kind === 'everyone') return 'everyone';
  if (group.kind === 'here') return 'here';
  if (group.kind === 'admins') return 'Admins';
  return group.label ?? '';
}

export const groupKey = group => (group.kind === 'role' ? `role:${group.role_id ?? group.roleId}` : group.kind);

// Rooms the viewer can see, keyed by lower-case id. Pair chats never count.
export function roomIndex(channels) {
  const map = new Map();
  for (const channel of channels ?? []) {
    if (channel?.channel_id && (channel.kind ?? 'room') === 'room' && !channel.archived_at) {
      map.set(String(channel.channel_id).toLowerCase(), channel);
    }
  }
  return map;
}

export const roomLabel = room => (room ? `#${room.name}` : UNAVAILABLE_ROOM);

// Plain text for places that can't link: reply quotes, copied text, a Plan's
// description. "#Name" for rooms the viewer can see, else "#unavailable room".
export function roomTokensToText(text, rooms) {
  if (!text) return text ?? '';
  return String(text).replace(roomTokenPattern(), (_, id) => roomLabel(rooms?.get(id.toLowerCase())));
}

// Stored → edit box. Each token becomes its label; picks remember the id so
// a room the viewer can't see keeps its token when saved unchanged.
export function storedToComposer(text, rooms) {
  const picks = [];
  const out = String(text ?? '').replace(roomTokenPattern(), (_, rawId) => {
    const id = rawId.toLowerCase();
    const room = rooms?.get(id);
    let label = roomLabel(room);
    // Two different unavailable rooms must not share one label.
    if (!room && picks.some(p => p.label === label && p.id !== id)) label = `${UNAVAILABLE_ROOM} ${picks.length + 1}`;
    if (!picks.some(p => p.id === id)) picks.push({ label, id });
    return label;
  });
  return { text: out, picks };
}

// Composer → stored. Only chosen labels, as whole words, longest first.
export function composerToStored(text, picks) {
  let out = String(text ?? '');
  const sorted = [...(picks ?? [])].sort((a, b) => b.label.length - a.label.length);
  for (const { label, id } of sorted) {
    const re = new RegExp(`(^|[^\\w#])${escapeRe(label)}(?![\\w-])`, 'giu');
    out = out.replace(re, (_, lead) => lead + roomToken(id));
  }
  return out;
}

export const picksInText = (text, picks) => (picks ?? []).filter(p =>
  new RegExp(`(^|[^\\w#])${escapeRe(p.label)}(?![\\w-])`, 'iu').test(String(text ?? '')));

// Is the caret in a markdown link's text or address?
function insideLink(before) {
  const open = before.lastIndexOf('[');
  if (open > before.lastIndexOf(']')) return true;
  const address = before.lastIndexOf('](');
  return address !== -1 && address > before.lastIndexOf(')');
}

// What the person is typing at the caret: an "@" or "#" at the start of a
// word. Multi-word queries are allowed so "Lead Des" finds "Lead Designer";
// the caller closes the menu when nothing matches. "# " (a heading) and a
// "#" inside a link never open the room menu.
export function mentionTrigger(before) {
  const candidates = [];
  const at = /(?:^|\s)@([^@#\n]{0,40})$/.exec(before);
  if (at && !/^\s/.test(at[1]) && !/\s{2}/.test(at[1])) candidates.push({ kind: '@', query: at[1], start: before.length - at[1].length - 1 });
  const hash = /(?:^|\s)#([^#@\n]{0,40})$/.exec(before);
  if (hash && !/^\s/.test(hash[1]) && !/\s{2}/.test(hash[1]) && !insideLink(before)) {
    candidates.push({ kind: '#', query: hash[1], start: before.length - hash[1].length - 1 });
  }
  // The marker nearest the caret wins ("@everyone see #side" is a room search).
  return candidates.sort((a, b) => b.start - a.start)[0] ?? null;
}

// Case-insensitive: every word of the query starts a word of the label, in
// order, or the label contains the whole query.
export function matchesQuery(label, query) {
  const l = String(label ?? '').toLowerCase();
  const q = String(query ?? '').toLowerCase().trim();
  if (!q) return true;
  if (l.includes(q)) return true;
  const words = l.split(/[\s\-_]+/);
  const parts = q.split(/\s+/);
  let at = 0;
  for (const part of parts) {
    const found = words.findIndex((word, index) => index >= at && word.startsWith(part));
    if (found === -1) return false;
    at = found + 1;
  }
  return true;
}

// Replace the trigger at the caret with the chosen text plus a space.
export function applyPick(value, caret, trigger, insert) {
  const before = value.slice(0, caret);
  const after = value.slice(caret);
  const head = before.slice(0, trigger.start) + insert + ' ';
  return { value: head + after.replace(/^ /, ''), caret: head.length };
}

// Draft shape: old drafts were plain text; new ones carry picks beside it.
export function emptyPicks() {
  return { people: [], groups: [], rooms: [] };
}
export function normalisePicks(raw) {
  const picks = emptyPicks();
  if (!raw || typeof raw !== 'object') return picks;
  for (const p of Array.isArray(raw.people) ? raw.people : []) {
    if (p && typeof p.name === 'string' && typeof p.id === 'string') picks.people.push({ name: p.name, id: p.id });
  }
  for (const g of Array.isArray(raw.groups) ? raw.groups : []) {
    if (g && ['everyone', 'here', 'admins', 'role'].includes(g.kind) && typeof g.label === 'string') {
      picks.groups.push({ kind: g.kind, label: g.label, ...(g.kind === 'role' && typeof g.roleId === 'string' ? { roleId: g.roleId } : {}) });
    }
  }
  for (const r of Array.isArray(raw.rooms) ? raw.rooms : []) {
    if (r && typeof r.label === 'string' && new RegExp(`^${UUID}$`, 'i').test(r.id ?? '')) picks.rooms.push({ label: r.label, id: r.id.toLowerCase() });
  }
  return picks;
}

// What to send for the text as it stands now.
export function outgoingMentions(text, picks) {
  const people = [...new Set((picks?.people ?? []).filter(p => String(text).includes('@' + p.name)).map(p => p.id))];
  const seen = new Set();
  const groups = [];
  for (const g of picks?.groups ?? []) {
    const key = g.kind === 'role' ? `role:${g.roleId}` : g.kind;
    if (seen.has(key) || !labelAppears(text, g.label)) continue;
    seen.add(key);
    groups.push(g.kind === 'role' ? { kind: 'role', roleId: g.roleId } : { kind: g.kind });
  }
  return { people, groups };
}
