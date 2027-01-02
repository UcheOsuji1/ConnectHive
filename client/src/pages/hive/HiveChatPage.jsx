import { icebreakers } from '../../lib/icebreakers.js';
import { useRoomAppearance } from '../../components/chat/RoomAppearance.jsx';
import { ChatAssetContext, ChatAssetText, useChatAssets } from '../../components/chat/ChatAssets.jsx';
import RoomMessagePreferences from '../../components/chat/RoomMessagePreferences.jsx';
import MessageLinkPreview, { compactResourceText } from '../../components/chat/MessageLinkPreview.jsx';
import MessageActionsDialog from '../../components/chat/MessageActionsDialog.jsx';
import { FormattedMessage, MessageFormatTools } from '../../components/chat/MessageFormatting.jsx';
import VoiceRecorder, { pauseOtherRecordings } from '../../components/chat/VoiceRecorder.jsx';
import { chatAppearanceAttributes } from '../../components/chat/chatAppearance.js';
import { useChatWallpaper } from '../../components/chat/useChatWallpaper.js';
import ChatThreadPanel from '../../components/chat/ChatThreadPanel.jsx';
import ChatSearchPanel from '../../components/chat/ChatSearchPanel.jsx';
import { DEDICATED_ROOM_TYPES, isDedicatedRoom } from '../../lib/liveRoomTypes.js';
import { LiveRoomPreview, LiveRoomIcon, useLiveRoomActivity } from '../../components/chat/LiveRoomPreview.jsx';
import { roomDisplayName } from '../../lib/roomDisplayName.js';
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useOutletContext, useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import Avatar from '../../components/Avatar.jsx';
import EmojiPicker from '../../components/EmojiPicker.jsx';
import CreatePlanModal from '../../components/plans/CreatePlanModal.jsx';
import CreateTimePollModal from '../../components/tools/CreateTimePollModal.jsx';
import '../../styles/hive-find-time.css';
import { PlanMessageCard, PollMessageCard, CreatePollModal, SuggestionMessageCard, TimePollMessageCard } from '../../components/chat/ChatCards.jsx';
import { api, apiUrl } from '../../lib/api.js';
import { socket, joinHive, leaveHive, onHiveJoinAck } from '../../lib/socket.js';
import BlockModal from '../../components/BlockModal.jsx';
import ReportModal from '../../components/ReportModal.jsx';
import HiveInviteModal from '../../components/HiveInviteModal.jsx';
import HiddenPlaceholder from '../../components/HiddenPlaceholder.jsx';
import useBlockedIds from '../../hooks/useBlockedIds.js';
import { hiveDraftKey, saveDraft, clearDraft, scanHiveDrafts, scanHiveDraftPicks, sweepExpiredDrafts } from '../../lib/draftStorage.js';
import { ChatRoomsContext, MentionedText } from '../../components/chat/ChatMentionText.jsx';
import MentionMenu, { mentionMenuItems } from '../../components/chat/MentionMenu.jsx';
import {
  applyPick, composerToStored, emptyPicks, labelAppears, matchesQuery, mentionTrigger, normalisePicks, outgoingMentions,
  picksInText, roomIndex, roomTokensToText, storedToComposer,
} from '../../lib/chatMentions.js';
import '../../styles/hive-chat.css';
import '../../styles/hive-chat-redesign.css';
import '../../styles/safety.css';

const MAX_ATTACHMENTS       = 6;
const MAX_ATTACHMENT_BYTES  = 25 * 1024 * 1024;
const AUTO_AWAY_MS          = 5 * 60 * 1000;
const CHAT_TOOL_NAMES = {
  split_costs: 'Split costs', signups: 'Sign-up lists', docs: 'Hive docs',
  goals: 'Goals', coffee_chats: 'Meet someone new', ideas: 'Ideas board',
  opportunities: 'Opportunities board',
};

// Update 3: category-aware empty-room shortcuts. Every entry maps to an
// existing trigger already wired up elsewhere in this file (seed the
// composer, open an existing modal, or link to an already-enabled tool) —
// nothing here is new functionality, and each is simply omitted (never
// shown disabled) when its own gating condition doesn't hold.
const EMPTY_SHORTCUTS = {
  'Social Groups': [
    { action: 'seed', icon: 'reply', label: 'Say hello', text: 'Hey everyone! Excited to be part of this Hive 👋' },
    { action: 'icebreaker', icon: 'thread', label: 'Start an icebreaker' },
    { action: 'plan', icon: 'calendar', label: 'Plan something fun' },
    { action: 'invite', icon: 'users', label: 'Invite members' },
  ],
  'Professional Networking': [
    { action: 'seed', icon: 'reply', label: 'Introduce yourself', text: "Hi all — glad to join. Here's a bit about me and what I'm hoping to connect on." },
    { action: 'plan', icon: 'calendar', label: 'Plan a networking event' },
    { action: 'tool', icon: 'note', label: 'Grow your professional network', toolKey: 'coffee_chats' },
    { action: 'tool', icon: 'note', label: 'Share an opportunity', toolKey: 'opportunities' },
    { action: 'invite', icon: 'users', label: 'Invite members' },
  ],
  'Travel Buddies': [
    { action: 'seed', icon: 'reply', label: 'Say hello', text: 'Hey fellow travelers! Looking forward to planning something with you.' },
    { action: 'plan', icon: 'calendar', label: 'Plan an adventure' },
    { action: 'findtime', icon: 'calendar', label: 'Find a time' },
    { action: 'invite', icon: 'users', label: 'Invite travel buddies' },
  ],
  'Project Collaboration': [
    { action: 'seed', icon: 'reply', label: 'Introduce your project', text: "Here's a quick intro to what we're building and where things stand." },
    { action: 'plan', icon: 'calendar', label: 'Create a plan' },
    { action: 'tool', icon: 'note', label: 'Set a project goal', toolKey: 'goals' },
    { action: 'tool', icon: 'note', label: 'Share a resource', toolKey: 'docs' },
    { action: 'invite', icon: 'users', label: 'Invite collaborators' },
  ],
  'Event Buddies': [
    { action: 'seed', icon: 'reply', label: 'Say hello', text: 'Hey everyone! Excited for what we have planned.' },
    { action: 'icebreaker', icon: 'thread', label: 'Start an icebreaker' },
    { action: 'plan', icon: 'calendar', label: 'Plan an adventure' },
    { action: 'invite', icon: 'users', label: 'Invite members' },
  ],
  'Specialized Groups': [
    { action: 'seed', icon: 'reply', label: 'Introduce yourself', text: 'Hi everyone, glad to be here!' },
    { action: 'icebreaker', icon: 'thread', label: 'Start an icebreaker' },
    { action: 'tool', icon: 'note', label: 'Share a resource', toolKey: 'docs' },
    { action: 'invite', icon: 'users', label: 'Invite members' },
  ],
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDay(dateStr) {
  const d         = new Date(dateStr);
  const today     = new Date();
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString())     return 'TODAY';
  if (d.toDateString() === yesterday.toDateString()) return 'YESTERDAY';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();
}

function formatTime(dateStr) {
  return new Date(dateStr).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function formatBytes(bytes) {
  if (bytes < 1024)            return `${bytes} B`;
  if (bytes < 1024 * 1024)    return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function sameDay(a, b) {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

function withinGroup(prev, curr) {
  if (!prev || prev.sender_user_id !== curr.sender_user_id) return false;
  return (new Date(curr.sent_at) - new Date(prev.sent_at)) < 5 * 60 * 1000;
}

function annotate(msgs) {
  return msgs.map((msg, i) => {
    const prev    = msgs[i - 1] ?? null;
    const showDay = !prev || !sameDay(prev.sent_at, msg.sent_at);
    const grouped = !showDay && withinGroup(prev, msg);
    return { ...msg, _showDay: showDay, _grouped: grouped };
  });
}

function presenceColor(status) {
  if (status === 'online')  return '#5dcaa5';
  if (status === 'away')    return '#c49a28';
  if (status === 'busy')    return '#c9584f';
  return '#b4b2a9';
}

function statusLabel(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Online';
}

// Mention and #room rendering lives in components/chat/ChatMentionText.jsx.
const EMPTY_PICKS = Object.freeze({ people: [], groups: [], rooms: [] });

// The text a picked menu item puts in the box.
function pickText(item) {
  if (item.type === 'room') return '#' + item.room.name;
  if (item.type === 'group') return '@' + item.group.label;
  return '@' + item.member.full_name;
}

// Remember a pick next to the text (ids and labels only).
function addPick(picks, item) {
  const next = { people: [...picks.people], groups: [...picks.groups], rooms: [...picks.rooms] };
  if (item.type === 'person') {
    if (!next.people.some(p => p.id === item.member.user_id)) next.people.push({ name: item.member.full_name, id: item.member.user_id });
  } else if (item.type === 'group') {
    const g = item.group;
    const pick = { kind: g.kind, label: g.label, ...(g.kind === 'role' ? { roleId: g.role_id } : {}) };
    if (!next.groups.some(x => x.kind === pick.kind && x.roleId === pick.roleId)) next.groups.push(pick);
  } else {
    const label = '#' + item.room.name;
    next.rooms = [...next.rooms.filter(r => r.label !== label), { label, id: String(item.room.channel_id).toLowerCase() }];
  }
  return next;
}

// Only picks still present in the text are kept with a saved draft.
function livePicks(text, picks) {
  return {
    people: picks.people.filter(p => text.includes('@' + p.name)),
    groups: picks.groups.filter(g => labelAppears(text, g.label)),
    rooms: picksInText(text, picks.rooms),
  };
}

// ── AttachmentGrid ────────────────────────────────────────────────────────────

// Images show as a row of up to three rounded thumbnails, with "+N" standing in
// for the rest — the concept's layout. Video and files keep their own cards.
const IMG_VISIBLE = 3;

function attachmentUrl(attachment) {
  return attachment.url?.startsWith('/api/hives/') ? apiUrl(attachment.url) : attachment.url;
}

function AttachmentGrid({ attachments }) {
  if (!attachments?.length) return null;
  const images = attachments.filter(a => a.resource_type === 'image');
  const others = attachments.filter(a => a.resource_type !== 'image');
  const shown  = images.slice(0, IMG_VISIBLE);
  const extra  = images.length - shown.length;

  return (
    <>
      {shown.length > 0 && (
        <div className="hc-att-row">
          {shown.map((att, i) => (
            <a key={`img-${i}`} href={attachmentUrl(att)} target="_blank" rel="noopener noreferrer"
               className="hc-att-img-wrap">
              <img src={attachmentUrl(att)} alt={att.file_name ?? 'Image'} className="hc-att-img" loading="lazy" />
              {i === shown.length - 1 && extra > 0 && (
                <span className="hc-att-more">+{extra}</span>
              )}
            </a>
          ))}
        </div>
      )}
      {others.length > 0 && <AttachmentRest attachments={others} />}
    </>
  );
}

function AttachmentRest({ attachments }) {
  const count = Math.min(attachments.length, 4);
  return (
    <div className={`hc-att-grid hc-att-grid--${count}`}>
      {attachments.map((att, i) => {
        if (att.mime_type === 'audio/wav' && att.url?.startsWith('/api/hives/')) {
          return <audio key={i} className="hc-att-audio" controls onPlay={pauseOtherRecordings} preload="metadata" src={attachmentUrl(att)}
            aria-label={att.file_name ?? 'Audio attachment'} />;
        }
        if (att.resource_type === 'video') {
          return (
            <video key={i} className="hc-att-video" controls preload="metadata">
              <source src={attachmentUrl(att)} />
            </video>
          );
        }
        return (
          <a key={i} href={attachmentUrl(att)} target="_blank" rel="noopener noreferrer" className="hc-att-file-card">
            <span className="hc-att-file-icon">📎</span>
            <div className="hc-att-file-info">
              <span className="hc-att-file-name">{att.file_name ?? 'File'}</span>
              {att.bytes != null && <span className="hc-att-file-size">{formatBytes(Number(att.bytes))}</span>}
            </div>
          </a>
        );
      })}
    </div>
  );
}

// ── StagedFileChips ───────────────────────────────────────────────────────────

function StagedFileChips({ files, onRemove }) {
  if (!files.length) return null;
  return (
    <div className="hc-staged-tray">
      {files.map(f => (
        <div key={f.id} className={`hc-staged-chip hc-staged-chip--${f.status}`}>
          {f.status === 'uploading' && <span className="hc-staged-spinner" aria-label="Uploading" />}
          {f.status === 'done'      && <span className="hc-staged-check">✓</span>}
          {f.status === 'error'     && <span className="hc-staged-err" title={f.errorMsg}>!</span>}
          <span className="hc-staged-name" title={f.file.name}>{f.file.name}</span>
          <button className="hc-staged-remove" onClick={() => onRemove(f.id)} aria-label="Remove attachment">✕</button>
        </div>
      ))}
    </div>
  );
}

// ── RoomsRail ─────────────────────────────────────────────────────────────────


function chatPreviewText(chat) {
  if (!chat.last_text) return chat.created_for === 'mentorship' ? 'Say hello' : 'Matched — say hi!';
  return chat.last_text.length > 48 ? `${chat.last_text.slice(0, 48)}…` : chat.last_text;
}

// Update 4A.2 §3: numeric counts, capped display at 99+.
function formatUnreadBadge(count) {
  if (!count) return null;
  return count > 99 ? '99+' : String(count);
}

function RoomsRail({
  channels, activity, chats = [], activeChannelId, unreadCounts, draftChannelIds, onSelect, onAddRoom, canManage, open,
  members = [], presenceData = [],
}) {
  const [filter, setFilter] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef(null);

  const q = filter.trim().toLowerCase();
  const match = room => !q || [room.name, room.description, room.room_section].some(value => value?.toLowerCase().includes(q));
  const matchingRooms = channels.filter(match);
  const sections = new Map();
  for (const room of matchingRooms) {
    const section = room.room_section || (isDedicatedRoom(room) ? 'Live Rooms' : '');
    if (!sections.has(section)) sections.set(section, []);
    sections.get(section).push(room);
  }

  // Same statusMap/count pattern ContextRail already uses — no new presence
  // tracking, just reusing the state the parent page already maintains.
  const statusMap = Object.fromEntries((presenceData ?? []).map(p => [p.user_id, p.status]));
  const onlineCount = [...new Map((members ?? []).map(m => [m.user_id, m])).values()]
    .filter(m => statusMap[m.user_id]).length;

  useEffect(() => { if (searchOpen) searchRef.current?.focus(); }, [searchOpen]);

  return (
    <aside className={`hc-rooms-rail${open ? ' hc-rooms-rail--open' : ''}`} aria-label="Rooms">
      <div className="hc-rooms-head">
        <h2 className="hc-rooms-title">Rooms</h2>
        <button
          type="button"
          className="hc-rooms-icon-btn"
          onClick={() => { setSearchOpen(v => !v); if (searchOpen) setFilter(''); }}
          aria-label={searchOpen ? 'Close room search' : 'Search rooms'}
          aria-expanded={searchOpen}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
               strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><path d="m20 20-3.2-3.2" />
          </svg>
        </button>
        {/* Creating a room is owner/admin only, so the + is too. */}
        {canManage && (
          <button type="button" className="hc-rooms-icon-btn hc-rooms-icon-btn--add"
                  onClick={onAddRoom} aria-label="Create a room">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                 strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        )}
      </div>

      {searchOpen && (
        <input
          ref={searchRef}
          className="hc-rooms-search"
          type="search"
          placeholder="Find a room…"
          value={filter}
          onChange={e => setFilter(e.target.value)}
          onKeyDown={e => { if (e.key === 'Escape') { setFilter(''); setSearchOpen(false); } }}
          aria-label="Filter rooms by name"
        />
      )}

      <div className="hc-rail-section-label">Rooms</div>

      {matchingRooms.length === 0 && q && (
        <div className="hc-rooms-none">No rooms match “{filter.trim()}”.</div>
      )}

      {[...sections].map(([section, rooms]) => {
        const roomButtons = rooms.map(ch => (
        <button
          key={ch.channel_id}
          className={[
            'hc-room-item',
            ch.channel_id === activeChannelId ? 'hc-room-item--active' : '',
          ].filter(Boolean).join(' ')}
          onClick={() => onSelect(ch.channel_id)}
          aria-current={ch.channel_id === activeChannelId ? 'page' : undefined}
        >
          {isDedicatedRoom(ch) && <LiveRoomIcon kind={ch.channel_type} />}
          {ch.icon && <span aria-hidden="true">{ch.icon}</span>}
          {!ch.icon && !isDedicatedRoom(ch) && <Ico name={ch.channel_type === 'announcement' ? 'note' : 'thread'} />}
          {ch.access_mode && ch.access_mode !== 'all' && <span role="img" aria-label="Restricted room"><LiveRoomIcon kind="locked" /></span>}
          <span className="hc-room-name">
            {roomDisplayName(ch)}
            {activity?.[ch.channel_id]?.length > 0 && <small className="hc-room-live-people">
              {activity[ch.channel_id].slice(0, 2).map(person => person.full_name || 'Hive member').join(', ')}
            </small>}
          </span>
          {activity?.[ch.channel_id]?.length > 0 && <small aria-label={activity[ch.channel_id].length + ' connected'}>
            {activity[ch.channel_id].length} live
          </small>}
          {formatUnreadBadge(unreadCounts?.[ch.channel_id]) ? (
            <span className="hc-room-unread" aria-label={`${unreadCounts[ch.channel_id]} unread messages`}>
              {formatUnreadBadge(unreadCounts[ch.channel_id])}
            </span>
          ) : null}
          {draftChannelIds?.has(ch.channel_id) ? (
            <span className="hc-room-draft" aria-label="Draft message saved" />
          ) : null}
        </button>
        ));
        return section ? <details key={section} className="hc-room-section" open>
          <summary>{section}</summary>{roomButtons}
        </details> : <div key="">{roomButtons}</div>;
      })}

      {chats.length > 0 && (
        <>
          <div className="hc-rail-section-label">Chats</div>
          {chats.map(chat => {
            const other = chat.other_members?.[0];
            // Ride/trio chats have more than one "other" member — show all
            // their names, not just the first (that silently dropped the
            // rest for a 3+-person pair chat).
            const otherNames = (chat.other_members ?? []).map(p => p.full_name).filter(Boolean).join(', ') || 'Member';
            return (
              <button
                key={chat.channel_id}
                className={[
                  'hc-chat-item',
                  chat.channel_id === activeChannelId ? 'hc-room-item--active' : '',
                ].filter(Boolean).join(' ')}
                onClick={() => onSelect(chat.channel_id)}
                aria-current={chat.channel_id === activeChannelId ? 'page' : undefined}
              >
                <Avatar name={other?.full_name} src={other?.profile_photo_url} size={24} />
                <span className="hc-chat-item-text">
                  <span className="hc-chat-item-name">{otherNames}</span>
                  <span className="hc-chat-item-preview">{chatPreviewText(chat)}</span>
                </span>
                {formatUnreadBadge(chat.unread_count) ? (
                  <span className="hc-room-unread" aria-label={`${chat.unread_count} unread messages`}>
                    {formatUnreadBadge(chat.unread_count)}
                  </span>
                ) : null}
                {draftChannelIds?.has(chat.channel_id) ? (
                  <span className="hc-room-draft" aria-label="Draft message saved" />
                ) : null}
              </button>
            );
          })}
        </>
      )}

      <div className="hc-rooms-rail-footer">
        <span className="hc-rooms-rail-footer-dot" aria-hidden="true" style={{ background: presenceColor('online') }} />
        {onlineCount} member{onlineCount === 1 ? '' : 's'} online
      </div>
    </aside>
  );
}

// ── CreateChannelModal ────────────────────────────────────────────────────────

const CHANNEL_TYPES = [
  { value: 'text',         label: 'Conversation' },
  { value: 'announcement', label: 'Announcements' },
  { value: 'resource',     label: 'Resources' },
  { value: 'planning',     label: 'Planning' },
];

function CreateChannelModal({ hiveId, liveEnabled, onClose, onCreated }) {
  const [name,     setName]     = useState('');
  const [type,     setType]     = useState('text');
  const [creating, setCreating] = useState(false);
  const [error,    setError]    = useState('');

  async function handleCreate() {
    const trimmed = name.trim();
    if (!trimmed) { setError('Room name is required.'); return; }
    setCreating(true);
    setError('');
    try {
      const ch = await api.post(`/api/hives/${hiveId}/channels`, {
        name:         trimmed,
        channel_type: type,
      });
      onCreated(ch);
    } catch (err) {
      setError(err.message || 'Failed to create room.');
    } finally {
      setCreating(false);
    }
  }

  function handleKey(e) {
    if (e.key === 'Enter')  handleCreate();
    if (e.key === 'Escape') onClose();
  }

  return (
    <div className="hc-modal-overlay" onClick={onClose}>
      <div className="hc-modal" role="dialog" aria-modal="true" aria-labelledby="hc-create-room-title" onClick={e => e.stopPropagation()}>
        <div className="hc-modal-header">
          <h2 id="hc-create-room-title">Create Room</h2>
          <button className="hc-modal-close" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="hc-modal-body">
          <label className="hc-modal-label" htmlFor="hc-new-room-name">Room name</label>
          <input
            id="hc-new-room-name"
            className="hc-modal-input"
            placeholder="e.g. project-updates"
            value={name}
            onChange={e => setName(e.target.value.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''))}
            onKeyDown={handleKey}
            maxLength={32}
            autoFocus
          />
          <label className="hc-modal-label">Room type</label>
          <div className="hc-modal-types">
            {(liveEnabled ? [...CHANNEL_TYPES, ...DEDICATED_ROOM_TYPES] : CHANNEL_TYPES).map(t => (
              <button
                key={t.value}
                className={`hc-modal-type${type === t.value ? ' hc-modal-type--active' : ''}`}
                aria-pressed={type === t.value}
                onClick={() => setType(t.value)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <p className="hc-modal-hint">{type === 'announcement' ?
            'Owners and admins post. Members can read announcements.' :
            type === 'resource' ? 'Collect useful links and materials for members.' :
            type === 'planning' ? 'Coordinate plans and activities with members.' :
            isDedicatedRoom({ channel_type: type }) ? 'Members can join when this room is open to them.' :
            'Members can start conversations. Manage visibility in Rooms after creation.'}</p>
          {error && <p className="hc-modal-error">{error}</p>}
        </div>
        <div className="hc-modal-footer">
          <button className="hc-modal-btn hc-modal-btn--cancel" onClick={onClose}>Cancel</button>
          <button
            className="hc-modal-btn hc-modal-btn--create"
            onClick={handleCreate}
            disabled={creating}
          >
            {creating ? 'Creating…' : 'Create Room'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── TypingIndicator ───────────────────────────────────────────────────────────

function TypingIndicator({ typingUsers, currentUserId, members }) {
  const others = Object.entries(typingUsers).filter(([id]) => id !== currentUserId);

  if (others.length === 0) return <div className="hc-typing" />;

  const names = others.map(([, name]) => name ?? 'Someone');
  let text;
  if (names.length === 1)      text = `${names[0]} is typing…`;
  else if (names.length === 2) text = `${names[0]} and ${names[1]} are typing…`;
  else                         text = 'Several members are typing…';

  const byId = Object.fromEntries((members ?? []).map(m => [m.user_id, m]));

  return (
    <div className="hc-typing">
      <span className="hc-typing-avatars">
        {others.slice(0, 3).map(([id, name]) => (
          <Avatar key={id} name={byId[id]?.full_name ?? name}
                  src={byId[id]?.profile_photo_url} size={22} />
        ))}
      </span>
      <span>{text}</span>
      <span className="hc-typing-dots"><span /><span /><span /></span>
    </div>
  );
}

// ── MessageSkeleton ───────────────────────────────────────────────────────────

function MessageSkeleton() {
  return (
    <div className="hc-skeleton-wrap">
      {[0, 1, 2].map(i => (
        <div key={i} className={`hc-skeleton-row hc-skeleton-row--${i % 2 === 0 ? 'left' : 'right'}`}>
          {i % 2 === 0 && <div className="hc-skel hc-skel--avatar" />}
          <div className="hc-skel-body">
            {i % 2 === 0 && <div className="hc-skel hc-skel--name" />}
            <div className="hc-skel hc-skel--bubble" />
          </div>
        </div>
      ))}
    </div>
  );
}

// ── MessageRow ────────────────────────────────────────────────────────────────

function MessageRow({
  onPin, onPlanRsvp, onPollVote,
  onSuggestionVote, onSuggestionApprove, onSuggestionDecline, onSuggestionWithdraw, voteMode,
  msg, isOwn, isLast, members, userId,
  onReply, onEdit, onDelete, onReaction, isOwner, onPlanDraft, onBookmark, onRemind, onThread, onCopyLink, onMarkUnread,
  editingId, editText, onEditChange, onEditSave, onEditCancel,
  editMentionTrigger, editMentionMatches, editMentionIdx, onEditMentionIdxChange, onEditMentionPick, onEditMentionClose, editError,
  onRetry, onDiscard,
  blockedIds, onBlock, onReport, reportedByMe,
}) {
  const [revealed, setRevealed] = useState(false);
  const isEditing       = editingId === msg.message_id;
  const isDeleted       = msg.is_deleted;
  const isSending       = msg._status === 'sending';
  const isFailed        = msg._status === 'failed';
  const isTemp          = msg.message_id?.startsWith('temp-');
  const hasAttachments  = (msg.attachments?.length ?? 0) > 0;
  const isAttachOnly    = !msg.message_text && hasAttachments;
  // O3 — hidden server-side (auto, ≥2 reporters) or removed by a Hive admin,
  // or hidden just for the reporter themselves, client-side, the moment they
  // sent the report (R3), regardless of whether the server's own threshold
  // was reached yet.
  const isHidden        = Boolean(msg.hidden) || reportedByMe;

  // Every hook this component uses must run on every render regardless of
  // the collapse check below — a conditional early return BEFORE a hook
  // call changes how many hooks fire between renders of the same instance
  // (shown as a real screenshot bug: "Rendered more hooks than during the
  // previous render" the moment Show toggled revealed on this row).
  const editRef = useRef(null);
  useEffect(() => {
    if (isEditing && editRef.current) {
      editRef.current.focus();
      editRef.current.selectionStart = editRef.current.value.length;
    }
  }, [isEditing]);

  // R5 — a blocked sender's message collapses to a placeholder until the
  // viewer chooses to reveal that one message. Never hidden for your own
  // messages (isOwn implies not blocked-by-self anyway) or once already sent.
  const isFromBlocked = !isOwn && !isTemp && blockedIds?.has(msg.sender?.user_id);
  if (isFromBlocked && !revealed) {
    return (
      <div className={['hc-msg-row', msg._grouped ? '' : 'hc-msg-row--first'].filter(Boolean).join(' ')}>
        {msg._grouped ? <div className="hc-msg-avatar-placeholder" /> : <div className="hc-msg-avatar-col" />}
        <div className="hc-msg-body">
          <div className="sf-collapsed">
            Message from someone you blocked
            <button type="button" className="sf-collapsed-show" onClick={() => setRevealed(true)}>Show</button>
          </div>
        </div>
      </div>
    );
  }

  const senderName = msg.sender?.is_deleted ? 'Deleted member' : (msg.sender?.full_name ?? 'Member');
  const senderRole = msg.sender?.role;
  const time       = formatTime(msg.sent_at);
  const timeLabel  = msg.edited_at ? `${time} · edited` : time;

  function reactorNames(userIds) {
    return (userIds ?? [])
      .map(id => members.find(m => m.user_id === id)?.full_name ?? 'Someone')
      .join(', ');
  }

  function handleEditKey(e) {
    if (editMentionTrigger && editMentionMatches?.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); onEditMentionIdxChange(i => (i + 1) % editMentionMatches.length); return; }
      if (e.key === 'ArrowUp')   { e.preventDefault(); onEditMentionIdxChange(i => (i - 1 + editMentionMatches.length) % editMentionMatches.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); onEditMentionPick(editMentionMatches[editMentionIdx], e.target); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onEditMentionClose(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onEditSave(msg.message_id); }
    if (e.key === 'Escape')                onEditCancel();
  }

  const bubbleCls = [
    'hc-bubble',
    isDeleted    ? 'hc-bubble--deleted'     : '',
    isSending    ? 'hc-bubble--sending'     : '',
    isFailed     ? 'hc-bubble--failed'      : '',
    isAttachOnly ? 'hc-bubble--transparent' : '',
  ].filter(Boolean).join(' ');

  const showBadge    = !isOwn && (senderRole === 'owner' || senderRole === 'admin');
  const canSelfEdit  = isOwn && !isDeleted && !isTemp;
  const canModDelete = isOwner && !isOwn && !isDeleted && !isTemp;

  return (
    <div className={['hc-msg-row', msg._grouped ? '' : 'hc-msg-row--first', isOwn ? 'hc-msg-row--own' : ''].filter(Boolean).join(' ')}>

      {msg._grouped
        ? <div className="hc-msg-avatar-placeholder" />
        : <div className="hc-msg-avatar-col">
            <Avatar name={senderName} src={msg.sender?.profile_photo_url} size={40} />
          </div>}

      <div className="hc-msg-body">
        {!msg._grouped && (
          <div className="hc-msg-header">
            <span className="hc-msg-sender">{senderName}</span>
            {showBadge && (
              <span className={`hc-msg-badge hc-msg-badge--${senderRole}`}>
                {senderRole.charAt(0).toUpperCase() + senderRole.slice(1)}
              </span>
            )}
            <span className="hc-msg-time">{timeLabel}{isOwn && ' · You'}</span>
            {msg.pinned_at && <span className="hc-pin-mark" title="Pinned">📌</span>}
          </div>
        )}
        {msg._grouped && isOwn && (
          <div className="hc-msg-header">
            <span className="hc-msg-time">{timeLabel}</span>
          </div>
        )}

        {isEditing ? (
          <>
            <textarea
              ref={editRef}
              className="hc-edit-area"
              value={editText}
              onChange={e => onEditChange(e.target.value, e.target.selectionStart)}
              onKeyDown={handleEditKey}
              maxLength={2000}
              rows={3}
              aria-label="Edit message"
              aria-autocomplete="list"
              aria-controls={editMentionTrigger && editMentionMatches?.length ? 'hc-edit-menu' : undefined}
              aria-activedescendant={editMentionTrigger && editMentionMatches?.length ? `hc-edit-menu-${editMentionIdx}` : undefined}
            />
            {editMentionTrigger && (
              <MentionMenu id="hc-edit-menu" kind={editMentionTrigger.kind} items={editMentionMatches ?? []}
                activeIndex={editMentionIdx} onHover={onEditMentionIdxChange}
                onPick={item => onEditMentionPick(item, editRef.current)} />
            )}
            {editError && <p className="hc-composer-error" role="alert">{editError}</p>}
            <div className="hc-edit-btns">
              <button className="hc-edit-save"   onClick={() => onEditSave(msg.message_id)}>Save</button>
              <button className="hc-edit-cancel" onClick={onEditCancel}>Cancel</button>
            </div>
          </>
        ) : (
          <>
            <div className={bubbleCls}>
              {msg.reply_to && !isDeleted && (
                <div className="hc-reply-quote">
                  <div className="hc-reply-quote-name">{msg.reply_to.sender_name}</div>
                  <div className="hc-reply-quote-text">{msg.reply_to.snippet || '[deleted]'}</div>
                </div>
              )}
              {isDeleted
                ? 'Message deleted'
                : isHidden
                ? <HiddenPlaceholder kind="message" reason={msg.hidden ?? 'auto'} />
                : msg.message_format === 'markdown'
                  ? <FormattedMessage text={msg.message_text} compactResources={!isTemp}
                      mentions={msg.mentions} groups={msg.group_mentions} meId={userId} />
                  : <MentionedText text={isTemp ? msg.message_text : compactResourceText(msg.message_text)}
                      mentions={msg.mentions} groups={msg.group_mentions} meId={userId} />}
              {!isDeleted && !isHidden && (msg.plan || msg.plan_removed) && (
                <PlanMessageCard plan={msg.plan} removed={msg.plan_removed}
                                 hiveId={msg.hive_id} onRsvp={onPlanRsvp} />
              )}
              {!isDeleted && !isHidden && msg.poll && (
                <PollMessageCard poll={msg.poll} hiveId={msg.hive_id} onVote={onPollVote} />
              )}
              {!isDeleted && !isHidden && msg.suggestion && (
                <SuggestionMessageCard suggestion={msg.suggestion} hiveId={msg.hive_id}
                                        isOwner={isOwner} viewerId={userId} voteMode={voteMode}
                                        onVote={onSuggestionVote} onApprove={onSuggestionApprove}
                                        onDecline={onSuggestionDecline} onWithdraw={onSuggestionWithdraw}
                                        onPlanRsvp={onPlanRsvp} />
              )}
              {!isDeleted && !isHidden && msg.time_poll && (
                <TimePollMessageCard poll={msg.time_poll} hiveId={msg.hive_id} />
              )}
              {!isTemp && !isDeleted && !isHidden && msg.message_text && <MessageLinkPreview key={msg.message_text} message={msg} />}
              {!isDeleted && !isHidden && hasAttachments && (
                <AttachmentGrid attachments={msg.attachments} />
              )}
            </div>

            {isFailed && (
              <div className="hc-failed-strip">
                Failed to send ·{' '}
                <button onClick={() => onRetry(msg.message_id)}>Retry</button>
                {' · '}
                <button onClick={() => onDiscard(msg.message_id)}>Discard</button>
              </div>
            )}

            {isOwn && isLast && !isTemp && !isDeleted && (
              <div className="hc-sent-tick">✓ Sent</div>
            )}

            <div className="hc-message-tools" hidden={isDeleted}>
            {!isDeleted && (
              <div className="hc-reactions">
                {(msg.reactions ?? []).map(r => {
                  const iMine = (r.user_ids ?? []).includes(userId);
                  return (
                    <button
                      key={r.emoji}
                      className={['hc-reaction-chip', iMine ? 'hc-reaction-chip--mine' : ''].filter(Boolean).join(' ')}
                      title={reactorNames(r.user_ids)}
                      onClick={() => onReaction(msg.message_id, r.emoji)}
                    >
                      <ChatAssetText text={r.emoji} /> {r.count}
                    </button>
                  );
                })}
              </div>
            )}

            {!isDeleted && (
              <div className="hc-msg-actions">
                {!isTemp && (
                  <EmojiPicker onSelect={emoji => onReaction(msg.message_id, emoji)} />
                )}
                <button className="hc-action-btn" aria-label="Reply" title="Reply" onClick={() => onReply(msg)}><Ico name="reply" /></button>
                {!isTemp && <button className="hc-action-btn" aria-label="View thread" title="View thread" onClick={() => onThread(msg)}><Ico name="thread" /></button>}
                <details className="hc-action-overflow" onToggle={event => {
                  const disclosure = event.currentTarget;
                  const pane = disclosure.closest('.hc-messages');
                  if (!disclosure.open || !pane) return;
                  const row = disclosure.getBoundingClientRect();
                  const bounds = pane.getBoundingClientRect();
                  const above = row.top - bounds.top;
                  const below = bounds.bottom - row.bottom;
                  const menu = disclosure.querySelector('.hc-overflow-options');
                  const down = above < menu.scrollHeight + 10 && below > above;
                  disclosure.dataset.direction = down ? 'down' : 'up';
                  disclosure.style.setProperty('--hc-menu-height', Math.max(0, (down ? below : above) - 4) + 'px');
                }} onKeyDown={event => {
                  if (event.key === 'Escape' && event.currentTarget.open) {
                    event.stopPropagation();
                    event.currentTarget.open = false;
                    event.currentTarget.querySelector('summary').focus();
                  }
                }} onClick={event => {
                  if (event.target.closest('button')) event.currentTarget.open = false;
                }}>
                  <summary aria-label="More message actions" title="More message actions">&#8943;</summary>
                  <div className="hc-overflow-options">
                {!isTemp && !isHidden && !isDeleted && onCopyLink && (
                  <button className="hc-action-btn" onClick={() => onCopyLink(msg.message_id)}>Copy message link</button>
                )}
                {!isTemp && !isHidden && !isDeleted && onMarkUnread && (
                  <button className="hc-action-btn" onClick={() => onMarkUnread(msg.message_id)}>Mark unread from here</button>
                )}
                {!isTemp && <button className="hc-action-btn" onClick={() => onBookmark(msg.message_id)}>Save message</button>}
                {!isTemp && !isHidden && !isDeleted && <button className="hc-action-btn"
                  onClick={() => onRemind(msg.message_id)}>Remind me</button>}
                {onPlanDraft && msg.message_text && (
                  <button className="hc-action-btn" onClick={() => onPlanDraft(msg)}>Draft a plan</button>
                )}
                {isOwner && !isTemp && (
                  <button className="hc-action-btn" onClick={() => onPin(msg)}>
                    {msg.pinned_at ? 'Unpin' : 'Pin'}
                  </button>
                )}
                {canSelfEdit   && <button className="hc-action-btn" onClick={() => onEdit(msg)}>Edit</button>}
                {(canSelfEdit || canModDelete) && (
                  <button className="hc-action-btn hc-action-btn--del" onClick={() => onDelete(msg.message_id)}>Delete</button>
                )}
                {!isOwn && !isTemp && msg.sender?.user_id && onBlock && (
                  <button
                    className="hc-action-btn sf-menu-item--danger"
                    onClick={() => onBlock({ userId: msg.sender.user_id, name: senderName })}
                  >
                    Block
                  </button>
                )}
                {!isOwn && !isTemp && !isHidden && onReport && (
                  <button
                    className="hc-action-btn"
                    onClick={() => onReport({ messageId: msg.message_id, senderId: msg.sender?.user_id, senderName })}
                  >
                    Report
                  </button>
                )}
                  </div>
                </details>
              </div>
            )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── ContextRail ───────────────────────────────────────────────────────────────

const STATUS_OPTIONS = ['online', 'away', 'busy', 'invisible'];
const STATUS_HINTS   = { invisible: ' — appear offline' };


const RAIL_ICONS = {
  clip: <path d="m8 13 6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l8-8m0 11 5-5"/>,
  poll: <path d="M5 20v-7m7 7V5m7 15V9"/>,
  mic: <><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M6 12a6 6 0 0 0 12 0m-6 6v3"/></>,
  appearance: <><path d="M3 6h18M3 12h18M3 18h18"/><path d="M8 4v4m8 2v4m-4 2v4" strokeWidth="3"/></>,
  reply: <path d="m9 5-6 6 6 6m-6-6h11a6 6 0 0 1 6 6"/>,
  thread: <path d="M4 4h16v12H9l-5 4zM8 8h8m-8 4h5"/>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 11h18" /></>,
  pin:      <><path d="M12 21s7-5.7 7-11a7 7 0 1 0-14 0c0 5.3 7 11 7 11z" /><circle cx="12" cy="10" r="2.6" /></>,
  users:    <><path d="M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 20v-2a4 4 0 0 0-3-3.9" /></>,
  image:    <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9.5" r="1.8" /><path d="m21 16-5-5L5 20" /></>,
  note:     <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></>,
  search:   <><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>,
  bell:     <><path d="M6 8a6 6 0 0 1 12 0c0 4 1.5 6 2 7H4c.5-1 2-3 2-7Z" /><path d="M9 17a3 3 0 0 0 6 0" /></>,
};

function Ico({ name, size = 15 }) {
  if (!RAIL_ICONS[name]) return null;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {RAIL_ICONS[name]}
    </svg>
  );
}

function DateTile({ iso }) {
  const d = new Date(iso);
  return (
    <div className="hc-datetile">
      <span className="hc-datetile-dow">{d.toLocaleDateString('en-US', { weekday: 'short' })}</span>
      <span className="hc-datetile-date">
        {d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase()} {d.getDate()}
      </span>
      <span className="hc-datetile-time">
        {d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
      </span>
    </div>
  );
}

function ContextRail({
  members, presenceData, myStatus, onStatusChange,
  hiveId, hive, nextPlan, recentMedia = [], pin = null, pinnedDocs = [], itinerary = null, onOpenPins, onClose,
  onJumpToMessage,
  nextPlanLabel = 'Upcoming Plan',
}) {
  const [showStatusMenu, setShowStatusMenu] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');

  // Escape closes it, matching every other overlay in this page (pins modal,
  // create-plan/poll modals). Matters most on phones, where it's a sheet.
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const statusMap = Object.fromEntries((presenceData ?? []).map(p => [p.user_id, p.status]));
  const uniqueMembers = [...new Map((members ?? []).map(member => [member.user_id, member])).values()];
  const matchingMembers = uniqueMembers.filter(member =>
    (member.full_name ?? '').toLowerCase().includes(memberSearch.trim().toLowerCase()),
  );
  const leaders = matchingMembers.filter(member => ['owner', 'admin', 'moderator'].includes(member.role));
  const others = matchingMembers.filter(member => !leaders.includes(member));
  const groups = [
    ['Leadership', leaders],
    ['Online', others.filter(member => statusMap[member.user_id])],
    ['Offline', others.filter(member => !statusMap[member.user_id])],
  ];
  const onlineCount = uniqueMembers.filter(member => statusMap[member.user_id]).length;

  const locationType = hive?.location_type
    ? hive.location_type.charAt(0).toUpperCase() + hive.location_type.slice(1)
    : null;

  return (
    <aside className="hc-context-rail" aria-label="Context">

      {/* Status picker */}
      <div className="hc-status-picker">
        <button
          className="hc-status-btn"
          onClick={() => setShowStatusMenu(v => !v)}
          aria-haspopup="listbox"
          aria-expanded={showStatusMenu}
        >
          <span className="hc-presence-dot-sm" style={{ background: presenceColor(myStatus) }} />
          <span className="hc-status-label">{statusLabel(myStatus)}</span>
          <span className="hc-status-chevron">▾</span>
        </button>
        {showStatusMenu && (
          <div className="hc-status-menu" role="listbox">
            {STATUS_OPTIONS.map(s => (
              <button
                key={s}
                role="option"
                aria-selected={myStatus === s}
                className={`hc-status-option${myStatus === s ? ' hc-status-option--active' : ''}`}
                onClick={() => { onStatusChange(s); setShowStatusMenu(false); }}
              >
                <span className="hc-presence-dot-sm" style={{ background: presenceColor(s) }} />
                {statusLabel(s)}
                {STATUS_HINTS[s] && <span className="hc-status-hint">{STATUS_HINTS[s]}</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── Online Now ── */}
      {/* presenceData already excludes invisible users: the server drops them
          from _buildPresence, so they never reach this list. */}
      <section className="hc-ctx-members">
        <div className="hc-ctx-head">
          <span className="hc-ctx-dot" />
          <h3 className="hc-ctx-title">Members</h3>
          <span className="hc-ctx-meta">{onlineCount} online</span>
        </div>
        <input type="search" className="hc-member-filter" aria-label="Filter members" placeholder="Search members"
          value={memberSearch} onChange={event => setMemberSearch(event.target.value)} />
        {!matchingMembers.length && <p className="hc-ctx-empty">No members found.</p>}
        {groups.filter(([, group]) => group.length).map(([label, group]) => (
          <div className="hc-member-group" key={label}>
            <h4>{label}</h4>
            {group.map(member => {
              const status = statusMap[member.user_id] ?? 'offline';
              return <Link key={member.user_id} to={`/profile/${member.user_id}`} className="hc-member-profile">
                <Avatar name={member.full_name} src={member.profile_photo_url} size={28} />
                <span className="hc-member-presence" aria-hidden="true" style={{ background: presenceColor(status) }} />
                <span>{member.full_name || 'Member'}<small>{member.role || 'member'} · {status === 'offline' ? 'Offline' : statusLabel(status)}</small></span>
              </Link>;
            })}
          </div>
        ))}
      </section>

      {/* ── Upcoming Plan ── */}
      {nextPlan && (
        <section className="hc-ctx-card">
          <div className="hc-ctx-head">
            <Ico name="calendar" />
            <h3 className="hc-ctx-title">{nextPlanLabel}</h3>
            <Link to={`/hive/${hiveId}/events`} className="hc-ctx-link">View all →</Link>
          </div>
          <div className="hc-ctx-plan">
            <DateTile iso={nextPlan.event_at} />
            <div className="hc-ctx-plan-body">
              <div className="hc-ctx-plan-title">{nextPlan.headline}</div>
              {nextPlan.event_location && (
                <div className="hc-ctx-plan-row">
                  <Ico name="pin" size={12} /> {nextPlan.event_location}
                </div>
              )}
              <div className="hc-ctx-plan-row">
                <span className="hc-ctx-plan-going">
                  <Ico name="users" size={12} /> {nextPlan.going_count} going
                </span>
                {locationType && <span className="hc-ctx-chip">{locationType}</span>}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ── Pinned Note ── */}
      {pin && (
        <section className="hc-ctx-card">
          <div className="hc-ctx-head">
            <span aria-hidden="true" className="hc-ctx-pin">📌</span>
            <h3 className="hc-ctx-title">Pinned Note</h3>
            {onOpenPins && (
              <button type="button" className="hc-ctx-more" onClick={onOpenPins}
                      aria-label="See all pinned messages in this room">···</button>
            )}
          </div>
          <div
            className={`hc-ctx-pinned${onJumpToMessage ? ' hc-ctx-pinned--clickable' : ''}`}
            {...(onJumpToMessage ? {
              role: 'button',
              tabIndex: 0,
              onClick: () => onJumpToMessage(pin.message_id),
              onKeyDown: (event) => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onJumpToMessage(pin.message_id); }
              },
            } : {})}
          >
            <div className="hc-ctx-pinned-top">
              <Avatar name={pin.sender?.full_name} src={pin.sender?.profile_photo_url} size={28} />
              <span>
                <span className="hc-ctx-pinned-name">{pin.sender?.full_name ?? 'Member'}</span>
                <span className="hc-ctx-pinned-date">
                  {new Date(pin.sent_at).toLocaleDateString('en-US',
                    { month: 'short', day: 'numeric', year: 'numeric' })}
                </span>
              </span>
            </div>
            <p className="hc-ctx-pinned-text">{pin.text}</p>
          </div>
        </section>
      )}

      {/* ── Pinned Itinerary (Prompt 66) ── */}
      {itinerary && (
        <section className="hc-ctx-card">
          <div className="hc-ctx-head">
            <span aria-hidden="true">🗺️</span>
            <h3 className="hc-ctx-title">Pinned Itinerary</h3>
            <Link to={`/hive/${hiveId}/tools/itinerary/${itinerary.trip.trip_id}`} className="hc-ctx-link">Open →</Link>
          </div>
          <p className="hc-ctx-pinned-date">{itinerary.isToday ? 'Today' : 'Next up'} · {itinerary.trip.destination}</p>
          <div className="hc-ctx-docs">
            {itinerary.items.slice(0, 4).map(i => (
              <span key={i.item_id} className="hc-ctx-doc-link" style={{ cursor: 'default' }}>{i.title}</span>
            ))}
          </div>
        </section>
      )}

      {/* ── Pinned Docs ── */}
      {pinnedDocs.length > 0 && (
        <section className="hc-ctx-card">
          <div className="hc-ctx-head">
            <span aria-hidden="true">📄</span>
            <h3 className="hc-ctx-title">Pinned Docs</h3>
          </div>
          <div className="hc-ctx-docs">
            {pinnedDocs.map(d => (
              <Link key={d.doc_id} to={`/hive/${hiveId}/tools/docs/${d.doc_id}`} className="hc-ctx-doc-link">
                {d.title}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ── Recent Media ── */}
      {recentMedia.length > 0 && (
        <section className="hc-ctx-card">
          <div className="hc-ctx-head">
            <Ico name="image" />
            <h3 className="hc-ctx-title">Recent Media</h3>
            <Link to={`/hive/${hiveId}/media`} className="hc-ctx-link">View all →</Link>
          </div>
          <div className="hc-ctx-media">
            {recentMedia.slice(0, 6).map(a => (
              <a key={a.attachment_id} href={a.url} target="_blank" rel="noopener noreferrer"
                 className="hc-ctx-media-tile">
                <img src={a.url} alt="" loading="lazy" />
              </a>
            ))}
          </div>
        </section>
      )}
    </aside>
  );
}

// ── PinsModal ─────────────────────────────────────────────────────────────────

function PinsModal({ hiveId, channelId, channelName, onClose, onJumpToMessage }) {
  const [pins, setPins]   = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.get(`/api/hives/${hiveId}/channels/${channelId}/pins`)
      .then(d => setPins(d.pins ?? []))
      .catch(e => setError(e?.data?.error ?? 'Could not load pinned messages.'));
  }, [hiveId, channelId]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="hc-modal-overlay" onClick={onClose}>
      <div className="hc-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true"
           aria-label={`Pinned messages in ${channelName ?? 'this room'}`}>
        <div className="hc-modal-header">
          <span>Pinned in {channelName}</span>
          <button className="hc-modal-close" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="hc-modal-body">
          {error && <p className="hc-modal-error">{error}</p>}
          {!error && pins === null && <p className="hc-ctx-empty">Loading…</p>}
          {pins?.length === 0 && <p className="hc-ctx-empty">Nothing is pinned in this room yet.</p>}
          {pins?.map(p => (
            <div
              key={p.message_id}
              className={`hc-pin-row${onJumpToMessage ? ' hc-pin-row--clickable' : ''}`}
              {...(onJumpToMessage ? {
                role: 'button',
                tabIndex: 0,
                onClick: () => { onClose(); onJumpToMessage(p.message_id); },
                onKeyDown: (event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onClose();
                    onJumpToMessage(p.message_id);
                  }
                },
              } : {})}
            >
              <Avatar name={p.sender?.full_name} src={p.sender?.profile_photo_url} size={28} />
              <div className="hc-pin-row-body">
                <div className="hc-pin-row-top">
                  <span className="hc-ctx-pinned-name">{p.sender?.full_name ?? 'Member'}</span>
                  <span className="hc-ctx-pinned-date">
                    {new Date(p.sent_at).toLocaleDateString('en-US',
                      { month: 'short', day: 'numeric', year: 'numeric' })}
                  </span>
                </div>
                <p className="hc-ctx-pinned-text">{p.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function HiveChatPage() {
  const { hive, hiveId, isOwner, canPost, setChatUnread, catConfig, hiveTools, joinLiveRoom, liveEnabled, liveCall, liveCallBusy, expandLiveRoom } = useOutletContext();
  const toolShortcuts = (hiveTools ?? []).filter(tool => tool.enabled && Object.hasOwn(CHAT_TOOL_NAMES, tool.key));
  const findTimeOn = (hiveTools ?? []).some(t => t.key === 'find_time' && t.enabled);
  const { channelId: routeChannelId } = useParams();
  const { user }   = useAuth();
  const backgroundPreferenceKey = `truehive-chat-classic:${user?.userId ?? ''}`;
  const [hideBackground, setHideBackground] = useState(() => {
    try { return localStorage.getItem(backgroundPreferenceKey) === 'yes'; }
    catch { return false; }
  });
  const readingKey = `truehive-chat-reading:${user?.userId ?? ''}`;
  const [reading, setReading] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(readingKey) ?? '{}');
      return { size: stored?.size === 'large' ? 'large' : 'standard',
        spacing: stored?.spacing === 'roomy' ? 'roomy' : 'standard',
        motion: stored?.motion === 'reduce' ? 'reduce' : 'system', hideWallpaper: stored?.hideWallpaper === true,
        accent: /^#[0-9a-f]{6}$/i.test(stored?.accent ?? '') ? stored.accent : null };
    } catch {
      return { size: 'standard', spacing: 'standard', motion: 'system', hideWallpaper: false };
    }
  });
  function changeReading(key, value) {
    const next = { ...reading, [key]: value };
    setReading(next);
    try { localStorage.setItem(readingKey, JSON.stringify(next)); }
    catch { /* In-memory preferences still apply. */ }
  }
  function toggleBackground(hidden) {
    setHideBackground(hidden);
    try { localStorage.setItem(backgroundPreferenceKey, hidden ? 'yes' : 'no'); }
    catch { /* The preference applies for this visit even when storage is unavailable. */ }
  }
  const navigate   = useNavigate();

  const userId = user?.userId ?? null;

  // How plans get made (Prompt 60) — hive.* already carries these 5 columns.
  const planProposers = hive?.plan_proposers ?? 'owners';
  const planApproval  = hive?.plan_approval ?? 'owner';
  const voteMode       = planApproval === 'vote';
  const canSuggestPlan = !isOwner && planProposers === 'members' && !!canPost;
  const planModalMode  = isOwner ? (voteMode ? 'propose' : 'create') : (canSuggestPlan ? 'suggest' : null);
  const planMenuLabel  = planModalMode === 'propose' ? '📅 Propose a plan'
    : planModalMode === 'suggest' ? '📅 Suggest a plan' : '📅 Create a plan';
  const emptyShortcuts = (EMPTY_SHORTCUTS[hive?.category_name] ?? []).filter(item => {
    if (item.action === 'plan') return !!planModalMode;
    if (item.action === 'findtime') return findTimeOn;
    if (item.action === 'tool') return toolShortcuts.some(t => t.key === item.toolKey);
    return true;
  });

  // Channels
  const [channels,          setChannels]          = useState([]);
  const liveRoomActivity = useLiveRoomActivity(hiveId, Boolean(liveEnabled && channels.some(isDedicatedRoom)));
  const [channelsLoading,   setChannelsLoading]   = useState(true);
  const [chats,             setChats]             = useState([]); // private pair chats (Prompt 64 Part 1)
  const [chatsLoading,      setChatsLoading]       = useState(true);
  // Update 4A.2 — refs so the socket-listeners effect (deps intentionally
  // pinned to [hiveId, userId, markSeen]) reads current channel/chat lists
  // on reconnect without needing to re-subscribe every time either changes.
  const channelsRef = useRef([]);
  const chatsRef     = useRef([]);
  useEffect(() => { channelsRef.current = channels; }, [channels]);
  useEffect(() => { chatsRef.current = chats; }, [chats]);
  const [searchParams] = useSearchParams();
  const messageTarget = searchParams.get('message');
  const [searchOpen, setSearchOpen] = useState(false);
  const [thread, setThread] = useState(null);
  const [bookmarkFeedback, setBookmarkFeedback] = useState('');
  const [messageLinkError, setMessageLinkError] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const searchTrigger = useRef(null);

  async function saveBookmark(messageId) {
    try {
      await api.put(`/api/hives/${hiveId}/messages/${messageId}/bookmark`, {});
      setBookmarkFeedback('Message saved.');
    } catch (error) {
      setBookmarkFeedback(error.message);
    }
  }

  // Shares nothing the recipient doesn't already have to be a member to see —
  // the route 404s for anyone requireMembership/requireChannelAccess rejects,
  // same as the existing search/thread deep links.
  async function copyToClipboard(url) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setBookmarkFeedback('Link copied.');
    } catch {
      setBookmarkFeedback('Could not copy the link.');
    }
  }
  function copyMessageLink(messageId) {
    return copyToClipboard(`${window.location.origin}/hive/${hiveId}/chat/${activeChannelId}?message=${messageId}`);
  }
  function copyRoomLink(channelId) {
    return copyToClipboard(`${window.location.origin}/hive/${hiveId}/chat/${channelId}`);
  }

  // Update 4A.2 §6 — manual room/message read-state actions. All operate on
  // the currently open room; the overflow menu that exposes them lives in
  // the room header, which only ever represents activeChannelId.
  function markRoomReadAction() {
    const channelId = activeChannelId;
    if (!channelId) return;
    api.post(`/api/hives/${hiveId}/channels/${channelId}/mark-read`, {}).then(state => {
      setReadState(state);
      setUnreadSeparatorId(null);
      setUnreadCounts(prev => ({ ...prev, [channelId]: 0 }));
    }).catch(() => setBookmarkFeedback('Could not mark the room read.'));
  }
  function markRoomUnreadAction() {
    const channelId = activeChannelId;
    if (!channelId) return;
    api.post(`/api/hives/${hiveId}/channels/${channelId}/mark-unread`, {}).then(state => {
      setReadState(state);
      setUnreadSeparatorId(state.unread_anchor_message_id ?? null);
      isNearBottomRef.current = false;
      if (state.unread_anchor_message_id) ensureUnreadVisible(state.unread_anchor_message_id);
      refreshUnreadCounts([channelId]);
    }).catch(() => setBookmarkFeedback('Could not mark the room unread.'));
  }
  function jumpToFirstUnreadAction() {
    const channelId = activeChannelId;
    if (!channelId) return;
    api.get(`/api/hives/${hiveId}/channels/${channelId}/first-unread`).then(({ message }) => {
      if (!message) { setBookmarkFeedback('Nothing unread in this room.'); return; }
      setUnreadSeparatorId(message.message_id);
      ensureUnreadVisible(message.message_id);
    }).catch(() => setBookmarkFeedback('Could not locate the first unread message.'));
  }
  function markMessageUnreadAction(messageId) {
    const channelId = activeChannelId;
    if (!channelId) return;
    api.post(`/api/hives/${hiveId}/channels/${channelId}/messages/${messageId}/mark-unread`, {}).then(state => {
      setReadState(state);
      setUnreadSeparatorId(messageId);
      isNearBottomRef.current = false;
      refreshUnreadCounts([channelId]);
    }).catch(() => setBookmarkFeedback('Could not mark the message unread.'));
  }

  const [activeChannelId,   setActiveChannelId]   = useState(null);
  // Update 4A.2 — durable, server-backed per-room unread counts (channel_id
  // → number), replacing the old session-only unreadChannels Set. A pending
  // explicit navigation (pin/search/link/mention) takes priority over the
  // automatic first-unread jump on room open — see the "Load messages" effect.
  const [unreadCounts,      setUnreadCounts]      = useState({});
  const [readState,         setReadState]         = useState(null);
  const [unreadSeparatorId, setUnreadSeparatorId] = useState(null);
  const [showCreateChannel, setShowCreateChannel] = useState(false);
  const activeChannel = channels.find(c => c.channel_id === activeChannelId);
  const dedicatedRoom = isDedicatedRoom(activeChannel);
  const privateAttachments = Boolean(activeChannel?.access_mode && activeChannel.access_mode !== 'all');
  const activeChannelIdRef  = useRef(null);
  const msgCacheRef         = useRef(new Map()); // channelId → { messages, hasMore }

  // Data
  const [messages,     setMessages]     = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [hasMore,      setHasMore]      = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [members,      setMembers]      = useState([]);

  // Real-time
  const [onlineUserIds, setOnlineUserIds] = useState([]);
  const [presenceData,  setPresenceData]  = useState([]); // [{ user_id, status }]
  const [reconnecting,  setReconnecting]  = useState(!socket.connected);
  const [myStatus,      setMyStatus]      = useState('online');
  const [typingUsers,   setTypingUsers]   = useState({});
  // Pre-existing gap found live-testing Prompt 60: every setSocketError call
  // below referenced undeclared state, throwing on every hive-join ack.
  const [socketError,   setSocketError]   = useState(false);
  const [unavailableRoomHive, setUnavailableRoomHive] = useState(null);

  // Attachments
  const [allStagedFiles, setAllStagedFiles] = useState([]);
  const stagedFiles = allStagedFiles.filter(file => file.channelId === activeChannelId);
  function setStagedFiles(update) {
    setAllStagedFiles(previous => {
      const current = previous.filter(file => file.channelId === activeChannelId);
      const next = typeof update === 'function' ? update(current) : update;
      return [...previous.filter(file => file.channelId !== activeChannelId),
        ...next.map(file => ({ ...file, channelId: activeChannelId }))];
    });
  }

  // Composer
  const [formatRoom, setFormatRoom] = useState(null);
  const [markdownRoom, setMarkdownRoom] = useState(null);
  // Hydrated once, synchronously, from localStorage — so a reload or a
  // navigate-away-and-back restores every room's draft before first paint,
  // and the rail's draft indicator is correct immediately, not just for
  // rooms visited this session.
  const [roomDrafts, setRoomDrafts] = useState(() => scanHiveDrafts(user?.userId, hiveId));
  const draftText = roomDrafts[activeChannelId] ?? '';
  function setDraftText(update) {
    if (!activeChannelId) return;
    setRoomDrafts(previous => {
      const oldDraft = previous[activeChannelId] ?? '';
      const next = typeof update === 'function' ? update(oldDraft) : update;
      if (next) return { ...previous, [activeChannelId]: next };
      const remaining = { ...previous };
      delete remaining[activeChannelId];
      return remaining;
    });
  }
  function discardDraft() {
    if (!activeChannelId) return;
    clearDraft(hiveDraftKey(user?.userId, hiveId, activeChannelId));
    setDraftText('');
    setDraftPicks(() => emptyPicks());
  }
  // Mention and room-link choices for each room's draft, saved with it.
  // Drafts from before Prompt 125 have none and load as plain text.
  const [roomPicks, setRoomPicks] = useState(() => Object.fromEntries(
    Object.entries(scanHiveDraftPicks(user?.userId, hiveId)).map(([id, picks]) => [id, normalisePicks(picks)])));
  const draftPicks = roomPicks[activeChannelId] ?? EMPTY_PICKS;
  function setDraftPicks(update, channelId = activeChannelId) {
    if (!channelId) return;
    setRoomPicks(previous => {
      const next = update(normalisePicks(previous[channelId]));
      return { ...previous, [channelId]: next };
    });
  }
  // What this person may mention in the open room (from the server).
  const [mentionOptions, setMentionOptions] = useState(null);
  const [mentionOptionsTick, setMentionOptionsTick] = useState(0);
  // Rooms this person can see, for #room links and the "#" menu.
  const rooms = useMemo(() => roomIndex(channels), [channels]);
  const roomsContext = useMemo(() => ({ hiveId, rooms, myRole: hive?.my_role ?? null }), [hiveId, rooms, hive?.my_role]);
  // What this person may mention in the open room. Refetched when an "@"
  // menu opens so counts (and who is online) are current.
  useEffect(() => {
    if (!activeChannelId || !hiveId) return;
    let live = true;
    api.get(`/api/hives/${hiveId}/channels/${activeChannelId}/mention-options`)
      .then(result => {
        if (live) setMentionOptions({ channelId: activeChannelId, groups: result.groups ?? [], people: new Set(result.people ?? []) });
      })
      .catch(() => { if (live) setMentionOptions(null); });
    return () => { live = false; };
  }, [hiveId, activeChannelId, mentionOptionsTick]);
  function menuItemsFor(trigger) {
    return mentionMenuItems({
      trigger, members, userId, rooms, matchesQuery,
      options: mentionOptions?.channelId === activeChannelId ? mentionOptions : null,
      restricted: !activeChannel || (activeChannel.access_mode ?? 'all') !== 'all',
    });
  }
  const draftChannelIds = new Set(
    Object.entries(roomDrafts).filter(([, text]) => text.trim()).map(([id]) => id)
  );
  useEffect(() => { sweepExpiredDrafts(); }, []);
  // Debounced write-through to storage — mirrors draftText exactly, so a
  // successful send (which already clears draftText optimistically) and a
  // failed send (whose original text lives on in the failed message bubble,
  // recoverable via its own Retry, not in the composer) both persist
  // correctly with no special-casing here.
  useEffect(() => {
    if (!activeChannelId || !user?.userId) return;
    const key = hiveDraftKey(user.userId, hiveId, activeChannelId);
    const timer = setTimeout(() => saveDraft(key, draftText, livePicks(draftText, draftPicks)), 400);
    return () => clearTimeout(timer);
  }, [draftText, draftPicks, activeChannelId, hiveId, user?.userId]);
  const [replyTo,   setReplyTo]   = useState(null);

  // Edit
  const [editingId,  setEditingId]  = useState(null);
  const [editText,   setEditText]   = useState('');
  const [editSaving, setEditSaving] = useState(false);

  // Block (R4/R5) — loaded once, used both for the block action and to
  // collapse a blocked sender's messages (R5) client-side.
  const { blockedIds, refresh: refreshBlockedIds } = useBlockedIds();
  const [blockTarget, setBlockTarget] = useState(null); // { userId, name }
  const [blockToast,  setBlockToast]  = useState(null);
  const blockToastTimer = useRef(null);
  useEffect(() => () => clearTimeout(blockToastTimer.current), []);
  function handleBlocked(name) {
    setBlockTarget(null);
    refreshBlockedIds();
    setBlockToast(`${name} is blocked.`);
    clearTimeout(blockToastTimer.current);
    blockToastTimer.current = setTimeout(() => setBlockToast(null), 2500);
  }

  // Report (R1/R2/R3) — reportTarget drives the modal; reportedIds is this
  // session's own "I reported this" set, so the reporter's view hides the
  // message immediately regardless of whether the server's 2-reporter
  // auto-hide threshold was actually reached yet.
  const [reportTarget, setReportTarget] = useState(null); // { messageId }
  const [reportedIds,  setReportedIds]  = useState(() => new Set());
  function handleReported(messageId) {
    // Marks the message hidden for the reporter immediately (R3) — the modal
    // stays open so its own confirmation screen shows; it closes itself via
    // onClose when the user clicks Done.
    setReportedIds(prev => new Set(prev).add(messageId));
  }

  // UI
  // The context rail collapses behind the header's "N members" toggle at
  // <=1200px (spec), so it starts closed there and open above it — otherwise
  // every visit on a laptop-width screen would open already "expanded" with
  // nothing to toggle.
  const [showContext, setShowContext] = useState(
    () => typeof window === 'undefined' || window.innerWidth > 1200,
  );
  const [showRooms,   setShowRooms]   = useState(false);
  const [pinsOpen,    setPinsOpen]    = useState(false);

  // Pins always belong to the currently active room, so "jump to this pin"
  // is a same-room search-param change — it reuses the existing
  // ?message=<id> deep-link effects (around= fetch, scroll + highlight,
  // messageLinkError fallback) verbatim, with no new fetch logic.
  function jumpToMessage(messageId) {
    navigate(`/hive/${hiveId}/chat/${activeChannelId}?message=${messageId}`);
  }

  const [metPromptDismissed, setMetPromptDismissed] = useState(false);
  const [preferencesRoom, setPreferencesRoom] = useState(null);
  const [icebreakerIndex, setIcebreakerIndex] = useState(0);
  const [icebreakerOpen, setIcebreakerOpen] = useState(false);
  const prompts = icebreakers(hive?.category_name, hive?.icebreaker);
  const prompt = prompts[icebreakerIndex % prompts.length];
  function addIcebreaker() {
    setDraftText(value => value.trim() ? value + '\n' + prompt : prompt);
    setIcebreakerOpen(false);
    composerRef.current?.focus();
  }
  const [messageActions, setMessageActions] = useState(null);
  const [voiceRoom, setVoiceRoom] = useState(null);
  const [plusOpen, setPlusOpen] = useState(false);
  const plusTrigger = useRef(null);
  const plusWrapper = useRef(null);
  useEffect(() => {
    if (!plusOpen) return;
    const closeOutside = event => {
      if (!plusWrapper.current?.contains(event.target)) setPlusOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [plusOpen]);
  function dismissComposerMenu() {
    setPlusOpen(false);
    plusTrigger.current?.focus();
  }
  const [planOpen,    setPlanOpen]    = useState(false);
  const [planSource, setPlanSource] = useState(null);
  const [findTimeOpen, setFindTimeOpen] = useState(false);
  const [pollOpen,    setPollOpen]    = useState(false);
  const [inviteOpen,  setInviteOpen]  = useState(false);
  // @mention and #room autocomplete. trigger = { kind: '@' | '#', query, start }
  const [mentionTriggerState, setMentionTrigger] = useState(null); // null = closed
  const [mentionIdx,   setMentionIdx]   = useState(0);
  // Edit-time autocomplete — kept separate from the compose state above so
  // editing one message doesn't fight with a draft being typed in parallel.
  const [editMentionTrigger, setEditMentionTrigger] = useState(null);
  const [editMentionIdx,   setEditMentionIdx]   = useState(0);
  const [editPicks, setEditPicks] = useState(emptyPicks);
  const [editError, setEditError] = useState(null);
  // A 400/403/429 answer to a send, shown by the composer: { channelId, message }
  const [composerError, setComposerError] = useState(null);
  const [newMsgCount, setNewMsgCount] = useState(0);

  // Context rail data for the active room (next plan + this room's images)
  const [rail, setRail] = useState({ nextPlan: null, recentMedia: [], pin: null, pinnedDocs: [], itinerary: null });

  // Refs for stable callbacks
  const scrollAreaRef    = useRef(null);
  const composerRef      = useRef(null);
  const fileInputRef     = useRef(null);
  const imageInputRef    = useRef(null);
  const isNearBottomRef  = useRef(true);
  const hasMoreRef       = useRef(false);
  const loadingOlderRef  = useRef(false);
  const typingTimers     = useRef({});
  const lastTypingEmit   = useRef(0);
  const typingIdleTimer  = useRef(null);
  const messagesRef      = useRef([]);
  const readableRoomRef  = useRef(null);
  const objectUrlsRef    = useRef([]);   // tracks every object URL for cleanup
  const myStatusRef      = useRef('online');
  const isAutoAwayRef    = useRef(false);
  const autoAwayTimer    = useRef(null);

  // Keep refs in sync with state
  useEffect(() => { hasMoreRef.current        = hasMore; },         [hasMore]);
  useEffect(() => { loadingOlderRef.current   = loadingOlder; },    [loadingOlder]);
  useEffect(() => { messagesRef.current       = messages; },        [messages]);
  useEffect(() => { myStatusRef.current       = myStatus; },        [myStatus]);
  useEffect(() => { activeChannelIdRef.current = activeChannelId; }, [activeChannelId]);

  // Revoke all object URLs on unmount — empty deps captures the ref, not the array
  useEffect(() => {
    return () => {
      objectUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    };
  }, []);

  // ── Status emit (stable via ref) ───────────────────────────────────────────
  const emitSetStatusRef = useRef(null);
  emitSetStatusRef.current = (status) => {
    setMyStatus(status); // optimistic
    socket.emit('set_status', { status }, (ack) => {
      if (ack?.ok) setMyStatus(ack.status);
    });
  };

  function handleStatusChange(status) {
    isAutoAwayRef.current = false; // manual change clears auto-away flag
    emitSetStatusRef.current(status);
  }

  // ── Auto-away ──────────────────────────────────────────────────────────────
  useEffect(() => {
    function resetTimer() {
      if (autoAwayTimer.current) clearTimeout(autoAwayTimer.current);
      autoAwayTimer.current = setTimeout(() => {
        const s = myStatusRef.current;
        if (s === 'online') {
          emitSetStatusRef.current('away');
          isAutoAwayRef.current = true;
        }
      }, AUTO_AWAY_MS);
    }

    function onActivity() {
      if (isAutoAwayRef.current && myStatusRef.current === 'away') {
        emitSetStatusRef.current('online');
        isAutoAwayRef.current = false;
      }
      resetTimer();
    }

    const EVENTS = ['mousemove', 'keydown', 'click', 'touchstart'];
    EVENTS.forEach(ev => window.addEventListener(ev, onActivity, { passive: true }));
    resetTimer();
    return () => {
      EVENTS.forEach(ev => window.removeEventListener(ev, onActivity));
      if (autoAwayTimer.current) clearTimeout(autoAwayTimer.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Mark seen ──────────────────────────────────────────────────────────────
  // channelId clears that room's grouped "N new messages" notification row
  // (Prompt 70 Part B #4) in addition to the existing whole-Hive seen stamp —
  // read via the ref, not the activeChannelId state, so every call site
  // (including socket handlers that would otherwise close over a stale
  // value) always reports the room actually open right now.
  const markSeen = useCallback(() => {
    api.post(`/api/hives/${hiveId}/seen`, { channelId: activeChannelIdRef.current }).catch(() => {});
    if (typeof setChatUnread === 'function') setChatUnread(0);
  }, [hiveId, setChatUnread]);

  // ── Scroll helpers ─────────────────────────────────────────────────────────
  function scrollToBottom(smooth = false) {
    const el = scrollAreaRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth && reading.motion !== 'reduce' &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
    isNearBottomRef.current = true;
    setNewMsgCount(0);
  }

  // ── Load older messages ────────────────────────────────────────────────────
  const loadOlderMessages = useCallback(async () => {
    if (loadingOlderRef.current || !hasMoreRef.current) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);

    const oldest  = messagesRef.current[0];
    const channelId = activeChannelIdRef.current;
    const el      = scrollAreaRef.current;
    const prevH   = el?.scrollHeight ?? 0;
    const prevTop = el?.scrollTop    ?? 0;

    try {
      if (!oldest || !channelId) return;
      const chParam = `&channel_id=${channelId}`;
      const data  = await api.get(`/api/hives/${hiveId}/messages?before=${encodeURIComponent(oldest.sent_at)}&limit=50${chParam}`);
      if (channelId !== activeChannelIdRef.current) return;
      const older = data.messages ?? [];
      setHasMore(data.has_more ?? false);
      setMessages(prev => {
        const ids   = new Set(prev.map(m => m.message_id));
        const fresh = older.filter(m => !ids.has(m.message_id));
        return [...fresh, ...prev];
      });
      requestAnimationFrame(() => {
        if (el) el.scrollTop = prevTop + (el.scrollHeight - prevH);
      });
    } catch { /* silently ignore */ }
    finally {
      setLoadingOlder(false);
      loadingOlderRef.current = false;
    }
  }, [hiveId]);

  // Update 4A.2 §3 — batched refresh for the sidebar badges; also used to
  // react to realtime signals that don't carry enough to update a count
  // locally (channel_activity has no message id to apply an exact delta
  // from, unlike the dedicated unread_message event below).
  function refreshUnreadCounts(channelIds) {
    const ids = [...new Set((channelIds ?? []).filter(Boolean))];
    if (!ids.length) return;
    api.get(`/api/hives/${hiveId}/channels/unread-counts?channelIds=${ids.join(',')}`)
      .then(({ counts }) => setUnreadCounts(prev => ({ ...prev, ...counts })))
      .catch(() => {});
  }

  // Update 4A.2 §5 — the read boundary advances only once the member has
  // actually reached the room's latest message: scrolled to the bottom, tab
  // in the foreground, this room the active one, history loaded cleanly.
  // `resume: true` also lets this clear an explicit "mark unread" — the
  // user scrolling back down on their own IS "resuming reading", which is
  // the one case that's allowed to override it (see hiveRoomReads.js).
  function advanceIfReached(channelId, resume = false) {
    if (!channelId || activeChannelIdRef.current !== channelId) return;
    if (document.visibilityState !== 'visible' || readableRoomRef.current !== channelId || !isNearBottomRef.current) return;
    const latest = messagesRef.current[messagesRef.current.length - 1];
    if (!latest) return;
    api.post(`/api/hives/${hiveId}/channels/${channelId}/read`, {
      messageId: latest.message_id, resume,
    }).then(state => {
      if (activeChannelIdRef.current === channelId) {
        setReadState(state);
        if (!state.manually_marked_unread) setUnreadSeparatorId(null);
      }
      refreshUnreadCounts([channelId]);
    }).catch(() => {});
  }

  const wasNearBottomRef = useRef(true);
  const readingGestureRef = useRef(null);
  const touchYRef = useRef(null);
  function noteReadingGesture() {
    readingGestureRef.current = {
      channelId: activeChannelIdRef.current,
      until: performance.now() + 900,
      scrollTop: scrollAreaRef.current?.scrollTop ?? 0,
    };
  }
  function handleScroll() {
    const el = scrollAreaRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    isNearBottomRef.current = near;
    if (near) setNewMsgCount(0);
    if (near && !wasNearBottomRef.current) {
      const gesture = readingGestureRef.current;
      readingGestureRef.current = null;
      // >= , not > : a passive wheel listener can see the browser's own
      // scroll already applied by the time this fires, so on the exact tick
      // that crosses into "near bottom" the gesture's own baseline read can
      // equal (not just precede) this final scrollTop — still the same
      // forward-reading motion, not a false match.
      const resume = !!gesture && gesture.channelId === activeChannelIdRef.current &&
        performance.now() <= gesture.until && el.scrollTop >= gesture.scrollTop;
      advanceIfReached(activeChannelIdRef.current, resume);
    }
    wasNearBottomRef.current = near;
    if (el.scrollTop < 100) loadOlderMessages();
  }

  // "Fetch historical messages when necessary using existing pagination" —
  // reuses loadOlderMessages rather than a second fetch path. Stops, without
  // erroring, if the boundary message was deleted/unavailable or the top of
  // history is reached first (hasMoreRef false) — graceful, not a crash.
  async function ensureUnreadVisible(targetId) {
    for (let tries = 0; tries < 20; tries++) {
      if (activeChannelIdRef.current == null) return;
      if (messagesRef.current.some(m => m.message_id === targetId)) {
        document.getElementById(`hive-message-${targetId}`)?.scrollIntoView({ block: 'center' });
        isNearBottomRef.current = false;
        return;
      }
      if (!hasMoreRef.current) return;
      await loadOlderMessages();
    }
  }

  // ── Load channels once per hive ───────────────────────────────────────────
  useEffect(() => {
    setChannelsLoading(true);
    let active = true;
    let requestVersion = 0;
    const loadRooms = () => {
      const version = ++requestVersion;
      return api.get(`/api/hives/${hiveId}/channels`)
        .then(data => {
          if (!active || version !== requestVersion) return;
          const rooms = data.channels ?? [];
          setChannels(rooms);
          refreshUnreadCounts(rooms.map(c => c.channel_id));
        })
        .catch(() => {})
        .finally(() => { if (active && version === requestVersion) setChannelsLoading(false); });
    };
    const onPolicyChanged = ({ hive_id }) => { if (hive_id === hiveId) loadRooms(); };
    const onAccessRevoked = ({ hive_id, channel_id }) => {
      if (hive_id !== hiveId) return;
      requestVersion++;
      setChannels(rooms => rooms.filter(room => room.channel_id !== channel_id));
      if (activeChannelIdRef.current === channel_id) {
        setUnavailableRoomHive(hiveId);
        setMessages([]);
        setThread(null);
        setSearchOpen(false);
        setActiveChannelId(null);
      }
    };
    socket.on('room_posting_policy_updated', onPolicyChanged);
    socket.on('room_access_changed', onPolicyChanged);
    socket.on('room_access_revoked', onAccessRevoked);
    socket.on('connect', loadRooms);
    loadRooms();
    return () => {
      active = false;
      socket.off('room_posting_policy_updated', onPolicyChanged);
      socket.off('room_access_changed', onPolicyChanged);
      socket.off('room_access_revoked', onAccessRevoked);
      socket.off('connect', loadRooms);
    };
  }, [hiveId]);

  const loadChats = useCallback(() => {
    api.get(`/api/hives/${hiveId}/chats`)
      .then(data => setChats(data.chats ?? []))
      .catch(() => {})
      .finally(() => setChatsLoading(false));
  }, [hiveId]);
  useEffect(() => { loadChats(); }, [loadChats]);

  // ── Load members once per hive ────────────────────────────────────────────
  useEffect(() => {
    api.get(`/api/hives/${hiveId}/members`)
      .then(data => setMembers(data.members ?? []))
      .catch(() => {});
  }, [hiveId]);

  // ── Redirect to default channel when channels are ready ───────────────────
  useEffect(() => {
    if (channelsLoading || chatsLoading || channels.length === 0) return;

    const validChannel = channels.find(c => c.channel_id === routeChannelId)
      || chats.find(c => c.channel_id === routeChannelId);
    if (!validChannel) {
      if (routeChannelId) setUnavailableRoomHive(hiveId);
      const defaultCh = channels.find(c => c.is_default) ?? channels[0];
      navigate(`/hive/${hiveId}/chat/${defaultCh.channel_id}`, { replace: true });
      return;
    }
    setActiveChannelId(routeChannelId);
  }, [channelsLoading, chatsLoading, channels, chats, routeChannelId, hiveId, navigate]);

  // ── Load messages when active channel changes ─────────────────────────────
  useEffect(() => {
    if (!activeChannelId || dedicatedRoom) return;
    setThread(null);
    setReplyTo(null);
    // Mention choices stay with each room's draft; only the open menu closes.
    setMentionTrigger(null);
    setTypingUsers({});
    Object.values(typingTimers.current).forEach(clearTimeout);
    typingTimers.current = {};


    // Update 4A.2 §4 — capture the existing boundary and the first unread
    // message BEFORE anything here advances it, so the NEW MESSAGES
    // separator reflects what was actually unread at open, not a boundary
    // the open itself already moved. Skipped when an explicit navigation
    // (pin/search/copied link/mention) is driving this open — messageTarget
    // already takes priority further down, and auto first-unread nav must
    // not fight it.
    readableRoomRef.current = null;
    readingGestureRef.current = null;
    setUnreadSeparatorId(null);
    setReadState(null);
    if (!messageTarget) {
      api.get(`/api/hives/${hiveId}/channels/${activeChannelId}/read-state`).then(state => {
        if (activeChannelIdRef.current === activeChannelId) setReadState(state);
      }).catch(() => {});
      api.get(`/api/hives/${hiveId}/channels/${activeChannelId}/first-unread`).then(({ message }) => {
        if (activeChannelIdRef.current !== activeChannelId) return;
        if (message) setUnreadSeparatorId(message.message_id);
        // Confirmed nothing unread — landing at the default bottom scroll
        // already reaches everything, so this is a genuine "reached" event.
        else requestAnimationFrame(() => advanceIfReached(activeChannelId));
      }).catch(() => {});
    }

    // Check cache first
    const cached = !messageTarget && msgCacheRef.current.get(activeChannelId);
    if (cached) {
      messagesRef.current = cached.messages;
      readableRoomRef.current = activeChannelId;
      setMessages(cached.messages);
      setHasMore(cached.hasMore);
      setLoading(false);
      requestAnimationFrame(() => scrollToBottom());
      return;
    }

    setLoading(true);
    setMessageLinkError('');
    setLoadError(false);
    setMessages([]);
    let current = true;
    api.get(`/api/hives/${hiveId}/messages?channel_id=${activeChannelId}&limit=50${messageTarget ? `&around=${encodeURIComponent(messageTarget)}` : ''}`)
      .then(data => {
        if (!current) return;
        const msgs = data.messages ?? [];
        messagesRef.current = msgs;
        if (!messageTarget) readableRoomRef.current = activeChannelId;
        setMessages(msgs);
        setHasMore(data.has_more ?? false);
        if (!messageTarget) msgCacheRef.current.set(activeChannelId, { messages: msgs, hasMore: data.has_more ?? false });
      }).catch(error => {
        if (!current) return;
        if (messageTarget) setMessageLinkError(error.message);
        else setLoadError(true);
      }).finally(() => {
        if (!current) return;
        setLoading(false);
        if (!messageTarget) requestAnimationFrame(() => scrollToBottom());
      });
    if (!messageTarget) markSeen();
    loadChats(); // zeroes this chat's unread badge in the Chats section once opened
    setMetPromptDismissed(false);
    return () => { current = false; };
  }, [activeChannelId, hiveId, messageTarget, dedicatedRoom, reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Join/leave channel socket room on channel switch ──────────────────────
  useEffect(() => {
    if (!activeChannelId) return;

    socket.emit('join_channel', { hiveId, channelId: activeChannelId });

    return () => {
      socket.emit('leave_channel', { hiveId, channelId: activeChannelId });
      // Save current messages back to cache on leave
      if (!messageTarget) msgCacheRef.current.set(activeChannelId, {
        messages: messagesRef.current,
        hasMore:  hasMoreRef.current,
      });
    };
  }, [activeChannelId, hiveId, messageTarget]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (loading || !messageTarget) return;
    const target = document.getElementById(`hive-message-${messageTarget}`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'center' });
  }, [loading, messageTarget]);

  useEffect(() => {
    if (!loading && !messageTarget && messages.length > 0) {
      requestAnimationFrame(() => scrollToBottom());
    }
  }, [loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // Redirects the initial scroll to the unread boundary once it's known —
  // runs after the plain scrollToBottom above when the first-unread lookup
  // resolves later than the message fetch itself.
  useEffect(() => {
    if (loading || messageTarget || !unreadSeparatorId) return;
    ensureUnreadVisible(unreadSeparatorId);
  }, [loading, unreadSeparatorId, messageTarget]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Hive room membership ───────────────────────────────────────────────────
  // Keyed on hiveId alone. It used to live in the listener effect below, whose
  // dependencies included markSeen, so any churn there would leave and rejoin
  // the shared room. joinHive/leaveHive reference count, so Hive Home holding
  // the same room is not disturbed by Chat unmounting.
  useEffect(() => {
    if (!hiveId) return;
    const offAck = onHiveJoinAck(hiveId, (ack) => {
      if (ack?.ok) {
        setOnlineUserIds(ack.online_user_ids ?? []);
        setPresenceData(ack.presence ?? []);
        setMyStatus(ack.your_status ?? 'online');
        setSocketError(false);
      } else {
        setSocketError(true);
      }
    });
    joinHive(hiveId);
    return () => { offAck(); leaveHive(hiveId); };
  }, [hiveId]);

  // ── Socket listeners ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!socket.connected) socket.connect();

    const onReceiveMessage = (msg) => {
      // receive_message arrives from channel room — always the active channel
      setMessages(prev => {
        if (prev.some(m => m.message_id === msg.message_id)) return prev;
        // The server echoes client_nonce back only to the room that sent it —
        // if it matches a temp placeholder already in state (our own send,
        // socket winning the race against the POST that created it),
        // replace that placeholder in place instead of appending a second
        // copy of the same message under its real id.
        if (msg.client_nonce) {
          const idx = prev.findIndex(m => m.message_id === msg.client_nonce);
          if (idx !== -1) {
            const next = [...prev];
            next[idx] = { ...msg, _status: 'sent' };
            msgCacheRef.current.set(activeChannelIdRef.current, {
              messages: next,
              hasMore:  hasMoreRef.current,
            });
            return next;
          }
        }
        if (!isNearBottomRef.current) setNewMsgCount(c => c + 1);
        const next = [...prev, msg];
        msgCacheRef.current.set(activeChannelIdRef.current, {
          messages: next,
          hasMore:  hasMoreRef.current,
        });
        return next;
      });
      if (document.visibilityState === 'visible') {
        markSeen();
        if (isNearBottomRef.current) {
          requestAnimationFrame(() => scrollToBottom(true));
          // Already at the latest when this one arrived — reached immediately,
          // not merely "the room happened to be open" (spec §5).
          if (msg.sender?.user_id !== userId) {
            const channel = activeChannelIdRef.current;
            requestAnimationFrame(() => advanceIfReached(channel));
          }
        }
      }
      loadChats(); // keeps the Chats section's preview/ordering live for an open pair chat
    };

    const onPollUpdated = ({ poll_id, results, total_votes }) => {
      setMessages(prev => prev.map(m => {
        if (m.poll?.poll_id !== poll_id) return m;
        const byId = Object.fromEntries((results ?? []).map(r => [r.option_id, r.count]));
        return { ...m, poll: { ...m.poll, total_votes,
          options: m.poll.options.map(o => ({ ...o, count: byId[o.option_id] ?? o.count })) } };
      }));
    };

    // Counts + status only (54b pattern) — never an individual answer.
    // viewer_answer stays whatever this reader already has locally.
    const onTimePollUpdated = ({ poll_id, slots, best_slot_id, status, plan_post_id }) => {
      setMessages(prev => prev.map(m => {
        if (m.time_poll?.poll_id !== poll_id) return m;
        const next = { ...m.time_poll };
        if (slots) {
          next.slots = m.time_poll.slots.map(s => {
            const u = slots.find(x => x.slot_id === s.slot_id);
            return u ? { ...s, works: u.works, if_needed: u.if_needed, cant: u.cant, score: u.score } : s;
          });
        }
        if (best_slot_id !== undefined) next.best_slot_id = best_slot_id;
        if (status) next.status = status;
        if (plan_post_id) next.plan_post_id = plan_post_id;
        return { ...m, time_poll: next };
      }));
    };

    const onPlanRsvpUpdated = ({ post_id, going_count }) => {
      // Counts only — viewer_rsvp stays whatever this reader set.
      setMessages(prev => prev.map(m => m.plan?.post_id === post_id
        ? { ...m, plan: { ...m.plan, going_count } } : m));
    };

    // Counts + status only (decision 5) — never someone else's individual
    // vote. my_vote stays whatever this reader already has locally; when a
    // suggestion resolves, re-fetch it so a just-approved one picks up its
    // plan (shapePlan shape) instead of carrying a stale null.
    const onSuggestionUpdated = ({ suggestion_id, yes, no, status }) => {
      setMessages(prev => prev.map(m => m.suggestion?.suggestion_id === suggestion_id
        ? { ...m, suggestion: { ...m.suggestion, ...(yes != null ? { yes } : {}), ...(no != null ? { no } : {}), status } }
        : m));
      if (status && status !== 'pending') {
        api.get(`/api/hives/${hiveId}/plan-suggestions?status=recent`)
          .then(d => {
            const fresh = d.suggestions.find(s => s.suggestion_id === suggestion_id);
            if (fresh) applySuggestionInStream(fresh);
          })
          .catch(() => {});
      }
    };

    const onMessagePinned = ({ pin }) => {
      if (!pin) return;
      setMessages(prev => prev.map(m =>
        m.message_id === pin.message_id ? { ...m, pinned_at: pin.pinned_at } : m));
      if (pin.channel_id === activeChannelIdRef.current) setRail(r => ({ ...r, pin }));
    };

    const onMessageUnpinned = ({ message_id, channel_id }) => {
      setMessages(prev => prev.map(m =>
        m.message_id === message_id ? { ...m, pinned_at: null } : m));
      if (channel_id === activeChannelIdRef.current) {
        // Another message may still be pinned — ask the rail for the newest.
        api.get(`/api/hives/${hiveId}/channels/${channel_id}/rail`)
          .then(d => setRail(r => ({ ...r, pin: d.pin ?? null })))
          .catch(() => setRail(r => ({ ...r, pin: null })));
      }
    };

    const onChannelActivity = ({ channel_id }) => {
      // Covers non-message chat content (plan/poll/find-time cards, onboarding
      // system messages) that doesn't go through createMessage's own
      // unread_message emit below — no message id to apply as an exact
      // delta, so this refetches the one channel's real count instead.
      if (channel_id && channel_id !== activeChannelIdRef.current) refreshUnreadCounts([channel_id]);
    };

    // The channel this user is actively viewing never needs its own badge
    // bumped — advanceIfReached (fired by the message-receive handler below
    // for the active channel) keeps that one's count at zero instead.
    const onUnreadMessage = ({ channel_id }) => {
      if (!channel_id || channel_id === activeChannelIdRef.current) return;
      setUnreadCounts(prev => ({ ...prev, [channel_id]: (prev[channel_id] ?? 0) + 1 }));
    };

    // Cross-device/tab sync (Update 4A.2 §6) — a manual mark read/unread or
    // an advance made elsewhere for this same user lands here via the
    // user:${userId} room every device already joins.
    const onRoomReadStateChanged = ({ hive_id, channel_id, user_id }) => {
      if (hive_id !== hiveId || user_id !== userId || !channel_id) return;
      refreshUnreadCounts([channel_id]);
      if (channel_id === activeChannelIdRef.current) {
        api.get(`/api/hives/${hiveId}/channels/${channel_id}/read-state`).then(state => {
          if (channel_id === activeChannelIdRef.current) setReadState(state);
        }).catch(() => {});
        api.get(`/api/hives/${hiveId}/channels/${channel_id}/first-unread`).then(({ message }) => {
          if (channel_id === activeChannelIdRef.current) setUnreadSeparatorId(message ? message.message_id : null);
        }).catch(() => {});
      }
    };

    const onMessageUpdated = (msg) => {
      setMessages(prev => prev.map(m => m.message_id === msg.message_id ? { ...msg, _status: 'sent' } : m));
    };

    const onMessageDeleted = ({ message_id }) => {
      setMessages(prev => prev.map(m =>
        m.message_id === message_id ? { ...m, is_deleted: true, message_text: null } : m,
      ));
    };

    const onReactionUpdated = ({ message_id, reactions }) => {
      setMessages(prev => prev.map(m => m.message_id === message_id ? { ...m, reactions } : m));
    };

    const onPresenceUpdate = ({ hive_id, online_user_ids, presence: pres }) => {
      if (hive_id !== hiveId) return;
      setOnlineUserIds(online_user_ids ?? []);
      setPresenceData(pres ?? []);
    };

    const onTypingUpdate = ({ hive_id, channel_id, user_id, full_name, typing }) => {
      if (hive_id !== hiveId || channel_id !== activeChannelIdRef.current || user_id === userId) return;
      if (typingTimers.current[user_id]) {
        clearTimeout(typingTimers.current[user_id]);
        delete typingTimers.current[user_id];
      }
      if (typing) {
        setTypingUsers(prev => ({ ...prev, [user_id]: full_name ?? 'Someone' }));
        typingTimers.current[user_id] = setTimeout(() => {
          setTypingUsers(prev => { const { [user_id]: _, ...rest } = prev; return rest; });
          delete typingTimers.current[user_id];
        }, 4000);
      } else {
        setTypingUsers(prev => { const { [user_id]: _, ...rest } = prev; return rest; });
      }
    };

    const onHiveAccessRevoked = ({ hive_id }) => {
      if (hive_id === hiveId) navigate('/app');
    };

    // Offline/reconnecting banner (spec §16). socket.io-client already
    // retries on its own — this just surfaces that state and, once back,
    // auto-retries anything that was mid-flight when the connection dropped
    // (a message caught 'sending' never got a response either way).
    //
    // That alone only covers the viewer's OWN stuck sends. A message
    // someone ELSE sent while this socket was disconnected was broadcast
    // once, to whoever was connected at that instant — socket.io does not
    // buffer or replay it, so a purely passive viewer (nothing of their own
    // stuck) reconnected with no way to ever learn it happened, silently,
    // until they manually refreshed. Re-fetch the active channel's latest
    // page and merge in whatever this socket didn't get to see live.
    const onDisconnect = () => setReconnecting(true);
    const onConnect = () => {
      setReconnecting(false);
      const stuck = messagesRef.current.filter(m => m._status === 'sending' || m._status === 'failed');
      for (const m of stuck) handleRetry(m.message_id);

      // Reconcile unread counts after a reconnect gap — a channel_activity/
      // unread_message broadcast missed while disconnected would otherwise
      // leave a badge stale until the next unrelated event.
      refreshUnreadCounts([...channelsRef.current.map(c => c.channel_id), ...chatsRef.current.map(c => c.channel_id)]);

      const channelId = activeChannelIdRef.current;
      if (!channelId) return;
      socket.emit('join_channel', { hiveId, channelId });
      api.get(`/api/hives/${hiveId}/messages?channel_id=${channelId}&limit=50`)
        .then(data => {
          if (activeChannelIdRef.current !== channelId) return;
          const fresh = data.messages ?? [];
          if (fresh.length) setMessages(prev => {
            const known = new Set(prev.map(m => m.message_id));
            const missed = fresh.filter(m => !known.has(m.message_id));
            if (!missed.length) return prev;
            return [...prev, ...missed].sort((a, b) => new Date(a.sent_at) - new Date(b.sent_at));
          });
          if (isNearBottomRef.current) requestAnimationFrame(() => advanceIfReached(channelId));
        })
        .catch(() => {});
    };
    socket.on('disconnect', onDisconnect);
    socket.on('connect',    onConnect);

    socket.on('receive_message',      onReceiveMessage);
    socket.on('message_updated',      onMessageUpdated);
    socket.on('message_deleted',      onMessageDeleted);
    socket.on('reaction_updated',     onReactionUpdated);
    socket.on('presence_update',      onPresenceUpdate);
    socket.on('typing_update',        onTypingUpdate);
    socket.on('hive_access_revoked',  onHiveAccessRevoked);
    socket.on('channel_activity',     onChannelActivity);
    socket.on('unread_message',       onUnreadMessage);
    socket.on('room_read_state_changed', onRoomReadStateChanged);
    socket.on('poll_updated',         onPollUpdated);
    socket.on('plan_rsvp_updated',    onPlanRsvpUpdated);
    socket.on('suggestion_updated',   onSuggestionUpdated);
    socket.on('time_poll_updated',    onTimePollUpdated);
    socket.on('message_pinned',       onMessagePinned);
    socket.on('message_unpinned',     onMessageUnpinned);

    return () => {
      socket.off('receive_message',     onReceiveMessage);
      socket.off('message_updated',     onMessageUpdated);
      socket.off('message_deleted',     onMessageDeleted);
      socket.off('reaction_updated',    onReactionUpdated);
      socket.off('presence_update',     onPresenceUpdate);
      socket.off('typing_update',       onTypingUpdate);
      socket.off('hive_access_revoked', onHiveAccessRevoked);
      socket.off('channel_activity',    onChannelActivity);
      socket.off('unread_message',      onUnreadMessage);
      socket.off('room_read_state_changed', onRoomReadStateChanged);
      socket.off('poll_updated',        onPollUpdated);
      socket.off('plan_rsvp_updated',   onPlanRsvpUpdated);
      socket.off('suggestion_updated',  onSuggestionUpdated);
      socket.off('time_poll_updated',   onTimePollUpdated);
      socket.off('message_pinned',      onMessagePinned);
      socket.off('message_unpinned',    onMessageUnpinned);
      socket.off('disconnect',          onDisconnect);
      socket.off('connect',             onConnect);
      Object.values(typingTimers.current).forEach(clearTimeout);
      typingTimers.current = {};
    };
  }, [hiveId, userId, markSeen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Update 4A.2 — a message that arrived while backgrounded never advanced
    // the read boundary (onReceiveMessage gates on visibility too); check
    // again now that the tab is back in the foreground, in case the viewer
    // was already scrolled to the bottom the whole time.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      markSeen();
      advanceIfReached(activeChannelIdRef.current);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [markSeen]);

  // ── Typing emit ────────────────────────────────────────────────────────────
  function emitTypingStart() {
    const channelId = activeChannelIdRef.current;
    const now = Date.now();
    if (now - lastTypingEmit.current > 2000) {
      lastTypingEmit.current = now;
      socket.emit('typing_start', { hiveId, channelId });
    }
    if (typingIdleTimer.current) clearTimeout(typingIdleTimer.current);
    typingIdleTimer.current = setTimeout(() => socket.emit('typing_stop', { hiveId, channelId }), 3000);
  }

  function stopTyping() {
    if (typingIdleTimer.current) clearTimeout(typingIdleTimer.current);
    socket.emit('typing_stop', { hiveId, channelId: activeChannelIdRef.current });
  }

  // ── Context rail data for the active room ──────────────────────────────────
  useEffect(() => {
    if (!activeChannelId || dedicatedRoom) { setRail({ nextPlan: null, recentMedia: [], pin: null, pinnedDocs: [], itinerary: null }); return; }
    let live = true;
    api.get(`/api/hives/${hiveId}/channels/${activeChannelId}/rail`)
      .then(d => { if (live) setRail({ nextPlan: d.nextPlan ?? null,
                                       recentMedia: d.recentMedia ?? [], pin: d.pin ?? null,
                                       pinnedDocs: d.pinnedDocs ?? [], itinerary: d.itinerary ?? null }); })
      .catch(() => { if (live) setRail({ nextPlan: null, recentMedia: [], pin: null, pinnedDocs: [], itinerary: null }); });
    return () => { live = false; };
  }, [hiveId, activeChannelId, dedicatedRoom]);

  // ── Plan RSVP from a card in the stream ────────────────────────────────────
  // Only this reader's own viewer_rsvp is touched locally; the counts arrive
  // for everyone through plan_rsvp_updated.
  async function handlePlanRsvp(plan, status) {
    try {
      const r = await api.post(`/api/events/${plan.post_id}/rsvp`, { status: status ?? 'clear' });
      setMessages(prev => prev.map(m => m.plan?.post_id === plan.post_id
        ? { ...m, plan: { ...m.plan, viewer_rsvp: r.status, going_count: r.goingCount } }
        : m));
      return r;
    } catch (e) {
      // eslint-disable-next-line no-alert
      alert(e?.data?.error ?? 'Could not update your RSVP.');
      return null;
    }
  }

  // ── Poll voting ────────────────────────────────────────────────────────────
  async function handlePollVote(poll, optionIds) {
    try {
      const d = optionIds.length
        ? await api.post(`/api/hives/${hiveId}/polls/${poll.poll_id}/vote`, { optionIds })
        : await api.delete(`/api/hives/${hiveId}/polls/${poll.poll_id}/vote`);
      setMessages(prev => prev.map(m => m.poll?.poll_id === poll.poll_id
        ? { ...m, poll: d.poll } : m));
    } catch (e) {
      // eslint-disable-next-line no-alert
      alert(e?.data?.error ?? 'Could not record your vote.');
    }
  }

  // ── Plan suggestions (Prompt 60) ────────────────────────────────────────────
  function applySuggestionInStream(suggestion) {
    setMessages(prev => prev.map(m =>
      m.suggestion?.suggestion_id === suggestion.suggestion_id ? { ...m, suggestion } : m));
  }

  async function handleSuggestionVote(s, vote) {
    try {
      const { suggestion } = await api.post(
        `/api/hives/${hiveId}/plan-suggestions/${s.suggestion_id}/vote`, { vote });
      applySuggestionInStream(suggestion);
    } catch (e) {
      // eslint-disable-next-line no-alert
      alert(e?.data?.error ?? 'Could not record your vote.');
    }
  }

  // Lets the error through when edits are involved — the inline edit form
  // shows it next to the fields that failed, same pattern as Plans' SuggestionCard.
  async function handleSuggestionApprove(s, edits) {
    try {
      const { suggestion } = await api.post(
        `/api/hives/${hiveId}/plan-suggestions/${s.suggestion_id}/approve`, edits ? { edits } : {});
      applySuggestionInStream(suggestion);
    } catch (e) {
      if (edits) throw e;
      // eslint-disable-next-line no-alert
      alert(e?.data?.error ?? 'Could not approve the suggestion.');
    }
  }

  async function handleSuggestionDecline(s) {
    try {
      const { suggestion } = await api.post(
        `/api/hives/${hiveId}/plan-suggestions/${s.suggestion_id}/decline`);
      applySuggestionInStream(suggestion);
    } catch (e) {
      // eslint-disable-next-line no-alert
      alert(e?.data?.error ?? 'Could not decline the suggestion.');
    }
  }

  async function handleSuggestionWithdraw(s) {
    try {
      const { suggestion } = await api.post(
        `/api/hives/${hiveId}/plan-suggestions/${s.suggestion_id}/withdraw`);
      applySuggestionInStream(suggestion);
    } catch (e) {
      // eslint-disable-next-line no-alert
      alert(e?.data?.error ?? 'Could not withdraw the suggestion.');
    }
  }

  // ── Pin / unpin ────────────────────────────────────────────────────────────
  async function handlePin(msg) {
    const pinning = !msg.pinned_at;
    try {
      if (pinning) await api.post(`/api/hives/${hiveId}/messages/${msg.message_id}/pin`, {});
      else         await api.delete(`/api/hives/${hiveId}/messages/${msg.message_id}/pin`);
      // The socket broadcast updates both the stream and the rail, including
      // for everyone else in the room.
    } catch (e) {
      setSocketError(false);
      // eslint-disable-next-line no-alert
      alert(e?.data?.error ?? 'Could not change the pin.');
    }
  }

  function insertEmoji(emoji) {
    const el = composerRef.current;
    if (!el) { setDraftText(t => t + emoji); return; }
    const start = el.selectionStart ?? el.value.length;
    const end   = el.selectionEnd   ?? start;
    setDraftText(t => t.slice(0, start) + emoji + t.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + emoji.length, start + emoji.length);
      autoResize(el);
    });
  }

  // ── Textarea auto-resize ───────────────────────────────────────────────────
  function autoResize(el) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 5 * 24) + 'px';
  }

  function handleDraftChange(e) {
    const v = e.target.value;
    setDraftText(v);
    autoResize(e.target);

    // Open the picker on the "@word" or "#word" immediately before the caret.
    const trigger = mentionTrigger(v.slice(0, e.target.selectionStart ?? v.length));
    if (trigger?.kind === '@' && mentionTriggerState?.kind !== '@') setMentionOptionsTick(tick => tick + 1);
    setMentionTrigger(trigger);
    setMentionIdx(0);
    if (composerError) setComposerError(null);
    if (e.target.value.trim()) emitTypingStart();
    else stopTyping();
  }

  // ── File attachments ───────────────────────────────────────────────────────
  function handleFileSelect(e) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';

    const remaining = stagedFiles.some(file => file.recording) ? 0 : MAX_ATTACHMENTS - stagedFiles.length;
    const toAdd     = files.slice(0, remaining);

    const newEntries = toAdd.map(file => {
      const id        = `att-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const objectUrl = URL.createObjectURL(file);
      objectUrlsRef.current.push(objectUrl);
      return { id, file, objectUrl, status: 'uploading', cloudinary: null, errorMsg: null };
    });

    setStagedFiles(prev => [...prev, ...newEntries]);
    newEntries.forEach(entry => _uploadFile(entry));
  }

  function attachRecording(file) {
    const entry = { id: crypto.randomUUID(), file, status: 'uploading', recording: true };
    setVoiceRoom(null);
    setStagedFiles(previous => [...previous, entry]);
    void _uploadFile(entry);
  }

  async function _uploadFile(entry) {
    try {
      if (privateAttachments || entry.recording) {
        if (!['image/jpeg', 'image/png', 'image/webp', 'audio/wav', 'audio/x-wav', 'text/plain', 'text/csv'].includes(entry.file.type) || entry.file.size > 2 * 1024 * 1024) {
          throw new Error('Choose a JPEG, PNG, WebP, TXT, CSV, or PCM WAV file up to 2 MB.');
        }
        const path = `/api/hives/${hiveId}/channels/${activeChannelId}/private-images${entry.recording ? '?recording=1' : ''}`;
        const image = await api.put(path, entry.file.type === 'audio/x-wav' ? entry.file.slice(0, entry.file.size, 'audio/wav') : entry.file);
        setAllStagedFiles(prev => prev.map(file => file.id === entry.id ? {
          ...file, status: 'done', cloudinary: {
            ...image, resource_type: image.mime_type === 'image/webp' ? 'image' : 'raw', url: entry.objectUrl,
          },
        } : file));
        return;
      }
      if (entry.file.size > MAX_ATTACHMENT_BYTES) {
        throw new Error('File exceeds 25 MB limit.');
      }
      // POST, not GET: the route is registered with router.post, so a GET fell
      // through to the 404 handler and every chat upload failed with
      // "Not found" before Cloudinary was ever reached. The Hive banner and
      // plan-cover uploads already POST their signature requests.
      const sig  = await api.post(`/api/hives/${hiveId}/messages/upload-signature`, { channel_id: activeChannelId });
      const form = new FormData();
      form.append('file',      entry.file);
      form.append('api_key',   sig.api_key);
      form.append('timestamp', String(sig.timestamp));
      form.append('signature', sig.signature);
      form.append('folder',    sig.folder);

      const res  = await fetch(
        `https://api.cloudinary.com/v1_1/${sig.cloud_name}/auto/upload`,
        { method: 'POST', body: form },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message ?? 'Upload failed.');

      // Cloudinary accounts have a "Allow delivery of PDF and ZIP files"
      // security setting that is off by default. The upload succeeds either
      // way, but delivery of those two types then returns 401 with an empty
      // body — an attachment that looks fine and is silently broken. Check the
      // delivery URL once for those types and surface it instead.
      if (/\.(pdf|zip)$/i.test(entry.file.name)) {
        const probe = await fetch(data.secure_url, { method: 'GET' }).catch(() => null);
        if (!probe || !probe.ok) {
          throw new Error(
            `${entry.file.name.split('.').pop().toUpperCase()} delivery is blocked on this ` +
            `Cloudinary account (returned ${probe ? probe.status : 'no response'}). ` +
            `A Hive admin needs to enable "Allow delivery of PDF and ZIP files".`);
        }
      }

      setAllStagedFiles(prev => prev.map(f =>
        f.id === entry.id
          ? { ...f, status: 'done', cloudinary: {
                url:           data.secure_url,
                resource_type: data.resource_type,
                file_name:     entry.file.name,
                mime_type:     entry.file.type,
                bytes:         entry.file.size,
                width:         data.width  ?? null,
                height:        data.height ?? null,
              }}
          : f,
      ));
    } catch (err) {
      setAllStagedFiles(prev => prev.map(f =>
        f.id === entry.id ? { ...f, status: 'error', errorMsg: err.message } : f,
      ));
    }
  }

  function removeStagedFile(id) {
    setStagedFiles(prev => {
      const entry = prev.find(f => f.id === id);
      if (entry?.objectUrl) URL.revokeObjectURL(entry.objectUrl);
      return prev.filter(f => f.id !== id);
    });
  }

  // ── Send ───────────────────────────────────────────────────────────────────
  async function handleSend() {
    const shown    = draftText.trim();
    const readyAtts = stagedFiles.filter(f => f.status === 'done').map(f => f.cloudinary);

    if (!shown && readyAtts.length === 0) return;
    if (shown.length > 2000)              return;
    if (stagedFiles.some(f => f.status === 'uploading')) return; // wait for uploads

    // "#Room name" goes out as the room's token; only chosen labels convert.
    const capturedPicks = draftPicks;
    const text = composerToStored(shown, picksInText(shown, capturedPicks.rooms));
    const outgoing = outgoingMentions(text, capturedPicks);
    const messageFormat = markdownRoom === activeChannelId ? 'markdown' : 'plain';
    const capturedReply = replyTo;
    const capturedAtts  = readyAtts;
    const capturedStaged = stagedFiles;
    const sentChannelId = activeChannelId;

    setComposerError(null);
    // Clear the saved copy now, not after the 400 ms save delay: a reload or
    // a closed tab right after sending must not bring the sent text back.
    if (user?.userId) clearDraft(hiveDraftKey(user.userId, hiveId, sentChannelId));
    setDraftText('');
    setDraftPicks(() => emptyPicks());
    setMarkdownRoom(null);
    setReplyTo(null);
    setStagedFiles([]);
    stopTyping();
    if (composerRef.current) { composerRef.current.style.height = 'auto'; }

    const tempId     = `temp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const optimistic = {
      message_id:     tempId,
      hive_id:        hiveId,
      channel_id:     activeChannelId,
      sender_user_id: userId,
      message_text:   text || null,
      message_format: messageFormat,
      sent_at:        new Date().toISOString(),
      edited_at:      null,
      is_deleted:     false,
      sender: {
        user_id:           userId,
        full_name:         user?.fullName ?? null,
        profile_photo_url: user?.profilePhotoUrl ?? null,
        role:              hive?.my_role ?? 'member',
      },
      reply_to:    capturedReply ?? null,
      reactions:   [],
      attachments: capturedAtts,
      mentions:    capturedPicks.people.filter(p => outgoing.people.includes(p.id)).map(p => ({ user_id: p.id, full_name: p.name })),
      group_mentions: capturedPicks.groups.filter(g => labelAppears(text, g.label))
        .map(g => ({ kind: g.kind, role_id: g.roleId ?? null, label: g.label, includes_me: false })),
      _status:     'sending',
      // Reused as the client_nonce sent to the server, so onReceiveMessage
      // can tell "this is the socket echo of my own send" apart from a
      // genuinely new message, and replace this placeholder in place
      // instead of appending a second copy if the socket wins the race
      // against this very POST resolving.
      client_nonce: tempId,
    };

    setMessages(prev => [...prev, optimistic]);
    requestAnimationFrame(() => scrollToBottom());

    try {
      const payload = {
        reply_to_message_id: capturedReply?.message_id ?? null,
        channel_id:          activeChannelId,
        client_nonce:        tempId,
        message_format:      messageFormat,
      };
      if (text)                  payload.message_text = text;
      if (capturedAtts.length)   payload.attachments  = capturedAtts;

      // Only what is still in the sent text — editing a name out of the
      // draft must not mention that person.
      if (outgoing.people.length) payload.mentionUserIds = outgoing.people;
      if (outgoing.groups.length) payload.groupMentions = outgoing.groups;
      setMessages(prev => prev.map(m => m.message_id === tempId ? { ...m, _payload: payload } : m));

      const real = await api.post(`/api/hives/${hiveId}/messages`, payload);
      setMessages(prev => {
        // The socket's receive_message may have already won the race and
        // replaced the placeholder (matched by client_nonce) with the real
        // message — if so, just drop the temp entry instead of mapping,
        // so this never creates a second copy under the real message_id.
        if (prev.some(m => m.message_id === real.message_id && m.message_id !== tempId)) {
          return prev.filter(m => m.message_id !== tempId);
        }
        return prev.map(m => m.message_id === tempId ? { ...real, _status: 'sent' } : m);
      });
      markSeen();
      if (isPairActive) loadChats(); // refresh preview text + ordering
    } catch (error) {
      // The server refused this message (not allowed, over a limit, a room
      // link it can't accept): nothing was sent, so put everything back in
      // the composer and say why beside it.
      if ([400, 403, 429].includes(error?.status)) {
        setMessages(prev => prev.filter(m => m.message_id !== tempId));
        setRoomDrafts(previous => previous[sentChannelId]?.trim() ? previous : { ...previous, [sentChannelId]: shown });
        setRoomPicks(previous => (previous[sentChannelId]?.people?.length || previous[sentChannelId]?.groups?.length ||
          previous[sentChannelId]?.rooms?.length) ? previous : { ...previous, [sentChannelId]: capturedPicks });
        if (activeChannelIdRef.current === sentChannelId) {
          setReplyTo(current => current ?? capturedReply);
          setStagedFiles(current => current.length ? current : capturedStaged);
          if (messageFormat === 'markdown') setMarkdownRoom(sentChannelId);
        }
        setComposerError({ channelId: sentChannelId, message: error.message || 'This message couldn’t be sent.' });
        return;
      }
      setMessages(prev => prev.map(m =>
        m.message_id === tempId ? { ...m, _status: 'failed' } : m,
      ));
    }
  }

  const mentionMatches = menuItemsFor(mentionTriggerState);

  function insertMention(item) {
    const el = composerRef.current;
    const caret = el?.selectionStart ?? draftText.length;
    const trigger = mentionTrigger(draftText.slice(0, caret));
    if (!trigger) { setMentionTrigger(null); return; }
    const { value, caret: pos } = applyPick(draftText, caret, trigger, pickText(item));
    setDraftPicks(picks => addPick(picks, item));
    setDraftText(value);
    setMentionTrigger(null);
    requestAnimationFrame(() => {
      // If the next key already landed, leave the caret where it is.
      if (!el || el.value !== value) return;
      el.focus();
      el.setSelectionRange(pos, pos);
      autoResize(el);
    });
  }

  function handleComposerKey(e) {
    if (mentionTriggerState && mentionMatches.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIdx(i => (i + 1) % mentionMatches.length); return; }
      if (e.key === 'ArrowUp')   { e.preventDefault(); setMentionIdx(i => (i - 1 + mentionMatches.length) % mentionMatches.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); insertMention(mentionMatches[mentionIdx]); return; }
      // stopPropagation: ContextRail also listens for Escape on document,
      // and would otherwise close behind the mention picker it had nothing
      // to do with.
      if (e.key === 'Escape')    { e.preventDefault(); e.stopPropagation(); setMentionTrigger(null); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  }

  // ── Retry / discard ────────────────────────────────────────────────────────
  async function handleRetry(tempId) {
    const msg = messagesRef.current.find(m => m.message_id === tempId);
    if (!msg) return;
    setMessages(prev => prev.map(m => m.message_id === tempId ? { ...m, _status: 'sending' } : m));
    try {
      // Resend already-uploaded attachment metadata — do not re-upload files
      const payload = msg._payload ? { ...msg._payload } : {
        reply_to_message_id: msg.reply_to?.message_id ?? null,
        channel_id:          msg.channel_id ?? activeChannelIdRef.current,
        message_format:      msg.message_format,
        client_nonce:        tempId,
      };
      if (!msg._payload && msg.message_text)        payload.message_text = msg.message_text;
      if (!msg._payload && msg.attachments?.length) payload.attachments  = msg.attachments;

      const real = await api.post(`/api/hives/${hiveId}/messages`, payload);
      setMessages(prev => {
        if (prev.some(m => m.message_id === real.message_id && m.message_id !== tempId)) {
          return prev.filter(m => m.message_id !== tempId);
        }
        return prev.map(m => m.message_id === tempId ? { ...real, _status: 'sent' } : m);
      });
    } catch {
      setMessages(prev => prev.map(m =>
        m.message_id === tempId ? { ...m, _status: 'failed' } : m,
      ));
    }
  }

  function handleDiscard(tempId) {
    setMessages(prev => prev.filter(m => m.message_id !== tempId));
  }

  // ── Reply ──────────────────────────────────────────────────────────────────
  function startReply(msg) {
    setReplyTo({
      message_id:  msg.message_id,
      sender_name: msg.sender?.full_name ?? 'Unknown',
      snippet:     roomTokensToText(msg.message_text, rooms)?.replace(/:hive-(emoji|sticker)-[a-f0-9-]{36}:/gi, '[Hive $1]').slice(0, 90) ?? '',
    });
    composerRef.current?.focus();
  }

  // ── Edit ───────────────────────────────────────────────────────────────────
  function startEdit(msg) {
    setEditingId(msg.message_id);
    // The edit box shows "#Room name"; the picks remember which room each
    // label means (a room you can't see keeps its token when saved as is).
    const { text, picks: roomPicksForEdit } = storedToComposer(msg.message_text ?? '', rooms);
    setEditText(text);
    // Seed from this message's own mentions, so an edit that never touches
    // them resubmits the same set — the server alerts only people it hasn't
    // alerted about this message before.
    setEditPicks({
      people: (msg.mentions ?? []).filter(m => m.full_name).map(m => ({ name: m.full_name, id: m.user_id })),
      groups: (msg.group_mentions ?? []).map(g => ({ kind: g.kind, label: g.label, ...(g.kind === 'role' ? { roleId: g.role_id } : {}) })),
      rooms: roomPicksForEdit,
    });
    setEditMentionTrigger(null);
    setEditError(null);
  }

  function handleEditDraftChange(value, caret) {
    setEditText(value);
    const trigger = mentionTrigger(value.slice(0, caret ?? value.length));
    if (trigger?.kind === '@' && editMentionTrigger?.kind !== '@') setMentionOptionsTick(tick => tick + 1);
    setEditMentionTrigger(trigger);
    setEditMentionIdx(0);
    if (editError) setEditError(null);
  }

  const editMentionMatches = menuItemsFor(editMentionTrigger);

  function insertEditMention(item, el) {
    const caret = el?.selectionStart ?? editText.length;
    const trigger = mentionTrigger(editText.slice(0, caret));
    if (!trigger) { setEditMentionTrigger(null); return; }
    const { value, caret: pos } = applyPick(editText, caret, trigger, pickText(item));
    setEditPicks(picks => addPick(picks, item));
    setEditText(value);
    setEditMentionTrigger(null);
    requestAnimationFrame(() => {
      if (!el || el.value !== value) return;
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  }

  async function saveEdit(messageId) {
    const shown = editText.trim();
    if (!shown || editSaving) return;
    setEditSaving(true);
    setEditError(null);
    try {
      const text = composerToStored(shown, picksInText(shown, editPicks.rooms));
      // Same rule the compose box uses: only what is still in the saved
      // text counts, and group mentions still present are sent again so
      // the server keeps them.
      const outgoing = outgoingMentions(text, editPicks);
      const updated = await api.patch(`/api/messages/${messageId}`, {
        message_text: text,
        ...(outgoing.people.length ? { mentionUserIds: outgoing.people } : {}),
        ...(outgoing.groups.length ? { groupMentions: outgoing.groups } : {}),
      });
      setMessages(prev => prev.map(m => m.message_id === messageId ? { ...updated, _status: 'sent' } : m));
      setEditingId(null);
      setEditPicks(emptyPicks());
    } catch (error) {
      // Keep the edit open with the person's text, and say why.
      setEditError(error?.message || 'This edit couldn’t be saved.');
    }
    finally { setEditSaving(false); }
  }

  function cancelEdit() { setEditingId(null); setEditText(''); setEditMentionTrigger(null); setEditError(null); }

  // ── Delete ─────────────────────────────────────────────────────────────────
  async function handleDelete(messageId) {
    if (!window.confirm('Delete this message?')) return;
    try {
      await api.delete(`/api/messages/${messageId}`);
      setMessages(prev => prev.map(m =>
        m.message_id === messageId ? { ...m, is_deleted: true, message_text: null } : m,
      ));
    } catch {}
  }

  // ── Reaction ───────────────────────────────────────────────────────────────
  async function handleReaction(messageId, emoji) {
    try {
      const result = await api.post(`/api/messages/${messageId}/reactions`, { emoji });
      setMessages(prev => prev.map(m =>
        m.message_id === messageId ? { ...m, reactions: result.reactions } : m,
      ));
    } catch {}
  }

  // ── Channel navigation ────────────────────────────────────────────────────
  function handleChannelSelect(channelId) {
    setUnavailableRoomHive(null);
    if (channelId === activeChannelId) return;
    navigate(`/hive/${hiveId}/chat/${channelId}`);
  }

  function handleChannelCreated(newChannel) {
    setChannels(prev => [...prev, newChannel]);
    setShowCreateChannel(false);
    navigate(`/hive/${hiveId}/chat/${newChannel.channel_id}`);
  }

  const announcementReadOnly = !isOwner &&
    (activeChannel?.channel_type === 'announcement' || activeChannel?.staff_posts_only === true);
  const activeChat = chats.find(c => c.channel_id === activeChannelId);
  const isPairActive = !activeChannel && !!activeChat;
  // A ride chat (Prompt 66) can have a driver + several confirmed riders —
  // other_members is already the full list server-side, so join all of them
  // instead of only ever showing the first (that silently dropped everyone
  // else for 3+-person pair chats, trios included).
  const pairOther = activeChat?.other_members?.[0] ?? null;
  const pairHeaderName = (activeChat?.other_members?.length
    ? activeChat.other_members.map(p => p.full_name).filter(Boolean).join(', ')
    : null) ?? 'Member';
  const canManageChannels = isOwner || (hive?.my_role === 'admin');

  async function answerMetPrompt(response) {
    setMetPromptDismissed(true);
    if (!activeChat?.pair_id) return;
    try {
      await api.post(`/api/hives/${hiveId}/tools/coffee_chats/pairs/${activeChat.pair_id}/met`, { response });
      loadChats();
    } catch { /* banner is already dismissed locally either way */ }
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  const annotated  = annotate(messages);
  const memberCount = hive?.member_count ?? members.length;

  const lastConfirmedOwnIdx = (() => {
    for (let i = annotated.length - 1; i >= 0; i--) {
      const m = annotated[i];
      if (m.sender_user_id === userId && m._status === 'sent' && !m.is_deleted) return i;
    }
    return -1;
  })();

  const uploading     = stagedFiles.some(f => f.status === 'uploading');
  const anyReady      = stagedFiles.some(f => f.status === 'done');
  const canSend       = (draftText.trim() || anyReady) && draftText.length <= 2000 && !uploading;

  const { collection: chatAssets } = useChatAssets(hiveId, Boolean(hive?.my_role));
  const appearanceDialog = useRef(null);
  const appearance = hive?.chat_appearance ?? {};
  const allowWallpaper = Boolean(hive?.my_role) && !hideBackground && !reading.hideWallpaper;
  const { appearance: roomAppearance } = useRoomAppearance(hiveId,
    activeChannel?.kind !== 'pair' ? activeChannelId : null, allowWallpaper);
  const legacy = roomAppearance ? roomAppearance.legacy_preset : activeChannel?.background_preset;
  const roomSettings = roomAppearance?.settings ?? {};
  const { wallpaper } = useChatWallpaper(hiveId, allowWallpaper && !roomAppearance?.wallpaper && !legacy);
  const shared = hideBackground || legacy ? {} : appearance;
  const appearanceAttributes = chatAppearanceAttributes(
    { ...shared, ...(!hideBackground && roomSettings), ...(reading.accent ? { accent: reading.accent } : {}) },
    hideBackground ? 'classic' : roomSettings.preset ?? legacy ?? hive?.chat_background ?? 'classic',
    allowWallpaper ? roomAppearance?.url ?? wallpaper : null,
  );

  return (
    <ChatAssetContext.Provider value={chatAssets}>
    <ChatRoomsContext.Provider value={roomsContext}>
    <div className="hc-root" {...appearanceAttributes}
      data-chat-size={reading.size} data-chat-spacing={reading.spacing} data-chat-motion={reading.motion}>
      {planOpen && (
        <CreatePlanModal
          hiveId={hiveId}
          mode={planModalMode ?? 'create'}
          prefill={planSource ? { description: roomTokensToText(planSource.message_text, rooms) } : undefined}
          sourceMessageId={planSource?.message_id}
          planRules={{ plan_approval: planApproval, vote_window_hours: hive?.vote_window_hours }}
          channelId={activeChannelId}
          onClose={() => { setPlanOpen(false); setPlanSource(null); }}
          onCreated={async (result, kind) => {
            setPlanOpen(false);
            setPlanSource(null);
            // A suggestion already posted and broadcast its own chat message
            // as part of its transaction — it arrives over the socket like
            // any other message, same as a poll's.
            if (kind === 'suggestion') return;
            const plan = result;
            // Posting the plan as a message is what puts the card in the room.
            try {
              // Use the REST response locally. The socket broadcast is
              // depersonalised on purpose, so the creator would otherwise see
              // their own auto-RSVP as unset until a reload.
              const msg = await api.post(`/api/hives/${hiveId}/messages`,
                {
                  channel_id: planSource?.channel_id ?? activeChannelId,
                  planPostId: plan.post_id,
                  ...(planSource ? { reply_to_message_id: planSource.message_id } : {}),
                });
              setMessages(prev => prev.some(m => m.message_id === msg.message_id)
                ? prev.map(m => m.message_id === msg.message_id ? msg : m)
                : [...prev, msg]);
            } catch (e) {
              // eslint-disable-next-line no-alert
              alert(e?.data?.error ?? 'The plan was created but could not be posted here.');
            }
          }}
        />
      )}

      {inviteOpen && (
        <HiveInviteModal
          hiveId={hiveId}
          hiveName={hive?.hive_name}
          isOwnerOrAdmin={isOwner}
          onClose={() => setInviteOpen(false)}
        />
      )}

      {findTimeOpen && (
        <CreateTimePollModal
          hiveId={hiveId}
          channelId={activeChannelId}
          onClose={() => setFindTimeOpen(false)}
          onCreated={() => {
            setFindTimeOpen(false);
            // The poll's own card message was posted server-side, in the
            // same transaction as the poll itself (Prompt 62 Part 0.1) — it
            // arrives over the socket like any other message.
          }}
        />
      )}

      {pollOpen && (
        <CreatePollModal
          hiveId={hiveId}
          channelId={activeChannelId}
          channelName={roomDisplayName(activeChannel)}
          onClose={() => setPollOpen(false)}
          onCreated={() => setPollOpen(false)}
          /* the poll's message arrives over the socket like any other */
        />
      )}

      {pinsOpen && (
        <PinsModal
          hiveId={hiveId}
          channelId={activeChannelId}
          channelName={roomDisplayName(activeChannel)}
          onClose={() => setPinsOpen(false)}
          onJumpToMessage={jumpToMessage}
        />
      )}

      {blockTarget && (
        <BlockModal
          userId={blockTarget.userId}
          name={blockTarget.name}
          onClose={() => setBlockTarget(null)}
          onBlocked={() => handleBlocked(blockTarget.name)}
        />
      )}
      {blockToast && (
        <div className="sf-toast-wrap"><div className="sf-toast">{blockToast}</div></div>
      )}

      {reportTarget && (
        <ReportModal
          targetType="message"
          targetId={reportTarget.messageId}
          title="Report this message"
          personName={reportTarget.senderId !== userId ? reportTarget.senderName : null}
          onClose={() => setReportTarget(null)}
          onReported={() => handleReported(reportTarget.messageId)}
        />
      )}

      {preferencesRoom === activeChannelId && activeChannelId && <RoomMessagePreferences
        key={activeChannelId} hiveId={hiveId} channelId={activeChannelId} onClose={() => setPreferencesRoom(null)} />}
      {icebreakerOpen && <div className="hc-modal-overlay" onClick={() => setIcebreakerOpen(false)}>
        <section className="hc-modal" role="dialog" aria-label="Icebreaker prompts" aria-modal="true"
          onClick={event => event.stopPropagation()} onKeyDown={event => {
            if (event.key === 'Escape') setIcebreakerOpen(false);
          }}>
          <div className="hc-modal-body">
            <p>{prompt}</p>
            <div className="hc-format-controls">
              <button type="button" autoFocus onClick={() => setIcebreakerIndex(index => index + 1)}>Another prompt</button>
              <button type="button" onClick={addIcebreaker}>Add to draft</button>
              <button type="button" onClick={() => setIcebreakerOpen(false)}>Close</button>
            </div>
          </div>
        </section>
      </div>}
      {messageActions && activeChannelId && <MessageActionsDialog key={activeChannelId}
        hiveId={hiveId} channelId={activeChannelId} kind={messageActions.kind} sourceId={messageActions.source}
        draft={messageActions.kind === 'schedule' ? draftText : ''} markdown={markdownRoom === activeChannelId}
        draftPicks={messageActions.kind === 'schedule' ? draftPicks : undefined} rooms={rooms}
        attachments={messageActions.kind === 'schedule' ? stagedFiles.map(file => file.cloudinary) : []}
        onScheduled={() => {
          setDraftText(''); setMarkdownRoom(null); setDraftPicks(() => emptyPicks());
          stagedFiles.forEach(file => removeStagedFile(file.id));
        }} onClose={() => setMessageActions(null)} />}
      {showCreateChannel && (
        <CreateChannelModal
          hiveId={hiveId}
          liveEnabled={liveEnabled}
          onClose={() => setShowCreateChannel(false)}
          onCreated={handleChannelCreated}
        />
      )}

      {/* On phones this is a drawer; showRooms only matters there. */}
      {showRooms && <div className="hc-rooms-scrim" onClick={() => setShowRooms(false)} />}
      <RoomsRail
        channels={channels}
        activity={liveRoomActivity.rooms}
        chats={chats}
        activeChannelId={activeChannelId}
        unreadCounts={unreadCounts}
        draftChannelIds={draftChannelIds}
        onSelect={(id) => { handleChannelSelect(id); setShowRooms(false); }}
        onAddRoom={() => { setShowCreateChannel(true); setShowRooms(false); }}
        canManage={canManageChannels}
        open={showRooms}
        members={members}
        presenceData={presenceData}
      />

      {/* Center */}
      <div className="hc-center">
        {unavailableRoomHive === hiveId && <div className="hc-socket-error" role="status">
          This room is unavailable.
          <button type="button" onClick={() => setUnavailableRoomHive(null)}>Dismiss</button>
        </div>}
        {/* Header */}
        <div className="hc-header">
          <button
            type="button"
            className="hc-header-rooms-btn"
            onClick={() => setShowRooms(v => !v)}
            aria-label="Show rooms"
            aria-expanded={showRooms}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                 strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>

          {isPairActive && (
            <Avatar name={pairHeaderName} src={pairOther?.profile_photo_url} size={22} />
          )}
          <div className="hc-header-left">
            <h1 className="hc-header-room">
              {isPairActive ? pairHeaderName : roomDisplayName(activeChannel) ?? '…'}
            </h1>
            {isPairActive ? (
              <p className="hc-header-desc">Just the two of you — nobody else in this Hive can see this chat.</p>
            ) : activeChannel?.description && (
              <p className="hc-header-desc">{activeChannel.description}</p>
            )}
          </div>

          <div className="hc-header-actions">
            <button type="button" className="hc-header-icon-btn"
              aria-label="Chat appearance" title="Chat appearance" onClick={() => appearanceDialog.current?.showModal()}>
              <Ico name="appearance" />
            </button>
            {joinLiveRoom && isOwner && activeChannel && !dedicatedRoom && (
              <button type="button" className="hc-header-members" onClick={() => joinLiveRoom({
                channelId: activeChannel.channel_id, name: roomDisplayName(activeChannel),
                members: Object.fromEntries(members.map(person => [person.user_id, person.full_name])),
                memberRoles: Object.fromEntries(members.map(person => [person.user_id, person.role])),
              })}>Join live room</button>
            )}

            {!dedicatedRoom && activeChannelId && (
              <details className="hc-action-overflow hc-room-actions-overflow" onToggle={event => {
                if (event.currentTarget.open) event.currentTarget.querySelector('.hc-overflow-options')
                  ?.scrollIntoView({ block: 'nearest' });
              }} onClick={event => { if (event.target.closest('button')) event.currentTarget.open = false; }}>
                <summary aria-label="Room actions" title="Room actions">&#8943;</summary>
                <div className="hc-overflow-options">
                  <button className="hc-action-btn" onClick={markRoomReadAction}>Mark as read</button>
                  <button className="hc-action-btn" onClick={markRoomUnreadAction}>Mark as unread</button>
                  <button className="hc-action-btn" onClick={jumpToFirstUnreadAction}>Jump to first unread</button>
                  <button className="hc-action-btn" onClick={() => copyRoomLink(activeChannelId)}>Copy room link</button>
                  <button className="hc-action-btn" onClick={() => setPreferencesRoom(activeChannelId)}>Room notifications</button>
                </div>
              </details>
            )}
            {!dedicatedRoom && activeChannelId && <button type="button" className="hc-header-icon-btn"
              aria-label="Room notifications" title="Room notifications" onClick={() => setPreferencesRoom(activeChannelId)}>
              <Ico name="bell" />
            </button>}
            {!dedicatedRoom && <button type="button" ref={searchTrigger} className="hc-header-icon-btn" aria-expanded={searchOpen}
              aria-label="Find messages" title="Find messages" onClick={() => { setThread(null); setSearchOpen(open => !open); }}>
              <Ico name="search" />
            </button>}

            {!isPairActive && !dedicatedRoom && (
              <button
                type="button"
                className="hc-header-icon-btn hc-header-icon-btn--wide"
                onClick={() => setShowContext(v => !v)}
                aria-label={showContext ? 'Hide the context rail' : 'Show the context rail'}
                aria-expanded={showContext}
                title={showContext ? 'Hide members' : 'Show members'}
              >
                <Ico name="users" /> {memberCount} <span aria-hidden="true">›</span>
              </button>
            )}
          </div>
        </div>

        {dedicatedRoom ? <LiveRoomPreview key={activeChannelId} room={activeChannel}
          availability={liveEnabled ? liveRoomActivity : null}
          active={liveCall?.channelId === activeChannelId} busy={liveCallBusy}
          onExpand={expandLiveRoom} onJoin={devicePreferences => joinLiveRoom?.({
            channelId: activeChannelId, name: roomDisplayName(activeChannel), kind: activeChannel.channel_type,
            members: Object.fromEntries(members.map(person => [person.user_id, person.full_name])),
              memberRoles: Object.fromEntries(members.map(person => [person.user_id, person.role])),
            devicePreferences,
          })} /> : <>
        {searchOpen && <ChatSearchPanel key={activeChannelId} hiveId={hiveId} roomId={activeChannelId}
          onClose={() => { setSearchOpen(false); searchTrigger.current?.focus(); }} />}
        {thread && <ChatThreadPanel hiveId={hiveId} roomId={activeChannelId} root={thread} blockedIds={blockedIds} viewerId={userId}
          onClose={() => setThread(null)}
          onReply={canPost && !announcementReadOnly ? () => { startReply(thread); setThread(null); } : undefined} />}
        {bookmarkFeedback && <div className="hc-socket-error" role="status">{bookmarkFeedback}</div>}
        {messageTarget && <div className="hc-socket-error">
          {messageLinkError && <span role="alert">{messageLinkError} </span>}
          <Link to={`/hive/${hiveId}/chat/${activeChannelId ?? routeChannelId}`}>Return to latest messages</Link>
        </div>}

        {reconnecting && (
          <div className="hc-socket-error" role="status">
            Reconnecting…
          </div>
        )}

        {isPairActive && activeChat?.pending_met_prompt && !metPromptDismissed && (
          <div className="hc-met-prompt" role="status">
            <span>Did you and {pairHeaderName} meet up?</span>
            <div className="hc-met-prompt-btns">
              <button type="button" className="hc-met-btn hc-met-btn--yes"
                      onClick={() => answerMetPrompt('yes')}>Yes</button>
              <button type="button" className="hc-met-btn"
                      onClick={() => answerMetPrompt('not_yet')}>Not yet</button>
              <button type="button" className="hc-met-btn"
                      onClick={() => answerMetPrompt('skip')}>Skip</button>
            </div>
          </div>
        )}

        {appearance.banner && <div className="hc-appearance-banner">{appearance.banner}</div>}
        {/* Messages + pill wrapper */}
        <div className="hc-messages-wrap hc-appearance-surface">
          <div
            className="hc-messages"
            ref={scrollAreaRef}
            onScroll={handleScroll}
            onWheel={event => { if (event.deltaY > 0) noteReadingGesture(); }}
            onTouchStart={event => { touchYRef.current = event.touches[0]?.clientY ?? null; }}
            onTouchMove={event => {
              const y = event.touches[0]?.clientY;
              if (touchYRef.current != null && y < touchYRef.current) noteReadingGesture();
              touchYRef.current = y ?? null;
            }}
            onKeyDown={event => {
              if (event.target === event.currentTarget && (['ArrowDown', 'PageDown', 'End'].includes(event.key) ||
                (event.key === ' ' && !event.shiftKey))) noteReadingGesture();
            }}
            tabIndex={0}
            role="log"
            aria-label="Chat messages"
            aria-live="polite"
          >
            {loadingOlder && <div className="hc-load-older">Loading older messages…</div>}
            {loading && <MessageSkeleton />}

            {!loading && loadError && (
              <div className="hc-socket-error" role="status">
                This room's messages couldn't be loaded.
                <button type="button" onClick={() => setReloadKey(k => k + 1)}>Try again</button>
              </div>
            )}

            {!loading && !loadError && annotated.length === 0 && (
              <div className="hc-empty">
                <div className="hc-empty-glyph">⬡</div>
                <h2 className="hc-empty-title">
                  {isPairActive ? `Say hi to ${pairHeaderName}`
                    : activeChannel && activeChannel.name !== 'general'
                    ? `Welcome to ${activeChannel.name}`
                    : `Welcome to the beginning of ${hive?.hive_name ?? 'this Hive'}`}
                </h2>
                <p className="hc-empty-sub">
                  {isPairActive ? 'Just the two of you — start the conversation.' : 'Every great Hive starts with its first conversation.'}
                </p>
                {hive?.icebreaker && (
                  <div className="hc-icebreaker-card">
                    <div className="hc-icebreaker-label">Break the ice</div>
                    <p className="hc-icebreaker-text">"{hive.icebreaker}"</p>
                    <button
                      className="hc-icebreaker-btn"
                      onClick={() => {
                        if (!draftText.trim()) setDraftText(hive.icebreaker);
                        composerRef.current?.focus();
                        autoResize(composerRef.current);
                      }}
                    >
                      Use this icebreaker
                    </button>
                  </div>
                )}
                {!isPairActive && canPost && !announcementReadOnly && emptyShortcuts.length > 0 && (
                  <div className="hc-empty-shortcuts">
                    {emptyShortcuts.map(item => item.action === 'tool' ? (
                      <Link key={item.label} to={`/hive/${hiveId}/tools/${item.toolKey}`} className="hc-empty-shortcut">
                        <Ico name={item.icon} /> {item.label}
                      </Link>
                    ) : (
                      <button key={item.label} type="button" className="hc-empty-shortcut" onClick={() => {
                        if (item.action === 'seed') {
                          if (!draftText.trim()) setDraftText(item.text);
                          composerRef.current?.focus();
                          autoResize(composerRef.current);
                        } else if (item.action === 'icebreaker') setIcebreakerOpen(true);
                        else if (item.action === 'plan') setPlanOpen(true);
                        else if (item.action === 'findtime') setFindTimeOpen(true);
                        else if (item.action === 'invite') setInviteOpen(true);
                      }}>
                        <Ico name={item.icon} /> {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {!loading && annotated.map((msg, i) => (
              <div key={msg.message_id} id={`hive-message-${msg.message_id}`} tabIndex={-1} data-message-id={msg.message_id}>
                {msg._showDay && (
                  <div className="hc-day-divider">
                    <span className="hc-day-pill">{formatDay(msg.sent_at)}</span>
                  </div>
                )}
                {unreadSeparatorId === msg.message_id && (
                  <div className="hc-unread-divider" role="separator" aria-label="New messages">
                    <span className="hc-unread-divider-label">New messages</span>
                    <button type="button" className="hc-unread-divider-jump"
                      onClick={() => { markRoomReadAction(); requestAnimationFrame(() => scrollToBottom(true)); }}>
                      Jump to latest
                    </button>
                  </div>
                )}
                <MessageRow
                  msg={msg}
                  onPin={handlePin}
                  onPlanRsvp={handlePlanRsvp}
                  onPollVote={handlePollVote}
                  onSuggestionVote={handleSuggestionVote}
                  onSuggestionApprove={handleSuggestionApprove}
                  onSuggestionDecline={handleSuggestionDecline}
                  onSuggestionWithdraw={handleSuggestionWithdraw}
                  voteMode={voteMode}
                  isOwn={msg.sender_user_id === userId}
                  isLast={i === lastConfirmedOwnIdx}
                  members={members}
                  userId={userId}
                  isOwner={isOwner}
                  onReply={startReply}
                  onBookmark={saveBookmark}
                  onCopyLink={copyMessageLink}
                  onMarkUnread={markMessageUnreadAction}
                  onRemind={source => setMessageActions({ kind: 'reminder', source })}
                  onThread={message => { setSearchOpen(false); setThread(message); }}
                  onPlanDraft={isOwner && !isPairActive && (!msg._status || msg._status === 'sent') ? message => {
                    setPlanSource(message);
                    setPlanOpen(true);
                  } : undefined}
                  onEdit={startEdit}
                  onDelete={handleDelete}
                  onReaction={handleReaction}
                  editingId={editingId}
                  editText={editText}
                  onEditChange={handleEditDraftChange}
                  onEditSave={saveEdit}
                  onEditCancel={cancelEdit}
                  editMentionTrigger={editMentionTrigger}
                  editMentionMatches={editMentionMatches}
                  editMentionIdx={editMentionIdx}
                  onEditMentionIdxChange={setEditMentionIdx}
                  onEditMentionPick={insertEditMention}
                  onEditMentionClose={() => setEditMentionTrigger(null)}
                  editError={editingId === msg.message_id ? editError : null}
                  onRetry={handleRetry}
                  onDiscard={handleDiscard}
                  blockedIds={blockedIds}
                  onBlock={setBlockTarget}
                  onReport={setReportTarget}
                  reportedByMe={reportedIds.has(msg.message_id)}
                />
              </div>
            ))}
          </div>

          {newMsgCount > 0 && (
            <button className="hc-new-pill" onClick={() => { markRoomReadAction(); scrollToBottom(true); }}>
              ↓ {newMsgCount} new message{newMsgCount !== 1 ? 's' : ''}
            </button>
          )}
        </div>

        <TypingIndicator typingUsers={typingUsers} currentUserId={userId} members={members} />

        {/* Composer */}
        {announcementReadOnly ? (
          <div className="hc-composer-gate">{activeChannel.channel_type === 'announcement'
            ? 'Only Hive owners and admins can post in Announcements.'
            : 'Only Hive owners and admins can post in this room.'}</div>
        ) : !canPost ? (
          <div className="hc-composer-gate">
            Complete onboarding to join the conversation.{' '}
            <Link to={`/welcome/hive/${hiveId}`}>View steps →</Link>
          </div>
        ) : (
          <div className="hc-composer">
            {replyTo && (
              <div className="hc-reply-strip">
                <div className="hc-reply-strip-body">
                  <div className="hc-reply-strip-name">Replying to {replyTo.sender_name}</div>
                  <div className="hc-reply-strip-text">{replyTo.snippet}</div>
                </div>
                <button className="hc-reply-cancel" onClick={() => setReplyTo(null)} aria-label="Cancel reply">✕</button>
              </div>
            )}

            {/* Staged file chips */}
            <StagedFileChips files={stagedFiles} onRemove={removeStagedFile} />
            {/:hive-(emoji|sticker)-/i.test(draftText) && <div className="hc-custom-draft" aria-label="Message preview">
              <ChatAssetText text={draftText} />
            </div>}

            {mentionTriggerState && (
              <MentionMenu id="hc-composer-menu" kind={mentionTriggerState.kind} items={mentionMatches}
                activeIndex={mentionIdx} onHover={setMentionIdx} onPick={insertMention} />
            )}
            {composerError?.channelId === activeChannelId && (
              <p className="hc-composer-error" role="alert">{composerError.message}</p>
            )}

            {formatRoom === activeChannelId && activeChannelId && <MessageFormatTools
                field={composerRef} value={draftText} onChange={setDraftText} onFormat={() => setMarkdownRoom(activeChannelId)} />}
              {voiceRoom === activeChannelId && activeChannelId && !activeChannel?.attachments_disabled &&
                <VoiceRecorder key={activeChannelId} onAttach={attachRecording} onClose={() => setVoiceRoom(null)} />}
            <div className="hc-composer-row">
              <div className="hc-plus-wrap" ref={plusWrapper} onKeyDown={event => {
                if (event.key === 'Escape' && plusOpen) {
                  event.preventDefault();
                  event.stopPropagation();
                  dismissComposerMenu();
                }
              }}>
              <button
                type="button"
                className="hc-plus-btn"
                ref={plusTrigger}
                onClick={() => setPlusOpen(o => !o)}
                aria-label="Add to this message"
                aria-haspopup="menu"
                aria-expanded={plusOpen}
                title="Add a photo, file, plan or poll"
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                     strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </button>
              {plusOpen && (
                <>
                  <div className="hc-plus-menu" role="menu" aria-label="Add to this message">
                    <section className="hc-composer-group"><h3>Media and messaging</h3>
                      <button type="button" role="menuitem" className="hc-plus-item"
                            disabled={activeChannel?.attachments_disabled}
                            onClick={() => { setPlusOpen(false); imageInputRef.current?.click(); }}>
                      🖼 Photo or video
                      </button>
                      <button type="button" role="menuitem" className="hc-plus-item"
                            disabled={activeChannel?.attachments_disabled}
                            onClick={() => { setPlusOpen(false); fileInputRef.current?.click(); }}>
                      📎 File
                      </button>
                      <button type="button" role="menuitem" className="hc-plus-item" onClick={() => {
                      setPlusOpen(false);
                      setFormatRoom(formatRoom === activeChannelId ? null : activeChannelId);
                      }}><Ico name="note" /> Formatting tools</button>
                      {activeChannelId && <button type="button" role="menuitem" className="hc-plus-item"
                      disabled={(!draftText.trim() && !stagedFiles.length) ||
                        stagedFiles.some(file => file.status !== 'done' || !file.cloudinary?.private_image_id)}
                      onClick={() => { setPlusOpen(false); setMessageActions({ kind: 'schedule' }); }}><Ico name="calendar" /> Schedule message</button>}
                      <button type="button" role="menuitem" className="hc-plus-item"
                      onClick={() => { setPlusOpen(false); setMessageActions({}); }}><Ico name="calendar" /> Scheduled messages and reminders</button>

                      <button type="button" role="menuitem" className="hc-plus-item"
                      disabled={activeChannel?.attachments_disabled || stagedFiles.length > 0}
                      onClick={() => { setPlusOpen(false); setVoiceRoom(activeChannelId); }}>
                      <Ico name="mic" /> Record voice message
                      </button>
                    </section>
                    <section className="hc-composer-group"><h3>Planning</h3>
                      {planModalMode && (
                      <button type="button" role="menuitem" className="hc-plus-item"
                              onClick={() => { setPlusOpen(false); setPlanOpen(true); }}>
                        <Ico name="calendar" /> {planMenuLabel}
                      </button>
                      )}
                      <button type="button" role="menuitem" className="hc-plus-item"
                            onClick={() => { setPlusOpen(false); setPollOpen(true); }}>
                      📊 Poll
                      </button>
                      {findTimeOn && (
                      <button type="button" role="menuitem" className="hc-plus-item"
                              onClick={() => { setPlusOpen(false); setFindTimeOpen(true); }}>
                        🕐 Find a time
                      </button>
                      )}
                    </section>
                    <section className="hc-composer-group"><h3>Collaboration</h3>
                      {toolShortcuts.map(tool => (
                      <Link key={tool.key} role="menuitem" className="hc-plus-item"
                        to={`/hive/${hiveId}/tools/${tool.key}`} onClick={() => setPlusOpen(false)}>
                        <Ico name="note" /> {CHAT_TOOL_NAMES[tool.key]}
                      </Link>
                      ))}
                    </section>
                    <section className="hc-composer-group"><h3>Community activities</h3>
                      <button type="button" role="menuitem" className="hc-plus-item"
                      onClick={() => { setPlusOpen(false); setIcebreakerOpen(true); }}><Ico name="thread" /> Icebreaker</button>
                    </section>
                  </div>
                </>
              )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hc-file-input"
                onChange={handleFileSelect}
                aria-hidden="true"
                tabIndex={-1}
              />
              <input
                ref={imageInputRef}
                type="file"
                multiple
                accept={privateAttachments ? "image/png,image/jpeg,image/webp" : "image/*,video/*"}
                className="hc-file-input"
                onChange={handleFileSelect}
                aria-hidden="true"
                tabIndex={-1}
              />

              <textarea
                ref={composerRef}
                className="hc-textarea"
                placeholder={isPairActive ? `Message ${pairHeaderName}…` : activeChannel ? `Message ${roomDisplayName(activeChannel)}…` : 'Select a room…'}
                value={draftText}
                onChange={handleDraftChange}
                onKeyDown={handleComposerKey}
                rows={1}
                maxLength={2050}
                aria-label="Message input"
                aria-autocomplete="list"
                aria-controls={mentionTriggerState && mentionMatches.length ? 'hc-composer-menu' : undefined}
                aria-activedescendant={mentionTriggerState && mentionMatches.length ? `hc-composer-menu-${mentionIdx}` : undefined}
                disabled={!activeChannel && !activeChat}
              />

              <div className="hc-composer-tools">
                <EmojiPicker disabled={plusOpen} onSelect={insertEmoji} stickers={!activeChannel?.attachments_disabled} onSticker={insertEmoji}
                  manageUrl={canManageChannels ? `/hive/${hiveId}/appearance#chat-assets` : undefined} />
                <button type="button" className="hc-tool-btn" aria-label="Voice recorder" title="Record voice message"
                  disabled={activeChannel?.attachments_disabled || stagedFiles.length > 0}
                  aria-expanded={voiceRoom === activeChannelId}
                  onClick={() => setVoiceRoom(voiceRoom === activeChannelId ? null : activeChannelId)}>
                  <Ico name="mic" />
                </button>
                <button
                  type="button"
                  className="hc-tool-btn"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={activeChannel?.attachments_disabled || stagedFiles.length >= MAX_ATTACHMENTS}
                  aria-label="Add a photo or video"
                  title="Photo or video"
                >
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                       strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="16" rx="2" />
                    <circle cx="8.5" cy="9.5" r="1.8" /><path d="m21 16-5-5L5 20" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="hc-tool-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={activeChannel?.attachments_disabled || stagedFiles.length >= MAX_ATTACHMENTS}
                  aria-label="Attach a file"
                  title={privateAttachments ? "Attach a private image (up to 2 MB)" : "Attach file (max 6, 25 MB each)"}
                >
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                       strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21.4 11.1 12.3 20a5.5 5.5 0 0 1-7.8-7.8l9.2-9.1a3.7 3.7 0 1 1 5.2 5.2l-9.2 9.1a1.8 1.8 0 1 1-2.6-2.6l8.5-8.4" />
                  </svg>
                </button>
              </div>

              <button
                className="hc-send-btn"
                onClick={handleSend}
                disabled={!canSend}
                aria-label="Send message"
                title="Send"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M3.2 20.3 21 12 3.2 3.7 3.2 10l12 2-12 2z" />
                </svg>
              </button>
            </div>
            <div className="hc-composer-meta">
              <span className="hc-composer-hint">
                Enter to send · Shift+Enter for new line
                {uploading && ' · Uploading…'}
              </span>
              <button type="button" className="hc-format-shortcut" aria-expanded={formatRoom === activeChannelId}
                onClick={() => setFormatRoom(formatRoom === activeChannelId ? null : activeChannelId)}>Formatting</button>
              {draftText.length > 0 && (
                <button type="button" className="hc-discard-draft" onClick={discardDraft}>Discard draft</button>
              )}
              <span className={`hc-char-count${draftText.length > 2000 ? ' hc-char-count--over' : ''}`}>
                {draftText.length} / 2000
              </span>
            </div>
          </div>
        )}
        </>}
      </div>

      {/* Context rail. On phones it's a bottom sheet over a non-sticky header
          (the whole page scrolls there, including the Hive identity rail
          above it), so the "N members" toggle that opened it can end up
          covered by the sheet itself. The scrim is how it closes regardless —
          same pattern as the rooms drawer. */}
      <dialog className="hc-appearance-dialog" ref={appearanceDialog} aria-labelledby="hc-appearance-title">
        <header><h2 id="hc-appearance-title">Chat appearance</h2>
          <button type="button" onClick={() => appearanceDialog.current?.close()} aria-label="Close appearance">Close</button>
        </header>
        <p>Personal preferences apply to your view in all Hives. Shared settings are managed separately for the Hive and each room.</p>
        <label className="hc-personal-background">
          <input type="checkbox" checked={hideBackground} onChange={event => toggleBackground(event.target.checked)} />
          Use the classic background
        </label>
        <fieldset className="hc-reading-settings">
          <legend>Reading preferences</legend>
          <label>Message text <select value={reading.size} onChange={event => changeReading('size', event.target.value)}>
            <option value="standard">Standard</option><option value="large">Large</option>
          </select></label>
          <label>Message spacing <select value={reading.spacing} onChange={event => changeReading('spacing', event.target.value)}>
            <option value="standard">Standard</option><option value="roomy">Roomy</option>
          </select></label>
          <label><input type="checkbox" checked={reading.motion === 'reduce'}
            onChange={event => changeReading('motion', event.target.checked ? 'reduce' : 'system')} /> Reduce chat motion</label>
          <label><input type="checkbox" checked={reading.hideWallpaper}
            onChange={event => changeReading('hideWallpaper', event.target.checked)} /> Hide uploaded wallpapers</label>
          <label>Personal accent <input type="color" value={reading.accent ?? '#c9a24a'}
            onChange={event => changeReading('accent', event.target.value)} /></label>
          {reading.accent && <button type="button" onClick={() => changeReading('accent', null)}>Use shared accent</button>}
        </fieldset>
        <div className="hc-reading-preview hc-bubble">Message preview</div>
        {canManageChannels && <nav aria-label="Shared chat appearance">
          <Link to={`/hive/${hiveId}/appearance`}>Hive appearance</Link>
          <Link to={`/hive/${hiveId}/rooms`}>Room appearance</Link>
        </nav>}
      </dialog>
      {showContext && !isPairActive && !dedicatedRoom && <div className="hc-context-scrim" onClick={() => setShowContext(false)} />}
      {showContext && !isPairActive && !dedicatedRoom && (
        <ContextRail
          members={members}
          presenceData={presenceData}
          myStatus={myStatus}
          onStatusChange={handleStatusChange}
          hiveId={hiveId}
          hive={hive}
          nextPlan={rail.nextPlan}
          recentMedia={rail.recentMedia}
          pin={rail.pin}
          pinnedDocs={rail.pinnedDocs}
          itinerary={rail.itinerary}
          onOpenPins={() => setPinsOpen(true)}
          onJumpToMessage={jumpToMessage}
          onClose={() => setShowContext(false)}
          nextPlanLabel={catConfig?.labels?.nextPlan ?? 'Upcoming Plan'}
        />
      )}
    </div>
    </ChatRoomsContext.Provider>
    </ChatAssetContext.Provider>
  );
}
