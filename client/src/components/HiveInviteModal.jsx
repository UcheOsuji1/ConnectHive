import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import posthog, { isPostHogEnabled } from '../lib/posthog';
import { copyLinkToClipboard } from '../lib/shareLink.js';
import '../styles/hive-invite.css';

// One component for every Invite entry point on a Hive — the Hive header,
// HiveCard's Invite button, HiveAboutPage's and HiveMediaView's invite().
// Owner/admin gets the link + spots management; a member gets the plain
// Hive link and a pointer to their own /invite page. Focus-trapped, Esc
// closes, same keyboard pattern CreatePostModal already uses.
export default function HiveInviteModal({ hiveId, hiveName, isOwnerOrAdmin, onClose }) {
  const modalRef = useRef(null);

  useEffect(() => {
    const previous = document.activeElement;
    const dialog = modalRef.current;
    dialog?.querySelector('button, input')?.focus();
    function onKey(e) {
      if (e.key === 'Escape') onClose();
      if (e.key !== 'Tab') return;
      const controls = [...dialog.querySelectorAll('button:not(:disabled), input, select, textarea, a[href]')].filter(el => el.offsetParent !== null);
      const first = controls[0], last = controls.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    }
    dialog.addEventListener('keydown', onKey);
    return () => { dialog.removeEventListener('keydown', onKey); previous?.focus(); };
  }, [onClose]);

  return (
    <div className="hiv-overlay" onClick={onClose}>
      {isOwnerOrAdmin ? (
        <OwnerAdminPanel hiveId={hiveId} hiveName={hiveName} onClose={onClose} modalRef={modalRef} />
      ) : (
        <MemberPanel hiveId={hiveId} hiveName={hiveName} onClose={onClose} modalRef={modalRef} />
      )}
    </div>
  );
}

function OwnerAdminPanel({ hiveId, hiveName, onClose, modalRef }) {
  const [link, setLink] = useState(null);
  const [error, setError] = useState(null);
  const [capInput, setCapInput] = useState('');
  const [capError, setCapError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    let live = true;
    api.get(`/api/hives/${hiveId}/invite-link`)
      .then(d => { if (live) { setLink(d); setCapInput(String(d.skipCap)); } })
      .catch(() => { if (live) setError('Could not load the invite link.'); });
    return () => { live = false; };
  }, [hiveId]);

  function copy() {
    if (!link) return;
    copyLinkToClipboard(link.link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    if (isPostHogEnabled) posthog.capture('invite_link_copied', { kind: 'hive', channel: 'modal' });
  }

  async function saveCap() {
    const n = parseInt(capInput, 10);
    if (!Number.isInteger(n) || n < 0 || n > 500) {
      setCapError('Spots must be a whole number between 0 and 500.');
      return;
    }
    setSaving(true);
    setCapError(null);
    try {
      const updated = await api.put(`/api/hives/${hiveId}/invite-link`, { skipCap: n });
      setLink(updated);
      setCapInput(String(updated.skipCap));
    } catch (e) {
      setCapError(e.data?.error ?? 'Could not save.');
    } finally {
      setSaving(false);
    }
  }

  async function resetLink() {
    setResetting(true);
    try {
      const updated = await api.post(`/api/hives/${hiveId}/invite-link/reset`, {});
      setLink(updated);
      setCapInput(String(updated.skipCap));
      setConfirmingReset(false);
      if (isPostHogEnabled) posthog.capture('hive_invite_link_reset');
    } catch {
      setError('Could not reset the link. Please try again.');
    } finally {
      setResetting(false);
    }
  }

  return (
    <section ref={modalRef} role="dialog" aria-labelledby="hiv-title" aria-modal="true"
      className="hiv-modal" onClick={e => e.stopPropagation()}>
      <div className="hiv-modal-head">
        <h2 id="hiv-title" className="hiv-modal-title">Invite people to {hiveName}</h2>
        <button type="button" className="hiv-close" onClick={onClose} aria-label="Close">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      {error && <p className="hiv-cap-error">{error}</p>}

      {!link ? (
        <p className="hiv-body">Loading…</p>
      ) : (
        <>
          <p className="hiv-body">Anyone with this link joins the Hive directly, no request needed. People new to TrueHive skip the waitlist.</p>

          <div className="hiv-link-row">
            <label htmlFor="hiv-link-input" style={{ position: 'absolute', left: -9999 }}>Hive invite link</label>
            <input id="hiv-link-input" type="text" readOnly value={link.link.replace(/^https?:\/\//, '')} className="hiv-link-input" />
            <button type="button" className="hiv-copy-btn" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
          </div>

          <div className="hiv-spots-card">
            <div className="hiv-spots-top">
              <span className="hiv-spots-label">Skip-the-line spots</span>
              <span className="hiv-spots-count">{link.skipUsed} of {link.skipCap} used</span>
            </div>
            <div className="hiv-spots-bar" role="img" aria-label={`${link.skipUsed} of ${link.skipCap} used`}>
              <div className="hiv-spots-bar-fill" style={{ width: `${link.skipCap > 0 ? Math.min(100, (link.skipUsed / link.skipCap) * 100) : 0}%` }} />
            </div>
            <p className="hiv-spots-note">
              Once they're used, new people who open the link wait in line, then join this Hive when they're let in.
              People who already have an account always join directly.
            </p>
            <div className="hiv-spots-edit">
              <div className="hiv-field">
                <label htmlFor="hiv-cap" className="hiv-field-label">Spots</label>
                <input id="hiv-cap" type="number" min="0" max="500" value={capInput}
                  onChange={e => setCapInput(e.target.value)} className="hiv-cap-input" />
              </div>
              <button type="button" className="hiv-save-btn" onClick={saveCap} disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
            {capError && <p className="hiv-cap-error">{capError}</p>}
          </div>

          <div className="hiv-joined-row">
            <span className="hiv-joined-text">{link.joinedCount} people have joined with this link</span>
            {!confirmingReset && (
              <button type="button" className="hiv-reset-btn" onClick={() => setConfirmingReset(true)}>Reset link</button>
            )}
          </div>

          {confirmingReset ? (
            <div className="hiv-reset-confirm">
              <p className="hiv-body" style={{ margin: 0 }}>
                Reset the invite link for {hiveName}? The current link will stop working right away.
              </p>
              <div className="hiv-reset-confirm-actions">
                <button type="button" className="hiv-reset-btn" onClick={resetLink} disabled={resetting}>
                  {resetting ? 'Resetting…' : 'Reset link'}
                </button>
                <button type="button" className="hiv-save-btn" onClick={() => setConfirmingReset(false)}>Cancel</button>
              </div>
            </div>
          ) : (
            <p className="hiv-reset-note">Resetting makes the old link stop working. Use it if the link was shared somewhere it shouldn't be.</p>
          )}
        </>
      )}
    </section>
  );
}

function MemberPanel({ hiveId, hiveName, onClose, modalRef }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/hive/${hiveId}`;

  function copy() {
    copyLinkToClipboard(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    if (isPostHogEnabled) posthog.capture('invite_link_copied', { kind: 'hive', channel: 'modal' });
  }

  return (
    <section ref={modalRef} role="dialog" aria-labelledby="hivm-title" aria-modal="true"
      className="hiv-modal hiv-modal--member" onClick={e => e.stopPropagation()}>
      <div className="hiv-modal-head">
        <h2 id="hivm-title" className="hiv-modal-title">Share {hiveName}</h2>
        <button type="button" className="hiv-close" onClick={onClose} aria-label="Close">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
      <p className="hiv-body">People who open this link see the Hive and can ask to join. New people sign up through the TrueHive waitlist.</p>
      <div className="hiv-link-row">
        <label htmlFor="hivm-link-input" style={{ position: 'absolute', left: -9999 }}>Hive link</label>
        <input id="hivm-link-input" type="text" readOnly value={link.replace(/^https?:\/\//, '')} className="hiv-link-input" />
        <button type="button" className="hiv-copy-btn" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
      </div>
      <p className="hiv-member-link">
        Your personal TrueHive link also counts toward your rewards. <Link to="/invite" onClick={onClose}>Invite friends</Link>
      </p>
    </section>
  );
}
