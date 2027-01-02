// Prompt 125 — one renderer for person mentions, group mentions and #room
// links, used by plain messages, formatted (markdown) messages and threads.
//
// Markdown: this runs only on HTML that safeMarkdown has already sanitised,
// walks text nodes, and builds new nodes with textContent, so it can't add
// markup the allowlist would have refused. Text inside code, pre and links
// is left alone (a room token there becomes plain "#Name" text).
import { createContext, useContext } from 'react';
import { Link } from 'react-router-dom';
import { ChatAssetText } from './ChatAssets.jsx';
import { UNAVAILABLE_ROOM, groupLabel, roomTokenPattern } from '../../lib/chatMentions.js';

// { hiveId, rooms: Map<lowerId, channel>, myRole }
export const ChatRoomsContext = createContext(null);
export const useChatRooms = () => useContext(ChatRoomsContext);

const isWordChar = ch => !!ch && /[\p{L}\p{N}_]/u.test(ch);

function includesMe(group, myRole) {
  if (typeof group.includes_me === 'boolean') return group.includes_me;
  // Live updates carry no per-viewer answer; reload gives the exact one.
  if (group.kind === 'everyone') return true;
  if (group.kind === 'admins') return myRole === 'owner' || myRole === 'admin';
  return false;
}

// Split text into pieces: { type: 'text' | 'person' | 'group' | 'room', ... }
export function mentionPieces(text, { mentions = [], groups = [], rooms } = {}) {
  const people = (mentions ?? []).filter(m => m?.full_name)
    .map(m => ({ type: 'person', needle: '@' + m.full_name, item: m }));
  const groupNeedles = (groups ?? []).map(g => ({ type: 'group', needle: '@' + groupLabel(g), item: g }))
    .filter(g => g.needle.length > 1);
  const needles = [...people, ...groupNeedles].sort((a, b) => b.needle.length - a.needle.length);
  const pieces = [];
  let rest = String(text ?? '');
  while (rest.length) {
    let hit = null;
    for (const n of needles) {
      let from = 0;
      for (;;) {
        const i = n.type === 'group' ? rest.toLowerCase().indexOf(n.needle.toLowerCase(), from) : rest.indexOf(n.needle, from);
        if (i === -1) break;
        // Groups must be a whole word ("@everyoneelse" is not @everyone).
        const ok = n.type !== 'group' || (!isWordChar(rest[i + n.needle.length]) && (i === 0 || !/[\p{L}\p{N}_@]/u.test(rest[i - 1])));
        if (ok) { if (!hit || i < hit.i) hit = { i, n, length: n.needle.length }; break; }
        from = i + 1;
      }
    }
    const roomRe = roomTokenPattern();
    const room = roomRe.exec(rest);
    if (room && (!hit || room.index < hit.i)) hit = { i: room.index, room: room[1].toLowerCase(), length: room[0].length };
    if (!hit) { pieces.push({ type: 'text', text: rest }); break; }
    if (hit.i > 0) pieces.push({ type: 'text', text: rest.slice(0, hit.i) });
    if (hit.room) pieces.push({ type: 'room', id: hit.room, room: rooms?.get(hit.room) ?? null });
    else pieces.push({ type: hit.n.type, text: rest.slice(hit.i, hit.i + hit.length), item: hit.n.item });
    rest = rest.slice(hit.i + hit.length);
  }
  return pieces;
}

export function MentionedText({ text, mentions, groups, meId }) {
  const context = useChatRooms();
  if (!text) return text ?? null;
  const pieces = mentionPieces(text, { mentions, groups, rooms: context?.rooms });
  if (pieces.length === 1 && pieces[0].type === 'text') return <ChatAssetText text={text} />;
  return pieces.map((piece, key) => {
    if (piece.type === 'text') return <ChatAssetText key={key} text={piece.text} />;
    if (piece.type === 'person') {
      const me = piece.item.user_id === meId;
      return <Link key={key} to={me ? '/profile' : `/profile/${piece.item.user_id}`}
        className={`hc-mention${me ? ' hc-mention--me' : ''}`}>@{piece.item.full_name}</Link>;
    }
    if (piece.type === 'group') {
      const me = includesMe(piece.item, context?.myRole);
      return <span key={key} className={`hc-mention hc-mention--group${me ? ' hc-mention--me' : ''}`}>{piece.text}</span>;
    }
    if (!piece.room || !context?.hiveId) return <span key={key}>{UNAVAILABLE_ROOM}</span>;
    return <Link key={key} to={`/hive/${context.hiveId}/chat/${piece.room.channel_id}`} className="hc-room-link">
      {piece.room.access_mode && piece.room.access_mode !== 'all' ? <span aria-label="Private room" role="img">🔒</span> : null}#{piece.room.name}
    </Link>;
  });
}

// Sanitised HTML in, sanitised HTML out (only text nodes change).
export function decorateMentionsHtml(html, { mentions, groups, meId, context }) {
  if (typeof document === 'undefined' || !html) return html;
  const hasRoom = /:hive-room-/i.test(html);
  if (!hasRoom && !(mentions?.length || groups?.length)) return html;
  const template = document.createElement('template');
  template.innerHTML = html;
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const protectedText = node.parentElement?.closest('code, pre, a');
    if (protectedText) {
      // No links or highlights here, but never a raw token either.
      if (hasRoom) node.nodeValue = node.nodeValue.replace(roomTokenPattern(), (_, id) => {
        const room = context?.rooms?.get(id.toLowerCase());
        return room ? `#${room.name}` : UNAVAILABLE_ROOM;
      });
      continue;
    }
    const pieces = mentionPieces(node.nodeValue, { mentions, groups, rooms: context?.rooms });
    if (pieces.length === 1 && pieces[0].type === 'text') continue;
    node.replaceWith(...pieces.map(piece => {
      if (piece.type === 'text') return piece.text;
      if (piece.type === 'room' && (!piece.room || !context?.hiveId)) return UNAVAILABLE_ROOM;
      const el = document.createElement(piece.type === 'group' ? 'span' : 'a');
      if (piece.type === 'person') {
        const me = piece.item.user_id === meId;
        const route = me ? '/profile' : `/profile/${piece.item.user_id}`;
        el.setAttribute('href', route);
        el.setAttribute('data-hc-route', route);
        el.className = `hc-mention${me ? ' hc-mention--me' : ''}`;
        el.textContent = '@' + piece.item.full_name;
      } else if (piece.type === 'group') {
        el.className = `hc-mention hc-mention--group${includesMe(piece.item, context?.myRole) ? ' hc-mention--me' : ''}`;
        el.textContent = piece.text;
      } else {
        const route = `/hive/${context.hiveId}/chat/${piece.room.channel_id}`;
        el.setAttribute('href', route);
        el.setAttribute('data-hc-route', route);
        el.className = 'hc-room-link';
        el.textContent = (piece.room.access_mode && piece.room.access_mode !== 'all' ? '🔒' : '') + '#' + piece.room.name;
      }
      return el;
    }));
  }
  return template.innerHTML;
}
