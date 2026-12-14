import { useState, useRef, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext.jsx';
import { REACTIONS, reactionByKey } from '../lib/reactions';
import ReactionPicker from './ReactionPicker';
import EmojiPicker from './EmojiPicker';
import FollowButton from './FollowButton';
import Avatar from './Avatar.jsx';
import HomeIcon from './HomeIcon.jsx';
import PostOverflowMenu from './PostOverflowMenu.jsx';
import BlockModal from './BlockModal.jsx';
import ReportModal from './ReportModal.jsx';
import HiddenPlaceholder from './HiddenPlaceholder.jsx';
import useBlockedIds from '../hooks/useBlockedIds.js';
import { hiveDirection } from '../lib/designDirection.js';
import '../styles/post.css';
import '../styles/safety.css';

// ── Category config ───────────────────────────────────────────────────────────
const CAT_CONFIG = {
  'Social Groups':           { color: '#5dcaa5', icon: '👥' },
  'Professional Networking': { color: '#c49a28', icon: '💼' },
  'Travel Buddies':          { color: '#4db6c4', icon: '✈️' },
  'Project Collaboration':   { color: '#f08a4b', icon: '🚀' },
  'Event Buddies':           { color: '#e86a7c', icon: '🎟️' },
  'Specialized Groups':      { color: '#a59ae8', icon: '⭐' },
};

function SmallHex({ categoryName, size = 26 }) {
  const cfg = CAT_CONFIG[categoryName] ?? { color: '#8a8070', icon: '✦' };
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg viewBox="0 0 36 36" width={size} height={size} style={{ position: 'absolute', inset: 0 }}>
        <polygon points="18,2 33,10 33,26 18,34 3,26 3,10"
          fill={cfg.color} fillOpacity="0.18" stroke={cfg.color} strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: `${size * 0.4}px` }}>
        {cfg.icon}
      </div>
    </div>
  );
}

// Fallback icon for the plain (no-banner) hive row when there's no logo_url
function HiveMiniIcon({ logoUrl, categoryName }) {
  if (logoUrl) {
    return <img src={logoUrl} alt="" className="post-hive-mini-logo" />;
  }
  return <SmallHex categoryName={categoryName} />;
}

// 52px ringed logo used in the banner identity row
function HiveIdentityLogo({ logoUrl, categoryName, hiveName }) {
  return (
    <div className="post-hive-identity-logo">
      {logoUrl
        ? <img src={logoUrl} alt={hiveName} className="post-hive-identity-logo-img" />
        : <SmallHex categoryName={categoryName} size={40} />}
    </div>
  );
}

// Fixed-height banner strip — flat color fallback if the image fails to load
function BannerStrip({ url }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [url]);
  return (
    <div className="post-banner-strip">
      {url && !failed && (
        <img
          src={url}
          alt=""
          className="post-banner-img"
          loading="lazy"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

function relativeTime(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatEventDate(iso) {
  if (!iso) return null;
  return new Date(iso).toLocaleString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit',
  });
}

// Insert emoji at textarea cursor position
function insertAtCursor(inputEl, setText, emoji) {
  if (!inputEl) { setText(prev => prev + emoji); return; }
  const start = inputEl.selectionStart ?? 0;
  const end   = inputEl.selectionEnd   ?? 0;
  const val   = inputEl.value;
  const next  = val.slice(0, start) + emoji + val.slice(end);
  setText(next);
  requestAnimationFrame(() => {
    inputEl.selectionStart = inputEl.selectionEnd = start + emoji.length;
    inputEl.focus();
  });
}

// ── ReplyBox sub-component ────────────────────────────────────────────────────
function ReplyBox({ onSubmit, onCancel, submitting }) {
  const [text, setText] = useState('');
  const inputRef        = useRef(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  return (
    <div className="post-reply-box">
      <textarea
        ref={inputRef}
        className="post-comment-input post-comment-input-sm"
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder="Write a reply…"
        rows={1}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (text.trim()) onSubmit(text); }
          if (e.key === 'Escape') onCancel();
        }}
      />
      <EmojiPicker onSelect={emoji => insertAtCursor(inputRef.current, setText, emoji)} />
      <button
        type="button"
        className="post-comment-send-btn post-comment-send-btn-sm"
        disabled={submitting || !text.trim()}
        onClick={() => { if (text.trim()) onSubmit(text); }}
      >
        {submitting ? '…' : 'Post'}
      </button>
      <button type="button" className="post-reply-cancel" onClick={onCancel}>Cancel</button>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function PostCard({ post: initialPost, variant, homeLayout = false }) {
  const { user } = useAuth();
  const [post, setPost] = useState(initialPost);
  const authorHref = post.author_user_id === user?.userId ? '/profile' : `/profile/${post.author_user_id}`;
  const [deleted, setDeleted] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editHeadline, setEditHeadline] = useState(initialPost.headline || '');
  const [editBody, setEditBody] = useState(initialPost.body || '');
  const [actionError, setActionError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [shareStatus, setShareStatus] = useState('');
  async function runAction(action) {
    if (actionBusy) return;
    setActionBusy(true); setActionError('');
    try { await action(); } catch (e) { setActionError(e.data?.error || e.message || 'Please try again.'); }
    finally { setActionBusy(false); }
  }

  const savePost = () => runAction(async () => {
    const data = await api.put(`/api/posts/${post.post_id}/save`, { saved: !post.is_saved });
    setPost(p => ({ ...p, is_saved: data.saved }));
  });
  const copyLink = () => runAction(async () => {
    await navigator.clipboard.writeText(`${window.location.origin}/home?post=${post.post_id}`);
    setShareStatus('Post link copied.');
  });
  const sharePost = () => runAction(async () => {
    const url = `${window.location.origin}/home?post=${post.post_id}`;
    if (navigator.share) {
      try { await navigator.share({ title: post.headline, url }); }
      catch (e) { if (e.name !== 'AbortError') throw e; }
    } else { await navigator.clipboard.writeText(url); setShareStatus('Post link copied.'); }
  });

  // Reaction picker
  const [pickerVisible, setPickerVisible] = useState(false);
  const [reacting,      setReacting]      = useState(false);
  const pickerWrapRef   = useRef(null);
  const showPickerTimer = useRef(null);
  const touchTimer      = useRef(null);
  const touchDidFire    = useRef(false);

  // Reactors modal
  const [reactorsOpen,    setReactorsOpen]    = useState(false);
  const [reactors,        setReactors]        = useState(null);
  const [reactorsLoading, setReactorsLoading] = useState(false);

  // Comments
  const [showComments,     setShowComments]     = useState(false);
  const [comments,         setComments]         = useState(null);
  const [commentsLoading,  setCommentsLoading]  = useState(false);
  const [commentText,      setCommentText]      = useState('');
  const [submittingTop,    setSubmittingTop]    = useState(false);
  const commentInputRef   = useRef(null);

  // Replies
  const [replyingTo,     setReplyingTo]     = useState(null);   // parent comment_id
  const [submittingReply,setSubmittingReply] = useState(null);  // parent comment_id being replied to

  // Block (R4/R5) — same treatment as chat messages: a blocked author's post
  // or comment collapses until the viewer chooses to reveal that one item.
  const { blockedIds, refresh: refreshBlockedIds } = useBlockedIds();
  const [postRevealed, setPostRevealed] = useState(false);
  const [revealedComments, setRevealedComments] = useState(() => new Set());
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

  // Report (R1/R2/R3) — reportTarget: { targetType: 'post'|'comment', targetId, personName }.
  // reportedIds is this session's own "I reported this" set, so the item
  // hides immediately for the reporter regardless of the server's own
  // 2-reporter auto-hide threshold.
  const [reportTarget, setReportTarget] = useState(null);
  const [reportedIds,  setReportedIds]  = useState(() => new Set());
  function handleReported() {
    // Marks the post/comment hidden for the reporter immediately (R3) — the
    // modal stays open to show its own confirmation; it closes itself via
    // onClose when the user clicks Done.
    setReportedIds(prev => new Set(prev).add(reportTarget.targetId));
  }

  // ── Reaction picker hover ───────────────────────────────────────────────────
  function onWrapEnter() {
    showPickerTimer.current = setTimeout(() => setPickerVisible(true), 250);
  }
  function onWrapLeave() {
    clearTimeout(showPickerTimer.current);
    setPickerVisible(false);
  }
  // Mobile long-press
  function onTouchStart() {
    touchDidFire.current = false;
    touchTimer.current = setTimeout(() => { touchDidFire.current = true; setPickerVisible(true); }, 500);
  }
  function onTouchEnd(e) {
    clearTimeout(touchTimer.current);
    if (!touchDidFire.current) {
      e.preventDefault();
      handlePickReaction(post.my_reaction || 'like');
    }
  }

  // ── React handler ───────────────────────────────────────────────────────────
  const handlePickReaction = useCallback(async (reactionKey) => {
    if (reacting) return;
    setReacting(true);
    setPickerVisible(false);
    const prev = { reacted: post.reacted, my_reaction: post.my_reaction,
                   reaction_count: post.reaction_count, reaction_summary: post.reaction_summary };
    try {
      const data = await api.post(`/api/posts/${post.post_id}/react`, { reaction: reactionKey });
      setPost(p => ({
        ...p,
        reacted:          data.reacted,
        my_reaction:      data.reacted ? data.reaction : null,
        reaction_count:   data.reaction_count,
        reaction_summary: data.reaction_summary,
      }));
    } catch {
      setActionError('Your reaction could not be saved. Please try again.');
      setPost(p => ({ ...p, ...prev }));
    } finally {
      setReacting(false);
    }
  }, [post, reacting]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Reactors modal ──────────────────────────────────────────────────────────
  async function handleOpenReactors() {
    setReactorsOpen(true);
    if (reactors === null) {
      setReactorsLoading(true);
      try {
        const data = await api.get(`/api/posts/${post.post_id}/reactors`);
        setReactors(data.reactors ?? []);
      } catch { setReactors([]); }
      finally { setReactorsLoading(false); }
    }
  }
  useEffect(() => {
    if (!reactorsOpen) return;
    const h = e => { if (e.key === 'Escape') setReactorsOpen(false); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [reactorsOpen]);

  // ── Comments toggle + fetch ─────────────────────────────────────────────────
  async function handleToggleComments() {
    if (!showComments && comments === null) {
      setCommentsLoading(true);
      try {
        const data = await api.get(`/api/posts/${post.post_id}/comments`);
        setComments(data.comments ?? []);
      } catch { setComments([]); }
      finally { setCommentsLoading(false); }
    }
    setShowComments(v => !v);
  }

  // ── Submit top-level comment ────────────────────────────────────────────────
  async function handleSubmitComment(e) {
    e.preventDefault();
    if (!commentText.trim() || submittingTop) return;
    setSubmittingTop(true);
    try {
      const data = await api.post(`/api/posts/${post.post_id}/comments`, { body: commentText.trim() });
      setComments(prev => [...(prev ?? []), { ...data.comment, replies: [] }]);
      setPost(p => ({ ...p, comment_count: Number(p.comment_count) + 1 }));
      setCommentText('');
    } catch { setActionError('Your comment could not be posted. Please try again.'); }
    finally { setSubmittingTop(false); }
  }

  // ── Submit reply ────────────────────────────────────────────────────────────
  async function handleSubmitReply(parentId, text) {
    if (!text?.trim() || submittingReply) return;
    setSubmittingReply(parentId);
    try {
      const data = await api.post(`/api/posts/${post.post_id}/comments`, {
        body: text.trim(), parentCommentId: parentId,
      });
      setComments(prev => prev.map(c =>
        c.comment_id === parentId
          ? { ...c, replies: [...(c.replies ?? []), data.comment] }
          : c,
      ));
      setPost(p => ({ ...p, comment_count: Number(p.comment_count) + 1 }));
      setReplyingTo(null);
    } catch { /* swallow */ }
    finally { setSubmittingReply(null); }
  }

  // ── Delete comment / reply ──────────────────────────────────────────────────
  async function handleDeleteComment(commentId, parentId) {
    try {
      await api.delete(`/api/posts/comments/${commentId}`);
      if (parentId) {
        setComments(prev => prev.map(c =>
          c.comment_id === parentId
            ? { ...c, replies: c.replies.filter(r => r.comment_id !== commentId) }
            : c,
        ));
        setPost(p => ({ ...p, comment_count: Math.max(0, Number(p.comment_count) - 1) }));
      } else {
        const current = comments ?? [];
        const removed = current.find(c => c.comment_id === commentId);
        const diff    = 1 + (removed?.replies?.length ?? 0);
        setComments(current.filter(c => c.comment_id !== commentId));
        setPost(p => ({ ...p, comment_count: Math.max(0, Number(p.comment_count) - diff) }));
      }
    } catch { /* swallow */ }
  }

  // ── Derived values ──────────────────────────────────────────────────────────
  const reactionCount  = Number(post.reaction_count ?? 0);
  const commentCount   = Number(post.comment_count  ?? 0);
  const summaryArr     = Array.isArray(post.reaction_summary) ? post.reaction_summary : [];
  const topReactions   = summaryArr.slice(0, 3);
  const myR            = post.my_reaction ? reactionByKey(post.my_reaction) : null;

  // ── Special card types (after all hooks) ───────────────────────────────────
  if (deleted) return null;
  if (post.post_type === 'milestone') {
    const count    = Number(post.member_count ?? 0);
    const cardCls  = `post-card post-card--milestone${variant === 'light' ? ' post-card--light' : ''}`;
    return (
      <div className={cardCls}>
        <div className="pc-ms-header">
          <span className="pc-ms-chip">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#c49a28" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 9H4a2 2 0 0 1-2-2V5h4" />
              <path d="M18 9h2a2 2 0 0 0 2-2V5h-4" />
              <path d="M8 21h8" /><path d="M12 17v4" />
              <path d="M4 5h16v5a8 8 0 0 1-16 0V5z" />
            </svg>
          </span>
          <span className="pc-ms-label">MILESTONE</span>
          <span className="pc-ms-meta">{post.hive_name} · {relativeTime(post.created_at)}</span>
        </div>
        <div className="pc-ms-headline">
          {post.hive_name} just reached{' '}
          <span className="pc-ms-count">{count}</span>
          {' '}member{count !== 1 ? 's' : ''}
        </div>
        {post.body && <div className="pc-ms-body">{post.body}</div>}
      </div>
    );
  }

  if (post.post_type === 'welcome') {
    const waveR = post.reacted && post.my_reaction === 'wave';
    const waveCount = Number(post.reaction_count ?? 0);
    return (
      <div className={`post-card post-card--welcome${variant === 'light' ? ' post-card--light' : ''}`}>
        <div className="pc-wl-header">
          <span className="pc-wl-chip">👋</span>
          <span className="pc-wl-label">WELCOME</span>
          <span className="pc-wl-meta">{post.hive_name} · {relativeTime(post.created_at)}</span>
        </div>
        <div className="pc-wl-body-row">
          <Avatar name={post.author_name} src={post.author_photo} size={38} />
          <div className="pc-wl-text">
            <span className="pc-wl-name">{post.author_deleted ? 'Deleted member' : (post.author_name ?? 'A new member')}</span>
            {' '}joined{' '}
            <span className="pc-wl-hive">{post.hive_name}</span>
            {post.body && <div className="pc-wl-caption">{post.body}</div>}
          </div>
        </div>
        <div className="pc-wl-actions">
          <button
            type="button"
            className={['pc-wl-wave-btn', waveR ? 'pc-wl-wave-btn--done' : ''].filter(Boolean).join(' ')}
            onClick={() => !waveR && handlePickReaction('wave')}
            disabled={waveR || reacting}
          >
            {waveR ? '👋 Waved!' : '👋 Wave'}
          </button>
          {waveCount > 0 && (
            <span className="pc-wl-wave-count">{waveCount} wave{waveCount !== 1 ? 's' : ''}</span>
          )}
          <Link to={authorHref} className="pc-wl-profile-link">
            View profile →
          </Link>
        </div>
      </div>
    );
  }

  if (post.post_type === 'member_joined') {
    const cardCls  = `post-card post-card--new-member${variant === 'light' ? ' post-card--light' : ''}`;
    return (
      <div className={cardCls}>
        <div className="pc-nm-header">
          <span className="pc-nm-chip">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#639922" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <line x1="19" y1="8" x2="19" y2="14" />
              <line x1="22" y1="11" x2="16" y2="11" />
            </svg>
          </span>
          <span className="pc-nm-label">NEW MEMBER</span>
          <span className="pc-nm-meta">{post.hive_name} · {relativeTime(post.created_at)}</span>
        </div>
        <div className="pc-nm-body-row">
          <Avatar name={post.author_name} src={post.author_photo} size={32} />
          <span className="pc-nm-text">
            <strong className="pc-nm-name">{post.author_deleted ? 'Deleted member' : (post.author_name ?? 'A new member')}</strong>
            {' '}joined{' '}
            <strong className="pc-nm-hive">{post.hive_name}</strong>
          </span>
          <Link to={authorHref} className="pc-nm-say-hi">Say hi</Link>
        </div>
      </div>
    );
  }

  // R5 — same collapse treatment as chat messages, for a regular post by a
  // blocked author.
  if (blockedIds.has(post.author_user_id) && !postRevealed) {
    return (
      <div className={`post-card${variant === 'light' ? ' post-card--light' : ''}`}>
        <div className="sf-collapsed">
          Post from someone you blocked
          <button type="button" className="sf-collapsed-show" onClick={() => setPostRevealed(true)}>Show</button>
        </div>
      </div>
    );
  }

  const isPostHidden = Boolean(post.hidden) || reportedIds.has(post.post_id);
  // Personal post (Prompt 87): about a person, not a Hive. No Hive banner,
  // name or Follow-Hive button; its own header and ⋯ menu instead.
  const personal = Boolean(post.is_personal);
  const isMine = post.author_user_id === user?.userId;
  const authorFirst = post.author_name?.split(' ')[0] || 'this member';
  const hasBanner = !personal && Boolean(post.banner_url);
  const followBtn = !personal && !post.is_member && (
    <FollowButton
      variant={homeLayout ? 'chip' : undefined}
      hiveId={post.hive_id}
      initialFollowing={post.is_following}
      onChange={following => setPost(p => ({ ...p, is_following: following }))}
    />
  );

  return (
    // Design C (Prompt 110): a Hive post takes its originating Hive's design
    // direction wherever it's shown, so a Professional / Project post keeps
    // Workbench in a Notebook/Workshop feed. Personal posts have no Hive and
    // stay in the site theme.
    <div className={`post-card${variant === 'light' ? ' post-card--light' : ''}${hasBanner ? ' post-card--banner' : ''}`} data-direction={personal ? undefined : hiveDirection(post.category_name)}>
      {/* The originating Hive's cover photo, across the top of the post in
          the Home feed too (the Hive-page layout already draws it below).
          BannerStrip hides itself if the image fails to load. */}
      {homeLayout && hasBanner && <BannerStrip url={post.banner_url} />}
      {actionError && <p role="alert" className="th-feedback">{actionError}</p>}
      {shareStatus && <p role="status">{shareStatus}</p>}
      {!homeLayout && !personal && <div className="th-post-tools">
        <button type="button" disabled={actionBusy} aria-pressed={!!post.is_saved} onClick={() => runAction(async () => { const d = await api.put(`/api/posts/${post.post_id}/save`, { saved: !post.is_saved }); setPost(p => ({ ...p, is_saved: d.saved })); })}>{post.is_saved ? 'Saved ✓' : 'Save'}</button>
        <button type="button" onClick={() => runAction(async () => { const url = `${window.location.origin}/home?post=${post.post_id}`; if (navigator.share) { try { await navigator.share({ title: post.headline, url }); } catch (e) { if (e.name !== 'AbortError') throw e; } } else { await navigator.clipboard.writeText(url); setShareStatus('Post link copied.'); } })}>Share ↗</button>
        {post.author_user_id === user?.userId && <><button type="button" disabled={actionBusy} onClick={() => setEditing(v => !v)}>Edit</button><button type="button" disabled={actionBusy} onClick={() => { if (window.confirm('Delete this post? This cannot be undone.')) runAction(async () => { await api.delete(`/api/posts/${post.post_id}`); setDeleted(true); }); }}>Delete</button></>}
      </div>}
      {editing && personal && <form className="th-edit-post" onSubmit={e => { e.preventDefault(); runAction(async () => { const d = await api.patch(`/api/posts/${post.post_id}`, { body: editBody }); setPost(p => ({ ...p, ...d })); setEditing(false); }); }}><label>Your post<textarea value={editBody} onChange={e => setEditBody(e.target.value)} maxLength={3000} required /></label><button type="submit" disabled={actionBusy || !editBody.trim()}>Save changes</button><button type="button" onClick={() => setEditing(false)}>Cancel</button></form>}
      {editing && !personal && <form className="th-edit-post" onSubmit={e => { e.preventDefault(); runAction(async () => { const d = await api.patch(`/api/posts/${post.post_id}`, { headline: editHeadline, body: editBody }); setPost(p => ({ ...p, ...d })); setEditing(false); }); }}><label>Headline<input value={editHeadline} onChange={e => setEditHeadline(e.target.value)} maxLength={120} required /></label><label>Details<textarea value={editBody} onChange={e => setEditBody(e.target.value)} maxLength={10000} /></label><button type="submit" disabled={actionBusy}>Save changes</button><button type="button" onClick={() => setEditing(false)}>Cancel</button></form>}

      {personal ? <header className="th-post-header th-post-header--personal">
        <Avatar name={post.author_name} src={post.author_photo} size={42} />
        <div className="th-post-identity">
          <div className="th-post-namerow">
            <Link className="th-post-author" to={authorHref}>{post.author_name || 'Member'}</Link>
            {post.author_connected && !isMine && <span className="th-chip-connected">Connected</span>}
          </div>
          <div className="th-post-sub">
            {post.author_headline && <>{post.author_headline} · </>}
            <time dateTime={post.created_at}>{relativeTime(post.created_at)}</time> · Personal update
          </div>
        </div>
        <PostOverflowMenu>
          {isMine && <>
            <button type="button" disabled={actionBusy} onClick={() => { setEditBody(post.body || ''); setEditing(v => !v); }}>Edit post</button>
            <button type="button" disabled={actionBusy} onClick={() => {
              if (window.confirm('Delete this post? This cannot be undone.')) runAction(async () => {
                await api.delete(`/api/posts/${post.post_id}`); setDeleted(true);
              });
            }}>Delete post</button>
          </>}
          <button type="button" disabled={actionBusy} onClick={copyLink}>Copy link</button>
          {!isMine && post.following_author && <button type="button" disabled={actionBusy} onClick={() => runAction(async () => {
            await api.delete(`/api/users/${post.author_user_id}/follow`);
            setPost(p => ({ ...p, following_author: false }));
          })}>Unfollow {authorFirst}</button>}
          {!isMine && !isPostHidden && <button type="button" onClick={() => setReportTarget({ targetType: 'post', targetId: post.post_id, personName: authorFirst })}>Report post</button>}
          {!isMine && <button type="button" onClick={() => setBlockTarget({ userId: post.author_user_id, name: authorFirst })}>Block member</button>}
        </PostOverflowMenu>
      </header> : homeLayout ? <header className="th-post-header">
        <Avatar name={post.author_name} src={post.author_photo} size={42} />
        <div className="th-post-identity">
          {post.author_deleted || !post.author_user_id ? <strong>{post.author_deleted ? 'Deleted member' : 'Hive Member'}</strong> : <Link className="th-post-author" to={authorHref}>{post.author_name || 'Hive Member'}</Link>}
          <div><span>in </span><Link to={`/hive/${post.hive_id}`}>{post.hive_name}</Link></div>
          {(post.category_name || followBtn) && <div className="th-post-tagrow">
            {post.category_name && <span className="th-post-category">{post.category_name}</span>}
            {followBtn}
          </div>}
        </div>
        <time className="th-post-time" dateTime={post.created_at}>{relativeTime(post.created_at)}</time>
        <PostOverflowMenu>
          {post.author_user_id === user?.userId && <>
            <button type="button" disabled={actionBusy} onClick={() => setEditing(v => !v)}>Edit post</button>
            <button type="button" disabled={actionBusy} onClick={() => {
              if (window.confirm('Delete this post? This cannot be undone.')) runAction(async () => {
                await api.delete(`/api/posts/${post.post_id}`); setDeleted(true);
              });
            }}>Delete post</button>
          </>}
          <button type="button" disabled={actionBusy} onClick={copyLink}>Copy link</button>
          {post.author_user_id && post.author_user_id !== user?.userId && !isPostHidden && <button type="button" onClick={() => setReportTarget({ targetType: 'post', targetId: post.post_id, personName: post.author_deleted ? null : post.author_name?.split(' ')[0] })}>Report post</button>}
          {post.author_user_id && post.author_user_id !== user?.userId && !post.author_deleted && <button type="button" onClick={() => setBlockTarget({ userId: post.author_user_id, name: post.author_name?.split(' ')[0] || 'this member' })}>Block member</button>}
        </PostOverflowMenu>
      </header> : <>
      {hasBanner ? (
        <>
          {/* ── Hive banner ── */}
          <BannerStrip url={post.banner_url} />

          {/* ── Hive identity row (overlaps banner) ── */}
          <div className="post-hive-identity-row">
            <Link to={`/hive/${post.hive_id}`} className="post-hive-identity-logo-link">
              <HiveIdentityLogo logoUrl={post.logo_url} categoryName={post.category_name} hiveName={post.hive_name} />
            </Link>
            <Link to={`/hive/${post.hive_id}`} className="post-hive-identity-text">
              <span className="post-hive-identity-name">{post.hive_name}</span>
              {post.category_name && <span className="post-hive-identity-cat"> · {post.category_name}</span>}
            </Link>
            {followBtn && <div className="post-hive-identity-follow">{followBtn}</div>}
          </div>
        </>
      ) : (
        /* ── Hive header (no banner) ── */
        <div className="post-hive-row">
          <div className="post-hive-left">
            <HiveMiniIcon logoUrl={post.logo_url} categoryName={post.category_name} />
            <span className="post-hive-name">{post.hive_name}</span>
            {post.category_name && <span className="post-cat-badge">· {post.category_name}</span>}
          </div>
          {followBtn}
        </div>
      )}

      {/* ── Author ── */}
      <div className="post-author-row">
        <Avatar name={post.author_name} src={post.author_photo} size={30} />
        <span className="post-author-name">{post.author_deleted ? 'Deleted member' : (post.author_name ?? 'Hive Member')}</span>
        <span className="post-time">{relativeTime(post.created_at)}</span>
        {post.author_user_id && post.author_user_id !== user?.userId && !post.author_deleted && (
          <button
            type="button"
            className="post-author-block-btn sf-menu-item--danger"
            onClick={() => setBlockTarget({ userId: post.author_user_id, name: post.author_name?.split(' ')[0] ?? 'this member' })}
          >
            Block
          </button>
        )}
        {post.author_user_id && post.author_user_id !== user?.userId && !isPostHidden && (
          <button
            type="button"
            className="post-author-block-btn"
            onClick={() => setReportTarget({
              targetType: 'post', targetId: post.post_id,
              personName: post.author_deleted ? null : (post.author_name?.split(' ')[0] ?? null),
            })}
          >
            Report
          </button>
        )}
      </div>

      {/* ── Event badge ── */}
      </>}
      {post.post_type === 'memory' && <div className="post-event-badge">
        Memory {post.memory_date && <time dateTime={post.memory_date.slice(0,10)}>{new Date(post.memory_date.slice(0,10) + 'T12:00:00').toLocaleDateString()}</time>}
        {post.memory_plan_id && <a href={'/hive/' + post.hive_id + '/events/' + post.memory_plan_id}>Open related Plan</a>}
      </div>}
      {post.post_type === 'event' && <div className="post-event-badge"><HomeIcon name="calendar" size={13} /> Event</div>}

      {/* ── Content ── */}
      {isPostHidden ? (
        <HiddenPlaceholder kind="post" reason={post.hidden ?? 'auto'} />
      ) : (
        <>
          {post.headline && <div className="post-headline">{post.headline}</div>}
          {post.body && <div className={`post-body${personal ? ' th-post-body--personal' : ''}`}>{post.body}</div>}
          {post.media_url && <img className="th-post-photo" src={post.media_url} alt="Post attachment" loading="lazy" />}
        </>
      )}

      {/* ── Event meta ── */}
      {post.post_type === 'event' && (post.event_at || post.event_location) && (
        <div className="post-event-meta">
          {post.event_at      && <span><HomeIcon name="calendar" size={14} /> {formatEventDate(post.event_at)}</span>}
          {post.event_location && <span><HomeIcon name="pin" size={14} /> {post.event_location}</span>}
        </div>
      )}

      {/* Plans lives inside the Hive dashboard, so only members can follow it. */}
      {post.post_type === 'event' && post.is_member && (
        <Link to={`/hive/${post.hive_id}/events`} className="post-event-plans">
          View in Plans →
        </Link>
      )}

      {/* ── Reaction summary ── */}
      {!homeLayout && reactionCount > 0 && (
        <div className="post-reaction-summary">
          <div className="post-summary-faces">
            {topReactions.map(r => (
              <span key={r.reaction} className="post-summary-face">{reactionByKey(r.reaction).emoji}</span>
            ))}
          </div>
          <button type="button" className="post-summary-count" onClick={handleOpenReactors}>
            {reactionCount}
          </button>
        </div>
      )}

      {/* ── Top comment preview ── */}
      {!showComments && post.top_comment && (
        <div className="post-top-comment">
          <div className="post-top-comment-author">{post.top_comment.full_name ?? 'Member'}</div>
          <div className="post-top-comment-body">{post.top_comment.body}</div>
        </div>
      )}

      {/* ── Footer ── */}
      {homeLayout && (reactionCount > 0 || commentCount > 0) && <div className="th-engagement-info">
        {reactionCount > 0 && <button type="button" onClick={handleOpenReactors}><HomeIcon name="like" size={15} />{reactionCount} {reactionCount === 1 ? 'reaction' : 'reactions'}</button>}
        {commentCount > 0 && <button type="button" onClick={handleToggleComments}>{commentCount} {commentCount === 1 ? 'comment' : 'comments'}</button>}
      </div>}
      <div className={`post-footer${homeLayout ? ' th-social-actions' : ''}`}>
        {/* Reaction button + hover picker */}
        <div
          className="post-reaction-wrap"
          ref={pickerWrapRef}
          onMouseEnter={onWrapEnter}
          onMouseLeave={onWrapLeave}
        >
          <button
            type="button"
            className={`post-react-btn${post.reacted ? ' reacted' : ''}`}
            onClick={() => handlePickReaction(post.my_reaction || 'like')}
            disabled={reacting}
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
          >
            <span className="post-react-icon">{homeLayout && !myR ? <HomeIcon name="like" size={20} /> : myR ? myR.emoji : '👍'}</span>
            <span>{myR ? myR.label : 'Like'}</span>
          </button>
          {pickerVisible && (
            <ReactionPicker
              current={post.my_reaction}
              onPick={key => { handlePickReaction(key); setPickerVisible(false); }}
            />
          )}
        </div>

        <button type="button" className="post-comment-btn" onClick={handleToggleComments}>
          <span>{homeLayout ? <HomeIcon name="message" size={20} /> : '💬'}</span>
          <span>
            {homeLayout ? 'Comment' : commentCount > 0
              ? `${commentCount} Comment${commentCount !== 1 ? 's' : ''}`
              : 'Comment'}
            {showComments ? ' ▲' : ''}
          </span>
        </button>
        {homeLayout && <>
          <button type="button" className="th-social-button" disabled={actionBusy} onClick={sharePost}><HomeIcon name="share" size={20} /><span>Share</span></button>
          <button type="button" className="th-social-button" disabled={actionBusy} aria-pressed={!!post.is_saved} onClick={savePost}><HomeIcon name="save" size={20} /><span>{post.is_saved ? 'Saved' : 'Save'}</span></button>
        </>}
      </div>

      {/* ── Comments panel ── */}
      {showComments && (
        <div className="post-comments-panel">
          {commentsLoading ? (
            <div style={{ color: 'var(--th-muted)', fontSize: '0.8rem', fontFamily: "'DM Sans',sans-serif", padding: '4px 0' }}>
              Loading…
            </div>
          ) : (
            (comments ?? []).map(comment => (
              comment.user_id && blockedIds.has(comment.user_id) && !revealedComments.has(comment.comment_id) ? (
                <div key={comment.comment_id} className="post-comment-item">
                  <div className="sf-collapsed" style={{ flex: 1 }}>
                    Comment from someone you blocked
                    <button type="button" className="sf-collapsed-show"
                      onClick={() => setRevealedComments(prev => new Set(prev).add(comment.comment_id))}>
                      Show
                    </button>
                  </div>
                </div>
              ) : (
              <div key={comment.comment_id} className="post-comment-item">
                <Avatar name={comment.full_name} src={comment.profile_photo_url} size={30} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  {(() => { const commentHidden = Boolean(comment.hidden) || reportedIds.has(comment.comment_id); return (
                  <div className="post-comment-bubble">
                    <div className="post-comment-bubble-author">
                      {comment.full_name ?? 'Member'}
                      {comment.is_mine && (
                        <button
                          type="button"
                          className="post-comment-delete"
                          onClick={() => handleDeleteComment(comment.comment_id, null)}
                        >
                          Delete
                        </button>
                      )}
                      {!comment.is_mine && comment.user_id && (
                        <button
                          type="button"
                          className="post-comment-delete sf-menu-item--danger"
                          onClick={() => setBlockTarget({ userId: comment.user_id, name: comment.full_name?.split(' ')[0] ?? 'this member' })}
                        >
                          Block
                        </button>
                      )}
                      {!comment.is_mine && comment.user_id && !commentHidden && (
                        <button
                          type="button"
                          className="post-comment-delete"
                          onClick={() => setReportTarget({
                            targetType: 'comment', targetId: comment.comment_id,
                            personName: comment.full_name?.split(' ')[0] ?? null,
                          })}
                        >
                          Report
                        </button>
                      )}
                    </div>
                    {commentHidden
                      ? <HiddenPlaceholder kind="comment" reason={comment.hidden ?? 'auto'} />
                      : <div className="post-comment-bubble-body">{comment.body}</div>}
                    <div className="post-comment-meta">
                      <span>{relativeTime(comment.commented_at)}</span>
                      <button
                        type="button"
                        className="post-reply-trigger"
                        onClick={() => setReplyingTo(
                          replyingTo === comment.comment_id ? null : comment.comment_id,
                        )}
                      >
                        Reply
                      </button>
                    </div>
                  </div>
                  ); })()}

                  {/* Replies */}
                  {(comment.replies ?? []).map(reply => (
                    reply.user_id && blockedIds.has(reply.user_id) && !revealedComments.has(reply.comment_id) ? (
                      <div key={reply.comment_id} className="post-reply-indent">
                        <div className="post-reply-thread-line" />
                        <div className="sf-collapsed" style={{ flex: 1 }}>
                          Comment from someone you blocked
                          <button type="button" className="sf-collapsed-show"
                            onClick={() => setRevealedComments(prev => new Set(prev).add(reply.comment_id))}>
                            Show
                          </button>
                        </div>
                      </div>
                    ) : (
                    (() => { const replyHidden = Boolean(reply.hidden) || reportedIds.has(reply.comment_id); return (
                    <div key={reply.comment_id} className="post-reply-indent">
                      <div className="post-reply-thread-line" />
                      <Avatar name={reply.full_name} src={reply.profile_photo_url} size={24} />
                      <div className="post-comment-bubble">
                        <div className="post-comment-bubble-author">
                          {reply.full_name ?? 'Member'}
                          {reply.is_mine && (
                            <button
                              type="button"
                              className="post-comment-delete"
                              onClick={() => handleDeleteComment(reply.comment_id, comment.comment_id)}
                            >
                              Delete
                            </button>
                          )}
                          {!reply.is_mine && reply.user_id && !replyHidden && (
                            <button
                              type="button"
                              className="post-comment-delete"
                              onClick={() => setReportTarget({
                                targetType: 'comment', targetId: reply.comment_id,
                                personName: reply.full_name?.split(' ')[0] ?? null,
                              })}
                            >
                              Report
                            </button>
                          )}
                        </div>
                        {replyHidden
                          ? <HiddenPlaceholder kind="comment" reason={reply.hidden ?? 'auto'} />
                          : <div className="post-comment-bubble-body">{reply.body}</div>}
                        <div className="post-comment-meta">
                          <span>{relativeTime(reply.commented_at)}</span>
                        </div>
                      </div>
                    </div>
                    ); })()
                    )
                  ))}

                  {/* Inline reply box */}
                  {replyingTo === comment.comment_id && (
                    <ReplyBox
                      onSubmit={text => handleSubmitReply(comment.comment_id, text)}
                      onCancel={() => setReplyingTo(null)}
                      submitting={submittingReply === comment.comment_id}
                    />
                  )}
                </div>
              </div>
              )
            ))
          )}

          {/* Visibility warning — always visible when post is public */}
          {post.visibility === 'public' && (
            <p className="post-public-comment-notice">
              Anyone following this Hive can see this.
            </p>
          )}

          {/* Top-level comment input */}
          <form className="post-add-comment" onSubmit={handleSubmitComment}>
            <textarea
              ref={commentInputRef}
              className="post-comment-input"
              value={commentText}
              onChange={e => setCommentText(e.target.value)}
              placeholder="Add a comment…"
              rows={1}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmitComment(e); }
              }}
            />
            <EmojiPicker onSelect={emoji => insertAtCursor(commentInputRef.current, setCommentText, emoji)} />
            <button
              type="submit"
              className="post-comment-send-btn"
              disabled={submittingTop || !commentText.trim()}
            >
              {submittingTop ? '…' : 'Post'}
            </button>
          </form>
        </div>
      )}

      {/* ── Reactors modal ── */}
      {reactorsOpen && (
        <div
          className="post-reactors-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setReactorsOpen(false)}
        >
          <div className="post-reactors-modal" onClick={e => e.stopPropagation()}>
            <div className="post-reactors-header">
              <span className="post-reactors-title">Reactions</span>
              <button type="button" className="post-reactors-close" onClick={() => setReactorsOpen(false)} aria-label="Close">×</button>
            </div>
            <div className="post-reactors-list">
              {reactorsLoading ? (
                <div style={{ color: '#6b6057', fontSize: '0.82rem', fontFamily: "'DM Sans',sans-serif", padding: '12px 0', textAlign: 'center' }}>
                  Loading…
                </div>
              ) : (reactors ?? []).length === 0 ? (
                <div style={{ color: '#6b6057', fontSize: '0.82rem', fontFamily: "'DM Sans',sans-serif", padding: '12px 0', textAlign: 'center' }}>
                  No reactions yet.
                </div>
              ) : (
                (reactors ?? []).map(r => (
                  <div key={r.user_id} className="post-reactor-row">
                    <Avatar name={r.full_name} src={r.profile_photo_url} size={32} />
                    <span className="post-reactor-name">{r.full_name ?? 'Member'}</span>
                    <span className="post-reactor-emoji">{reactionByKey(r.reaction).emoji}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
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
          targetType={reportTarget.targetType}
          targetId={reportTarget.targetId}
          title={reportTarget.targetType === 'post' ? 'Report this post' : 'Report this comment'}
          personName={reportTarget.personName}
          onClose={() => setReportTarget(null)}
          onReported={handleReported}
        />
      )}
    </div>
  );
}
