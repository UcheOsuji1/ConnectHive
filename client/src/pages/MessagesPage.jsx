import VoiceRecorder, { pauseOtherRecordings } from '../components/chat/VoiceRecorder.jsx';
import MessageActionsDialog from '../components/chat/MessageActionsDialog.jsx';
import MessageLinkPreview, { compactResourceText } from '../components/chat/MessageLinkPreview.jsx';
import { FormattedMessage, MessageFormatTools } from '../components/chat/MessageFormatting.jsx';
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Avatar from '../components/Avatar.jsx';
import BlockModal from '../components/BlockModal.jsx';
import ReportModal from '../components/ReportModal.jsx';
import { api, apiUrl } from '../lib/api.js';
import { socket } from '../lib/socket.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useDirectCalls } from '../components/chat/DirectCallsProvider.jsx';
import { dmDraftKey, loadDraft, saveDraft, clearDraft, scanDmDrafts } from '../lib/draftStorage.js';
import '../styles/messages.css';
import '../styles/safety.css';

// Direct Messages (Prompt 86), built to Messages_Page.design.html.
// The URL drives everything: /messages (list), /messages/:conversationId
// (open conversation), /messages?to={userId} (open-or-start with someone).
// On ≤768px the list and the conversation are separate views for the same
// reason. Uses the one shared socket; joins no Hive rooms.

const EDIT_WINDOW_MS = 15 * 60 * 1000;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024; // same cap as chat
const TYPING_SHOW_MS = 3500;
const TYPING_EMIT_MS = 2000;

const first = (name) => String(name ?? '').trim().split(/\s+/)[0] || 'them';

function shortTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const mins = Math.floor((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'short' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function dayLabel(iso) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

function useIsMobile() {
  const query = '(max-width: 768px)';
  const [mobile, setMobile] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const h = () => setMobile(m.matches);
    m.addEventListener('change', h);
    return () => m.removeEventListener('change', h);
  }, []);
  return mobile;
}

function PlusIcon() {
  return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
}
function ImageIcon() {
  return <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="M21 16l-5-5-9 8" /></svg>;
}
function BackIcon() {
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>;
}

// ── New message modal ────────────────────────────────────────────────────────
function NewMessageModal({ onClose, onPick }) {
  const [q, setQ] = useState('');
  const [people, setPeople] = useState(null);
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      api.get(`/api/dm/recipients?q=${encodeURIComponent(q.trim())}`)
        .then(d => { if (!cancelled) setPeople(d.recipients ?? []); })
        .catch(() => { if (!cancelled) setPeople([]); });
    }, 200);
    return () => { cancelled = true; clearTimeout(t); };
  }, [q]);
  return (
    <div className="dm-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dm-modal" role="dialog" aria-modal="true" aria-labelledby="dm-new-title"
           onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
        <div className="dm-modal-head">
          <h2 id="dm-new-title">New message</h2>
          <button type="button" className="dm-icon-btn" onClick={onClose} aria-label="Close">×</button>
        </div>
        <input className="dm-search" autoFocus placeholder="Search people from your Hives"
               value={q} onChange={e => setQ(e.target.value)} aria-label="Search people" />
        <div className="dm-modal-list">
          {people === null ? <p className="dm-muted">Loading…</p>
            : people.length === 0 ? <p className="dm-muted">No one found. You can message your connections and people in your Hives.</p>
            : people.map(p => (
              <button key={p.user_id} type="button" className="dm-modal-row" onClick={() => onPick(p.user_id)}>
                <Avatar name={p.full_name} src={p.profile_photo_url} size={34} />
                <span><strong>{p.full_name}</strong>{p.headline && <small>{p.headline}</small>}</span>
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}

// ── One message bubble ───────────────────────────────────────────────────────
function Bubble({ m, mine, onEdit, onDelete, onReport, onRemind, onReply, onMark, me, seen, convId }) {
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.body ?? '');
  const [linkCopied, setLinkCopied] = useState(false);
  const actionRef = useRef(null);
  const triggerRef = useRef(null);
  const canEdit = mine && !m.deleted && Date.now() - new Date(m.created_at).getTime() < EDIT_WINDOW_MS;

  // Same deep-link route the search panel already navigates to
  // (?message=<id> on /messages/:conversationId) — sharing it never grants
  // access beyond what the recipient's own membership already allows.
  async function copyLink() {
    const url = `${window.location.origin}/messages/${convId}?message=${m.message_id}`;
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
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 1500);
    } catch { /* clipboard unavailable — menu simply stays open */ }
  }

  useEffect(() => {
    if (!menu) return;
    function dismiss(event) {
      if (!actionRef.current?.contains(event.target)) setMenu(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [menu]);

  async function save() {
    const ok = await onEdit(m, draft);
    if (ok) setEditing(false);
  }

  return (
    <div id={'dm-message-' + m.message_id} className={`dm-msg${mine ? ' dm-msg--mine' : ''}`}>
      <div className="dm-msg-row">
        {editing ? (
          <div className="dm-edit">
            <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={2} autoFocus
                      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); } if (e.key === 'Escape') setEditing(false); }} />
            <div className="dm-edit-actions">
              <button type="button" onClick={() => setEditing(false)}>Cancel</button>
              <button type="button" className="dm-edit-save" onClick={save}>Save</button>
            </div>
          </div>
        ) : (
          <div className={`dm-bubble${m.deleted ? ' dm-bubble--deleted' : ''}${m.image_url && !m.body ? ' dm-bubble--image' : ''}`}>
            {m.deleted ? 'Message deleted' : (
              <>
                {m.reply_to_id && <blockquote className="dm-reply">{m.reply_excerpt ?? 'Original message unavailable'}</blockquote>}
                {m.recording_id && <audio controls preload="metadata" onPlay={pauseOtherRecordings}
                  className="hc-att-audio" aria-label="Voice message"
                  src={apiUrl('/api/dm/conversations/' + m.conversation_id + '/recordings/' + m.recording_id)} />}
                {m.image_url && <a href={m.image_url} target="_blank" rel="noreferrer"><img src={m.image_url} alt="Photo" className="dm-img" /></a>}
                {m.body && (m.message_format === 'markdown' ? <FormattedMessage text={m.body} compactResources /> : <span className="dm-text">{compactResourceText(m.body)}</span>)}
                {m.body && <MessageLinkPreview key={m.body} message={{ ...m, message_text: m.body }} />}
                {m.edited_at && <span className="dm-edited"> (edited)</span>}
              </>
            )}
          </div>
        )}
      </div>
      {!m.deleted && !editing && (
        <div className="dm-msg-controls" ref={actionRef} onKeyDown={event => {
          if (event.key !== 'Escape' || !menu) return;
          event.stopPropagation();
          setMenu(false);
          triggerRef.current?.focus();
        }}>
          <button ref={triggerRef} className="dm-action-trigger" type="button" aria-label="Message actions"
            aria-expanded={menu} onClick={() => setMenu(open => !open)}>...</button>
          {menu && <div className="dm-msg-actions" role="group" aria-label="Message actions">
            {convId && <button type="button" onClick={copyLink}>{linkCopied ? 'Copied!' : 'Copy message link'}</button>}
            {canEdit && m.body !== null && <button type="button" onClick={() => { setMenu(false); setDraft(m.body ?? ''); setEditing(true); }}>Edit</button>}
            {mine && <button type="button" onClick={() => { setMenu(false); onDelete(m); }}>Delete</button>}
            {onReply && <>
              <button type="button" onClick={() => { setMenu(false); onReply(m); }}>Reply</button>
              <button type="button" onClick={() => onMark(m, 'saved', true)}>Bookmark</button>
              {['👍','❤️','😂','🎉','🔥','🙌'].map(emoji => {
                const selected = m.reactions?.some(reaction => reaction.emoji === emoji && reaction.user_id === me);
                return <button key={emoji} type="button" aria-pressed={Boolean(selected)}
                  onClick={() => onMark(m, 'reaction', !selected, emoji)}>{emoji}</button>;
              })}
            </>}
            {onRemind && !m.deleted && <button type="button" onClick={() => { setMenu(false); onRemind(); }}>Remind me</button>}
            {!mine && <button type="button" onClick={() => { setMenu(false); onReport(m); }}>Report</button>}
          </div>}
        </div>
      )}
      {!m.deleted && m.reactions?.length > 0 && <div aria-label="Message reactions">
        {m.reactions.map(reaction => <span key={reaction.user_id + reaction.emoji}>{reaction.emoji} </span>)}
      </div>}
      {seen && <div className="dm-seen">Seen</div>}
    </div>
  );
}

// ── Conversation pane ────────────────────────────────────────────────────────
function Conversation({ me, view, setView, onBack, onChanged, onGone }) {
  const calling = useDirectCalls();
  const navigate = useNavigate();
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [formatting, setFormatting] = useState(false);
  const [markdown, setMarkdown] = useState(false);
  const formatField = useRef(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [typing, setTyping] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showBlock, setShowBlock] = useState(false);
  const [report, setReport] = useState(null); // { targetType, targetId }
  const [recordingOpen, setRecordingOpen] = useState(false);
  const [recording, setRecording] = useState(null);
  const [reply, setReply] = useState(null);
  const [lookup, setLookup] = useState(null);
  const [lookupText, setLookupText] = useState('');
  const [results, setResults] = useState(null);
  const [actions, setActions] = useState(null);
  const [uploading, setUploading] = useState(false);
  const scrollRef = useRef(null);
  const fileRef = useRef(null);
  const typingTimer = useRef(null);
  const lastTypingEmit = useRef(0);
  const textRef = useRef('');
  const meRef = useRef(me);
  useEffect(() => { meRef.current = me; }, [me]);
  // Tracks which convId's stored draft has already been loaded into `text`,
  // so the hydration effect below (which must re-run once `me` resolves
  // after mount) never clobbers text the member already typed in the
  // meantime by reloading from storage a second time for the same room.
  const hydratedDraftConvRef = useRef(null);
  const convId = view.conversation_id;
  const [searchParams] = useSearchParams();
  const messageTarget = searchParams.get('message');
  const lastCall = calling?.callHistory(convId)[0];
  const otherId = view.other.user_id;
  const otherFirst = first(view.other.full_name);

  const markRead = useCallback(() => {
    if (!convId || document.visibilityState !== 'visible') return;
    api.post(`/api/dm/conversations/${convId}/read`, {}).catch(() => {});
  }, [convId]);

  // Load messages for this conversation.
  useEffect(() => {
    let cancelled = false;
    setMessages([]); setHasMore(false); setError(null); setMarkdown(false); setFormatting(false); setTyping(false);
    textRef.current = '';
    setText('');
    hydratedDraftConvRef.current = null;
    if (!convId) { setLoading(false); return undefined; }
    setLoading(true);
    api.get(`/api/dm/conversations/${convId}/messages`)
      .then(d => { if (!cancelled) { setMessages(d.messages ?? []); setHasMore(!!d.has_more); } })
      .catch(() => { if (!cancelled) onGone(); })
      .finally(() => { if (!cancelled) setLoading(false); });
    markRead();
    return () => {
      cancelled = true;
      if (meRef.current) saveDraft(dmDraftKey(meRef.current, convId), textRef.current);
    };
  }, [convId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hydrate the stored draft once both the conversation and `me` are known.
  // `me` can still be undefined on a fresh page load (AuthContext hasn't
  // resolved yet), so this must be its own effect, re-running once `me`
  // arrives — but only loads once per convId (via the ref above), so it
  // never overwrites text the member already typed in that window.
  useEffect(() => {
    if (!convId || !me || hydratedDraftConvRef.current === convId) return;
    hydratedDraftConvRef.current = convId;
    if (textRef.current) return; // already typed something before `me` resolved — don't clobber it
    const loaded = loadDraft(dmDraftKey(me, convId));
    if (!loaded) return;
    textRef.current = loaded;
    setText(loaded);
  }, [convId, me]);

  // Debounced write-through to storage so a draft survives a reload even
  // without switching conversations. `textRef` is kept current by every
  // writer of `text` directly (onInput, send-success, hydration above) —
  // this effect must not also assign it from its own `text` closure, since
  // on mount it runs in the same flush as the hydration effect above with a
  // stale pre-hydration closure, and would stomp the just-hydrated ref
  // before that value ever reaches a render.
  useEffect(() => {
    if (!convId || !meRef.current || hydratedDraftConvRef.current !== convId) return undefined;
    const timer = setTimeout(() => saveDraft(dmDraftKey(meRef.current, convId), text), 400);
    return () => clearTimeout(timer);
  }, [text, convId]);

  // Stick to the bottom as messages arrive.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target = messageTarget && document.getElementById('dm-message-' + messageTarget);
    if (target) target.scrollIntoView({ block: 'nearest' });
    else el.scrollTop = el.scrollHeight;
  }, [messages.length, typing, messageTarget]);

  // Live events for this conversation.
  useEffect(() => {
    function onMessage(p) {
      if (!convId || p.conversation_id !== convId) return;
      setMessages(prev => prev.some(x => x.message_id === p.message.message_id) ? prev : [...prev, p.message]);
      setView(v => ({ ...v, status: p.status }));
      if (p.message.sender_id !== me) { setTyping(false); markRead(); }
    }
    function onUpdated(p) {
      if (p.conversation_id !== convId) return;
      setMessages(prev => prev.map(x => x.message_id === p.message.message_id ? p.message : x));
    }
    function onRead(p) {
      if (p.conversation_id === convId && p.user_id === otherId) setView(v => ({ ...v, other_last_read_at: p.last_read_at }));
    }
    function onTyping(p) {
      if (p.conversation_id !== convId || p.user_id !== otherId) return;
      setTyping(true);
      clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTyping(false), TYPING_SHOW_MS);
    }
    function onVisible() { if (document.visibilityState === 'visible') markRead(); }
    function onRevoked(payload) { if (payload.user_id === otherId) onGone(); }
    socket.on('dm_access_revoked', onRevoked);
    function onReactions(event) {
      if (event.conversation_id === convId) setMessages(items => items.map(item =>
        item.message_id === event.message_id ? { ...item, reactions: event.reactions } : item));
    }
    socket.on('dm_reactions_updated', onReactions);
    socket.on('dm_message', onMessage);
    socket.on('dm_message_updated', onUpdated);
    socket.on('dm_read', onRead);
    socket.on('dm_typing', onTyping);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      socket.off('dm_access_revoked', onRevoked);
      socket.off('dm_reactions_updated', onReactions);
      socket.off('dm_message', onMessage);
      socket.off('dm_message_updated', onUpdated);
      socket.off('dm_read', onRead);
      socket.off('dm_typing', onTyping);
      document.removeEventListener('visibilitychange', onVisible);
      clearTimeout(typingTimer.current);
    };
  }, [convId, otherId, me, markRead, setView]);

  async function loadEarlier() {
    if (!messages.length) return;
    const d = await api.get(`/api/dm/conversations/${convId}/messages?before=${encodeURIComponent(messages[0].created_at)}`).catch(() => null);
    if (d) { setMessages(prev => [...(d.messages ?? []), ...prev]); setHasMore(!!d.has_more); }
  }

  async function send({ body, image_url }) {
    if (sending) return false;
    setSending(true); setError(null);
    try {
      const message_format = markdown ? 'markdown' : 'plain';
      const out = convId
        ? await api.post(`/api/dm/conversations/${convId}/messages`, { body, image_url, message_format, reply_to_id: reply?.message_id })
        : await api.post('/api/dm/messages', { toUserId: otherId, body, image_url, message_format });
      setMessages(prev => prev.some(x => x.message_id === out.message.message_id) ? prev : [...prev, out.message]);
      if (!convId) {
        navigate(`/messages/${out.conversation_id}`, { replace: true });
      } else {
        // Re-read can_send (a request allows one message until a reply).
        api.get(`/api/dm/conversations/${convId}`).then(d => setView(d.conversation)).catch(() => {});
      }
      onChanged();
      setReply(null);
      return true;
    } catch (e) {
      setError(e?.data?.error ?? 'Message not sent. Try again.');
      return false;
    } finally {
      setSending(false);
    }
  }

  async function findMessages(mode = lookup) {
    try {
      const params = new URLSearchParams(mode === 'saved' ? { saved: '1' } : { q: lookupText.trim() });
      setResults(await api.get('/api/dm/conversations/' + convId + '/message-results?' + params));
    } catch (failure) { setError(failure.message); }
  }

  async function markMessage(message, mark, add, emoji) {
    try {
      const path = '/api/dm/conversations/' + convId + '/messages/' + message.message_id + '/marks/' + mark;
      const result = await (add ? api.put(path, { emoji }) : api.delete(path, { emoji }));
      if (mark === 'saved') {
        if (lookup === 'saved') await findMessages();
        else setError(null);
      } else setMessages(items => items.map(item =>
        item.message_id === message.message_id ? { ...item, reactions: result.reactions } : item));
    } catch (failure) { setError(failure.message); }
  }

  async function sendRecording() {
    if (!recording || !convId || uploading) return;
    setUploading(true);
    setError(null);
    try {
      const result = await api.post('/api/dm/conversations/' + convId + '/recordings', recording);
      setMessages(items => items.some(item => item.message_id === result.message.message_id)
        ? items : [...items, result.message]);
      setRecording(null);
      onChanged();
    } catch (error) {
      setError(error.message);
      if (error.status === 403 || error.status === 404) setRecording(null);
    } finally { setUploading(false); }
  }

  async function submit() {
    const body = text.trim();
    if (!body) return;
    if (await send({ body })) { textRef.current = ''; setText(''); setMarkdown(false); if (convId) clearDraft(dmDraftKey(me, convId)); }
  }

  function onInput(e) {
    textRef.current = e.target.value;
    setText(e.target.value);
    const now = Date.now();
    if (convId && now - lastTypingEmit.current > TYPING_EMIT_MS) {
      lastTypingEmit.current = now;
      socket.emit('dm_typing', { conversationId: convId });
    }
  }

  async function onPickImage(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Only photos can be sent here.'); return; }
    if (file.size > MAX_IMAGE_BYTES) { setError('Photos must be 25 MB or less.'); return; }
    setUploading(true); setError(null);
    try {
      const sig = await api.get('/api/dm/upload-signature');
      const form = new FormData();
      form.append('file', file);
      form.append('api_key', sig.api_key);
      form.append('timestamp', String(sig.timestamp));
      form.append('signature', sig.signature);
      form.append('folder', sig.folder);
      form.append('allowed_formats', sig.allowed_formats);
      const res = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloud_name}/image/upload`, { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message ?? 'Upload failed.');
      await send({ body: text.trim() || null, image_url: data.secure_url });
      textRef.current = '';
      setText('');
    } catch (err) {
      setError(err?.data?.error ?? err?.message ?? 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function editMessage(m, body) {
    try {
      const d = await api.patch(`/api/dm/messages/${m.message_id}`, { body });
      setMessages(prev => prev.map(x => x.message_id === m.message_id ? d.message : x));
      return true;
    } catch (e) {
      setError(e?.data?.error ?? 'Could not edit that message.');
      return false;
    }
  }
  async function deleteMessage(m) {
    if (!window.confirm('Delete this message? It will show as "Message deleted" for both of you.')) return;
    try {
      const d = await api.delete(`/api/dm/messages/${m.message_id}`);
      setMessages(prev => prev.map(x => x.message_id === m.message_id ? d.message : x));
      onChanged();
    } catch (e) { setError(e?.data?.error ?? 'Could not delete that message.'); }
  }

  async function toggleMute() {
    setMenuOpen(false);
    const d = await api.post(`/api/dm/conversations/${convId}/mute`, { muted: !view.muted }).catch(() => null);
    if (d) setView(v => ({ ...v, muted: d.muted }));
  }
  async function hide() {
    setMenuOpen(false);
    if (!window.confirm(`Delete this conversation? It's removed from your messages only; ${otherFirst} keeps their copy.`)) return;
    await api.post(`/api/dm/conversations/${convId}/hide`, {}).catch(() => {});
    onChanged();
    navigate('/messages');
  }
  async function ignore() {
    await api.post(`/api/dm/conversations/${convId}/ignore`, {}).catch(() => {});
    onChanged();
    navigate('/messages');
  }

  // "Seen" sits under your last message once the other person has read past it.
  const lastMine = useMemo(() => [...messages].reverse().find(m => m.sender_id === me && !m.deleted), [messages, me]);
  const seenId = lastMine && view.other_last_read_at && new Date(view.other_last_read_at) >= new Date(lastMine.created_at)
    ? lastMine.message_id : null;

  let lastDay = null;
  const composerDisabled = !view.can_send || sending || uploading;

  return (
    <section className="dm-conv" aria-label={`Conversation with ${view.other.full_name}`}>
      <header className="dm-conv-head">
        <button type="button" className="dm-back" onClick={onBack} aria-label="Back to messages"><BackIcon /></button>
        <Avatar name={view.other.full_name} src={view.other.profile_photo_url} size={34} />
        <div className="dm-conv-who">
          <div className="dm-conv-name">{view.other.full_name}</div>
          <div className="dm-conv-ctx">{view.context}</div>
          {lastCall && <div className="dm-conv-ctx">{lastCall.text}</div>}
        </div>
        <Link to={`/profile/${otherId}`} className="dm-pill-btn">View profile</Link>
        {convId && view.status === 'active' && view.mode !== 'blocked' && calling?.canStart && <>
          <button type="button" className="dm-pill-btn" onClick={() => calling.start(convId, 'voice')}>☎ Voice call</button>
          <button type="button" className="dm-pill-btn" onClick={() => calling.start(convId, 'video')}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="2" y="6" width="13" height="12" rx="2" /><path d="m15 10 7-4v12l-7-4" />
            </svg> Video call
          </button>
        </>}
        {convId && (
          <div className="dm-menu-wrap">
            <button type="button" className="dm-icon-btn" aria-label="Conversation actions" aria-expanded={menuOpen} onClick={() => setMenuOpen(o => !o)}>⋯</button>
            {menuOpen && (
              <div className="dm-menu" role="menu" onMouseLeave={() => setMenuOpen(false)}>
                <button type="button" role="menuitem" onClick={toggleMute}>{view.muted ? 'Unmute' : 'Mute'}</button>
                <button type="button" role="menuitem" onClick={hide}>Delete conversation</button>
                <div className="sf-menu-divider" />
                <button type="button" role="menuitem" className="dm-danger" onClick={() => { setMenuOpen(false); setShowBlock(true); }}>Block {otherFirst}</button>
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setReport({ targetType: 'user', targetId: otherId }); }}>Report {otherFirst}</button>
              </div>
            )}
          </div>
        )}
      </header>

      {convId && <div className="hc-format-controls">
        <button type="button" onClick={() => { setLookup('search'); setResults(null); }}>Search conversation</button>
        <button type="button" onClick={() => { setLookup('saved'); setResults(null); void findMessages('saved'); }}>Bookmarked messages</button>
      </div>}
      {lookup && <section className="hc-lookup" aria-label={lookup === 'saved' ? 'Bookmarked messages' : 'Search conversation'}>
        <button type="button" onClick={() => setLookup(null)}>Close</button>
        {lookup === 'search' && <form onSubmit={event => { event.preventDefault(); void findMessages(); }}>
          <label>Search messages <input type="search" required minLength={2} maxLength={120} value={lookupText}
            onChange={event => setLookupText(event.target.value)} /></label>
          <button type="submit">Search</button>
        </form>}
        {results && <ul className="hc-lookup-results">
          {results.results.map(item => <li key={item.message_id}>
            <span>{item.excerpt || 'Attachment'}</span>
            {lookup === 'saved' && <button type="button" onClick={() => markMessage(item, 'saved', false)}>Remove bookmark</button>}
          </li>)}
        </ul>}
        {results?.results.length === 0 && <p>No messages found.</p>}
        {results?.truncated && <p>Showing the 50 most recent matches.</p>}
      </section>}
      <div className="dm-thread" ref={scrollRef}>
        {hasMore && <button type="button" className="dm-earlier" onClick={loadEarlier}>Load earlier messages</button>}
        {loading ? <p className="dm-muted dm-center">Loading…</p> : null}
        {!loading && !convId && (
          <p className="dm-muted dm-center">
            {view.mode === 'request'
              ? `You and ${otherFirst} don't share a Hive yet, so this will be sent as a message request. You can send one message until ${otherFirst} replies.`
              : `Say hi to ${otherFirst}.`}
          </p>
        )}
        {messages.map(m => {
          const day = new Date(m.created_at).toDateString();
          const divider = day !== lastDay ? <div className="dm-day" key={`d-${m.message_id}`}>{dayLabel(m.created_at)}</div> : null;
          lastDay = day;
          return [
            divider,
            <Bubble key={m.message_id} m={m} mine={m.sender_id === me}
                    seen={m.message_id === seenId} convId={convId}
                    me={me} onMark={markMessage} onReply={view.status === 'active' ? setReply : null}
                    onRemind={view.status === 'active' ? () => setActions({ kind: 'reminder', sourceId: m.message_id }) : null} onEdit={editMessage} onDelete={deleteMessage}
                    onReport={(msg) => setReport({ targetType: 'dm_message', targetId: msg.message_id })} />,
          ];
        })}
        {typing && <div className="dm-typing"><span className="dm-dots"><i /><i /><i /></span>{otherFirst} is typing</div>}
      </div>

      {view.incoming_request && (
        <div className="dm-banner">
          <span><strong>{otherFirst}</strong> wants to message you. Reply to accept.</span>
          <span className="dm-banner-actions">
            <button type="button" onClick={ignore}>Ignore</button>
            <button type="button" className="dm-danger" onClick={() => setShowBlock(true)}>Block</button>
          </span>
        </div>
      )}
      {view.awaiting_reply && !view.can_send && (
        <div className="dm-banner dm-banner--quiet">Request sent. You can send more once {otherFirst} replies.</div>
      )}
      {error && <div className="dm-error" role="alert">{error}</div>}

      {convId && view.can_send && view.status === 'active' && <div className="hc-format-controls">
        <button type="button" disabled={composerDisabled || !!recording} aria-expanded={recordingOpen}
          onClick={() => setRecordingOpen(value => !value)}>Record voice message</button>
        <button type="button" disabled={composerDisabled}
          onClick={() => setActions({ kind: 'schedule' })}>Schedule message</button>
        <button type="button" onClick={() => setActions({})}>Scheduled messages and reminders</button>
      </div>}
      {view.can_send && recordingOpen && <VoiceRecorder
        onClose={() => setRecordingOpen(false)}
        onAttach={file => { setRecording(file); setRecordingOpen(false); }} />}
      {recording && view.can_send && <div className="hc-format-controls">
        <button type="button" disabled={uploading} onClick={sendRecording}>Send voice message</button>
        <button type="button" disabled={uploading} onClick={() => setRecording(null)}>Discard recording</button>
        {uploading && <span role="status">Uploading voice message?</span>}
      </div>}
      {reply && <div className="hc-format-controls"><span>Replying to a message</span>
        <button type="button" onClick={() => setReply(null)}>Cancel reply</button></div>}
      {actions && <MessageActionsDialog conversationId={convId} kind={actions.kind} sourceId={actions.sourceId}
        draft={text} markdown={markdown} prepareAttachment={recording && actions.kind === 'schedule' ? async () => {
          const file = await api.post('/api/dm/conversations/' + convId + '/recordings?pending=1', recording);
          return file.private_image_id;
        } : null} onScheduled={() => { textRef.current = ''; setText(''); setMarkdown(false); setRecording(null); if (convId) clearDraft(dmDraftKey(me, convId)); }}
        onClose={() => setActions(null)} />}
      {formatting && <MessageFormatTools field={formatField} value={text} onChange={v => { textRef.current = v; setText(v); }} onFormat={() => setMarkdown(true)} />}
      <form className="dm-composer" onSubmit={e => { e.preventDefault(); submit(); }}>
        <button type="button" className="dm-icon-btn dm-img-btn" aria-label="Send a photo"
                disabled={composerDisabled} onClick={() => fileRef.current?.click()}><ImageIcon /></button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPickImage} />
        <textarea
          ref={formatField}
          className="dm-input"
          rows={1}
          placeholder={uploading ? 'Uploading photo…' : `Message ${otherFirst}…`}
          value={text}
          disabled={composerDisabled}
          onChange={onInput}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}
          aria-label={`Message ${otherFirst}`}
          maxLength={4000}
        />
        <button type="button" className="dm-icon-btn" aria-label="Formatting tools" aria-expanded={formatting}
          disabled={composerDisabled} onClick={() => setFormatting(open => !open)}>Aa</button>
        <button type="submit" className="dm-send" disabled={composerDisabled || !text.trim()}>Send</button>
      </form>

      {showBlock && (
        <BlockModal userId={otherId} name={otherFirst} onClose={() => setShowBlock(false)}
                    onBlocked={() => { setShowBlock(false); onChanged(); navigate('/messages'); }} />
      )}
      {report && (
        <ReportModal targetType={report.targetType} targetId={report.targetId}
                     title={report.targetType === 'dm_message' ? 'Report message' : `Report ${otherFirst}`}
                     personName={otherFirst} onClose={() => setReport(null)}
                     onReported={() => onChanged()} />
      )}
    </section>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function MessagesPage() {
  const { user } = useAuth();
  const me = user?.userId;
  const navigate = useNavigate();
  const { conversationId } = useParams();
  const [params] = useSearchParams();
  const toUserId = params.get('to');
  const isMobile = useIsMobile();

  const [tab, setTab] = useState('inbox');
  const [lists, setLists] = useState({ inbox: null, requests: null });
  const [filter, setFilter] = useState('');
  const [view, setView] = useState(null);
  const [viewError, setViewError] = useState(null);
  const [showNew, setShowNew] = useState(false);
  const [hasHives, setHasHives] = useState(true);
  const [draftConvIds, setDraftConvIds] = useState(() => new Set(Object.keys(scanDmDrafts(me))));

  const loadLists = useCallback(() => {
    Promise.all([
      api.get('/api/dm/conversations?tab=inbox').catch(() => ({ conversations: [] })),
      api.get('/api/dm/conversations?tab=requests').catch(() => ({ conversations: [] })),
    ]).then(([a, b]) => setLists({ inbox: a.conversations ?? [], requests: b.conversations ?? [] }));
  }, []);

  useEffect(() => {
    if (!socket.connected) socket.connect();
    loadLists();
    api.get('/api/hives/mine').then(d => setHasHives((d.hives ?? []).length > 0)).catch(() => {});
    // Any DM activity (or a read in another tab) can reorder or move rows.
    let t = null;
    const soon = () => { clearTimeout(t); t = setTimeout(loadLists, 150); };
    socket.on('dm_message', soon);
    socket.on('dm_message_updated', soon);
    socket.on('dm_unread', soon);
    window.addEventListener('focus', loadLists);
    return () => {
      clearTimeout(t);
      socket.off('dm_message', soon);
      socket.off('dm_message_updated', soon);
      socket.off('dm_unread', soon);
      window.removeEventListener('focus', loadLists);
    };
  }, [loadLists]);

  // Resolve what the right pane shows from the URL.
  useEffect(() => {
    let cancelled = false;
    setViewError(null);
    if (conversationId) {
      api.get(`/api/dm/conversations/${conversationId}`)
        .then(d => { if (!cancelled) setView(d.conversation); })
        .catch(() => { if (!cancelled) { setView(null); setViewError('This conversation is no longer available.'); } });
    } else if (toUserId) {
      api.post('/api/dm/conversations', { userId: toUserId })
        .then(d => {
          if (cancelled) return;
          if (d.conversation.conversation_id) navigate(`/messages/${d.conversation.conversation_id}`, { replace: true });
          else setView(d.conversation);
        })
        .catch(e => { if (!cancelled) { setView(null); setViewError(e?.data?.error ?? "You can't message this person."); } });
    } else {
      setView(null);
    }
    return () => { cancelled = true; };
  }, [conversationId, toUserId, navigate]);

  // Opening a request you received shows it under Requests.
  useEffect(() => {
    if (view?.incoming_request) setTab('requests');
  }, [view?.conversation_id, view?.incoming_request]);

  // Re-scan drafts whenever the open conversation changes, since switching
  // away from one is what persists or clears its stored draft.
  useEffect(() => {
    setDraftConvIds(new Set(Object.keys(scanDmDrafts(me))));
  }, [me, conversationId]);

  const rows = useMemo(() => {
    const list = lists[tab] ?? [];
    const f = filter.trim().toLowerCase();
    if (!f) return list;
    return list.filter(c => c.other.full_name.toLowerCase().includes(f) || c.preview.toLowerCase().includes(f));
  }, [lists, tab, filter]);

  const loaded = lists.inbox !== null && lists.requests !== null;
  const nothingAtAll = loaded && lists.inbox.length === 0 && lists.requests.length === 0;
  const showConversation = !!(conversationId || toUserId);
  const paneClass = isMobile ? (showConversation ? 'dm-show-conv' : 'dm-show-list') : '';

  return (
    <>
      <Navbar />
      <main className={`dm-page ${paneClass}`}>
        <aside className="dm-list" aria-label="Conversations">
          <div className="dm-list-head">
            <h1>Messages</h1>
            <button type="button" className="dm-icon-btn dm-new" aria-label="New message" onClick={() => setShowNew(true)}><PlusIcon /></button>
          </div>
          <input className="dm-search" placeholder="Search people or messages" value={filter}
                 onChange={e => setFilter(e.target.value)} aria-label="Search people or messages" />
          <div className="dm-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'inbox'} className={tab === 'inbox' ? 'on' : ''} onClick={() => setTab('inbox')}>Inbox</button>
            <button type="button" role="tab" aria-selected={tab === 'requests'} className={tab === 'requests' ? 'on' : ''} onClick={() => setTab('requests')}>
              Requests{lists.requests?.length ? <span className="dm-tab-count">{lists.requests.length}</span> : null}
            </button>
          </div>
          <div className="dm-rows">
            {!loaded ? <p className="dm-muted dm-pad">Loading…</p>
              : nothingAtAll ? (
                <div className="dm-empty">
                  <p>No messages yet. Message someone from one of your Hives.</p>
                  <Link to={hasHives ? '/my-hive' : '/find-your-hive'} className="dm-pill-btn">{hasHives ? 'My Hives' : 'Find Your Hive'}</Link>
                </div>
              ) : rows.length === 0 ? (
                <p className="dm-muted dm-pad">{filter ? 'No matches.' : tab === 'requests' ? 'No message requests.' : 'Nothing here yet.'}</p>
              ) : rows.map(c => (
                <Link key={c.conversation_id} to={`/messages/${c.conversation_id}`}
                      className={`dm-row${c.conversation_id === view?.conversation_id ? ' on' : ''}${c.unread ? ' unread' : ''}`}>
                  <Avatar name={c.other.full_name} src={c.other.profile_photo_url} size={40} />
                  <span className="dm-row-body">
                    <span className="dm-row-top">
                      <span className="dm-row-name">{c.other.full_name}</span>
                      <span className="dm-row-time">{shortTime(c.last_message_at)}</span>
                    </span>
                    <span className="dm-row-ctx">{c.request_sent ? 'Request sent' : c.context}</span>
                    <span className="dm-row-preview">{c.preview}</span>
                  </span>
                  {c.unread > 0 ? (
                    <span className="dm-dot" aria-label="Unread" />
                  ) : draftConvIds.has(c.conversation_id) ? (
                    <span className="dm-row-draft" aria-label="Draft message saved" />
                  ) : null}
                </Link>
              ))}
          </div>
        </aside>

        <div className="dm-pane">
          {view ? (
            <Conversation
              key={view.conversation_id ?? `to-${view.other.user_id}`}
              me={me}
              view={view}
              setView={setView}
              onBack={() => navigate('/messages')}
              onChanged={loadLists}
              onGone={() => { setView(null); setViewError('This conversation is no longer available.'); loadLists(); }}
            />
          ) : (
            <div className="dm-placeholder">
              {viewError
                ? <><p>{viewError}</p><button type="button" className="dm-pill-btn" onClick={() => navigate('/messages')}>Back to messages</button></>
                : showConversation ? <p className="dm-muted">Loading…</p> : <p>Select a conversation</p>}
            </div>
          )}
        </div>
      </main>
      {showNew && (
        <NewMessageModal onClose={() => setShowNew(false)}
                         onPick={(id) => { setShowNew(false); navigate(`/messages?to=${id}`); }} />
      )}
    </>
  );
}
