import { useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api.js';
import { ShareIcon } from '../../../components/onboarding/icons.jsx';
import IdentityCard from '../../../components/identity-card/IdentityCard.jsx';
import { TurnIcon, useCardWidth } from '../../../components/identity-card/cardUi.jsx';
import { SHARE_SIZES, renderShareImage, shareOrDownload } from '../../../components/identity-card/renderShareImage.js';

const REWARD_CREDITS = 25;

// Screen 11: the optional TrueHive card and invite link. Reached from 10,
// or from 08's "Share my card", in which case Back and Continue return to 09.
// Prompt 119: the card here is the same card as on 08 (front over its art in
// the shared image). The first name and area stay off unless turned on.
export default function ShareScreen({ ctx }) {
  const { fire, headingRef, leaveShare } = ctx;
  const [card, setCard] = useState(null);
  const [flipped, setFlipped] = useState(false);
  const [showName, setShowName] = useState(false);
  const cardWidth = useCardWidth({ desktopMax: 280, mobileMax: 240, desktopReserve: 420 });
  const [invites, setInvites] = useState(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [sizesOpen, setSizesOpen] = useState(false);
  const sizesMenuRef = useRef(null);
  // The toggle sits near the bottom of the screen on phones; bring the menu
  // it just opened into view instead of leaving it under the fold.
  useEffect(() => {
    if (!sizesOpen) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    sizesMenuRef.current?.scrollIntoView?.({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [sizesOpen]);

  useEffect(() => {
    fire('referral_offer_viewed');
    // Re-evaluated here per Appendix D (a draft saved on 09 can add a
    // point); the server never rescores an identity the person changed.
    api.post('/api/app-onboarding/identity', {})
      .catch(() => null)
      .then(() => api.get('/api/app-onboarding/card'))
      .then(d => setCard(d?.card ?? null))
      .catch(() => setCard(null));
    api.get('/api/invites/me').then(setInvites).catch(() => setInvites({}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function shareCard(layout = SHARE_SIZES.story) {
    if (!card) return;
    setBusy(true);
    setStatus('');
    setSizesOpen(false);
    const size = layout.label;
    const fileName = layout === SHARE_SIZES.story ? 'truehive-card.png' : `truehive-card-${size}.png`;
    try {
      const blob = await renderShareImage(card, layout, { showPersonal: showName });
      if (!blob) throw new Error('render failed');
      fire('identity_card_created', { size });
      const method = await shareOrDownload(blob, fileName);
      if (method === 'share' || method === 'download') {
        fire('identity_card_shared', { method, size });
        fire('content_shared', { method });
        if (method === 'download') setStatus('Card downloaded.');
      }
    } catch {
      setStatus('That didn’t work. Try again.');
    }
    setBusy(false);
  }

  async function copyLink() {
    const link = invites?.referralLink;
    if (!link) { setStatus('Your invite link isn’t ready yet.'); return; }
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      const t = document.createElement('textarea');
      t.value = link; document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); } finally { t.remove(); }
    }
    setStatus('Link copied');
    fire('referral_link_created');
  }

  async function handleContinue() {
    fire('screen_completed');
    await leaveShare();
  }

  const credits = Math.max(0, Number(invites?.credits ?? 0));
  const earned = Boolean(invites?.freeMonth?.earned || invites?.freeMonth?.reached);

  return (
    <div className="onb-content">
      <div className="onb-screen onb-share-screen">
        <p className="onb-eyebrow">Optional</p>
        <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-share-h1" style={{ outline: 'none' }}>Good things are better together.</h1>

        <div className="onb-share-card">
          {card ? (
            <>
              <IdentityCard card={card} width={cardWidth} flipped={flipped} onFlip={() => setFlipped(f => !f)} showPersonal={showName} />
              <button type="button" className="idc-turn" onClick={() => setFlipped(f => !f)} aria-pressed={flipped}>
                <TurnIcon /> {flipped ? 'See the front' : 'Turn it over'}
              </button>
            </>
          ) : (
            <div className="idc-placeholder" style={{ '--idc-w': `${cardWidth}px` }} aria-hidden="true" />
          )}
        </div>

        <label className="onb-share-switch">
          <input type="checkbox" role="switch" className="onb-switch-input" checked={showName} onChange={e => setShowName(e.target.checked)} />
          <span className="onb-switch" aria-hidden="true"><span className="onb-switch-knob" /></span>
          <span>Show my first name and area on the card</span>
        </label>

        <div className="onb-share-actions">
          <button type="button" className="onb-primary-btn onb-share-btn" onClick={() => shareCard()} disabled={busy || !card}>
            <ShareIcon /> Share card
          </button>
          <button type="button" className="onb-secondary-btn onb-share-btn" onClick={copyLink}>Copy invite link</button>
        </div>
        <div className="onb-sizes">
          <button type="button" className="onb-sizes-toggle" aria-expanded={sizesOpen} aria-controls="onb-sizes-menu"
            onClick={() => setSizesOpen(o => !o)} disabled={!card}>
            More sizes
          </button>
          {sizesOpen && (
            <ul className="onb-sizes-menu" id="onb-sizes-menu" ref={sizesMenuRef}>
              <li>
                <button type="button" className="onb-sizes-option" onClick={() => shareCard(SHARE_SIZES.feed)} disabled={busy}>
                  <span className="onb-sizes-name">Feed post</span>
                  <span className="onb-sizes-dim">1080 × 1350</span>
                </button>
              </li>
            </ul>
          )}
        </div>
        <p className="onb-share-status" role="status" aria-live="polite">{status}</p>

        <section className="onb-reward" aria-labelledby="onb-reward-title">
          <p className="onb-reward-title" id="onb-reward-title">Invite friends, earn a free paid-Hive month</p>
          <div className="onb-reward-track" aria-hidden="true">
            <div className="onb-reward-fill" style={{ width: `${Math.min(100, (credits / REWARD_CREDITS) * 100)}%` }} />
          </div>
          <p className="onb-reward-line">
            {earned ? 'You’ve earned a free paid-Hive month.' : `${Math.min(credits, REWARD_CREDITS)} of ${REWARD_CREDITS} friends have joined with your link.`}
          </p>
        </section>

        <p className="onb-share-privacy">Your card never shows your age, exact location or private answers.</p>
      </div>
      <div className="onb-sticky-actions">
        <button type="button" className="onb-primary-btn" onClick={handleContinue}>Continue</button>
      </div>
    </div>
  );
}
