import { useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api.js';
import TrueHiveMark from '../../../components/TrueHiveMark.jsx';
import TrueHiveWordmark from '../../../components/TrueHiveWordmark.jsx';
import { ShareIcon } from '../../../components/onboarding/icons.jsx';
import { identityName, secondaryParts } from '../identity.js';
import { interestLabel } from '../labels.js';

const REWARD_CREDITS = 25;
const CARD_W = 1080;
// Prompt 112 §3: the same drawing code serves both sizes; only the vertical
// positions and the hexagon motif change.
export const CARD_SIZES = {
  story: {
    w: 1080, h: 1920, label: '1080x1920', logo: { y: 300, size: 200 }, eyebrowY: 640, primaryY: 800,
    wordmarkY: 1700, domainY: 1770,
    hexes: [[140, 220, 120], [960, 340, 160], [900, 1560, 140], [180, 1680, 180], [540, 1880, 90]],
  },
  feed: {
    w: 1080, h: 1350, label: '1080x1350', logo: { y: 110, size: 160 }, eyebrowY: 370, primaryY: 510,
    wordmarkY: 1190, domainY: 1255,
    hexes: [[120, 150, 110], [970, 250, 140], [930, 1150, 120], [150, 1240, 150]],
  },
};
// The story card is always dark, whatever the theme (Workshop canvas and
// champagne accents), so these are fixed values, not theme tokens.
const INK = { bg: '#191611', eyebrow: '#B9AB93', gold: '#DDB46A', text: '#EFE7D8', chip: '#30271D', line: 'rgba(221,180,106,0.16)' };

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function hexPath(g, cx, cy, r) {
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.closePath();
}

function wrapLines(g, text, maxWidth) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (g.measureText(next).width > maxWidth && line) { lines.push(line); line = w; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// 1080×1920 PNG drawn straight onto a canvas (no new dependency). Never
// includes age, exact location or private answers.
async function renderCard({ primary, secondary, firstName, chips }, L = CARD_SIZES.story) {
  const CARD_H = L.h;
  try {
    await Promise.all([
      document.fonts.load('700 120px "Cormorant Garamond"'),
      document.fonts.load('600 40px "DM Sans"'),
      document.fonts.load('400 44px "DM Sans"'),
    ]);
    await document.fonts.ready;
  } catch { /* fall back to whatever is loaded */ }
  const c = document.createElement('canvas');
  c.width = CARD_W; c.height = CARD_H;
  const g = c.getContext('2d');
  g.fillStyle = INK.bg;
  g.fillRect(0, 0, CARD_W, CARD_H);

  // Hexagon motif.
  g.strokeStyle = INK.line; g.lineWidth = 3;
  for (const [x, y, r] of L.hexes) {
    hexPath(g, x, y, r); g.stroke();
  }

  try {
    const logo = await loadImage('/brand/truehive-symbol-512.png');
    g.drawImage(logo, (CARD_W - L.logo.size) / 2, L.logo.y, L.logo.size, L.logo.size);
  } catch { /* the card still works without the logo */ }

  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = INK.eyebrow;
  g.font = '600 40px "DM Sans", sans-serif';
  if ('letterSpacing' in g) g.letterSpacing = '6px';
  g.fillText('MY TRUEHIVE IDENTITY', CARD_W / 2, L.eyebrowY);
  if ('letterSpacing' in g) g.letterSpacing = '0px';

  g.fillStyle = INK.gold;
  g.font = '700 124px "Cormorant Garamond", serif';
  let y = L.primaryY;
  for (const line of wrapLines(g, primary, 920)) { g.fillText(line, CARD_W / 2, y); y += 128; }

  if (secondary) {
    g.fillStyle = INK.text;
    g.font = '400 46px "DM Sans", sans-serif';
    g.fillText(secondary, CARD_W / 2, y + 10);
    y += 80;
  }
  if (firstName) {
    g.fillStyle = INK.text;
    g.font = '600 52px "DM Sans", sans-serif';
    g.fillText(firstName, CARD_W / 2, y + 40);
    y += 90;
  }

  // Interest chips, centred, wrapping.
  g.font = '500 40px "DM Sans", sans-serif';
  const padX = 34, h = 84, gap = 20;
  const widths = chips.map(t => g.measureText(t).width + padX * 2);
  const rows = [];
  let row = [], rowW = 0;
  chips.forEach((t, i) => {
    const w = widths[i];
    if (row.length && rowW + gap + w > 940) { rows.push({ row, rowW }); row = []; rowW = 0; }
    rowW += (row.length ? gap : 0) + w; row.push({ t, w });
  });
  if (row.length) rows.push({ row, rowW });
  let cy = y + 70;
  for (const r of rows) {
    let x = (CARD_W - r.rowW) / 2;
    for (const { t, w } of r.row) {
      g.fillStyle = INK.chip;
      g.beginPath();
      if (g.roundRect) g.roundRect(x, cy, w, h, h / 2); else g.rect(x, cy, w, h);
      g.fill();
      g.fillStyle = INK.text;
      g.fillText(t, x + w / 2, cy + 55);
      x += w + gap;
    }
    cy += h + gap;
  }

  // Wordmark + domain.
  g.font = '700 84px "Cormorant Garamond", serif';
  g.textAlign = 'left';
  const trueW = g.measureText('True').width, hiveW = g.measureText('Hive').width;
  const startX = (CARD_W - trueW - hiveW) / 2;
  g.fillStyle = INK.text; g.fillText('True', startX, L.wordmarkY);
  g.fillStyle = INK.gold; g.fillText('Hive', startX + trueW, L.wordmarkY);
  g.textAlign = 'center';
  g.fillStyle = INK.eyebrow;
  g.font = '500 38px "DM Sans", sans-serif';
  g.fillText('truehive.app', CARD_W / 2, L.domainY);

  return new Promise(resolve => c.toBlob(resolve, 'image/png'));
}

// Screen 11 — optional identity card and invite link. Reached from 10, or
// from 08's "Share my card", in which case Back and Continue return to 09.
export default function ShareScreen({ ctx }) {
  const { fire, headingRef, leaveShare } = ctx;
  const [identity, setIdentity] = useState(null);
  const [interests, setInterests] = useState([]);
  const [firstName, setFirstName] = useState('');
  const [showName, setShowName] = useState(false);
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
      .then(d => { setIdentity({ primary: d.primary, secondary: d.secondary ?? null }); setInterests((d.interests ?? []).slice(0, 3)); })
      .catch(() => {});
    api.get('/api/app-onboarding/summary').then(d => setFirstName(d.firstName ?? '')).catch(() => {});
    api.get('/api/invites/me').then(setInvites).catch(() => setInvites({}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sec = identity ? secondaryParts(identity.secondary) : null;
  const primaryName = identity ? identityName(identity.primary) : '';
  const secondaryLine = sec ? `with ${sec.article} ${sec.name} side` : '';
  const chips = interests.map(interestLabel);

  async function shareCard(layout = CARD_SIZES.story) {
    if (!identity) return;
    setBusy(true);
    setStatus('');
    setSizesOpen(false);
    const size = layout.label;
    const fileName = layout === CARD_SIZES.story ? 'truehive-identity.png' : `truehive-identity-${size}.png`;
    try {
      const blob = await renderCard({ primary: primaryName, secondary: secondaryLine, firstName: showName ? firstName : '', chips }, layout);
      if (!blob) throw new Error('render failed');
      fire('identity_card_created', { size });
      const file = new File([blob], fileName, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'My TrueHive identity' });
          fire('identity_card_shared', { method: 'share', size });
          fire('content_shared', { method: 'share' });
        } catch (e) {
          if (e?.name !== 'AbortError') throw e;
        }
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = fileName;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        fire('identity_card_shared', { method: 'download', size });
        fire('content_shared', { method: 'download' });
        setStatus('Card downloaded.');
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

        <div className="onb-idcard" role="img"
          aria-label={identity ? `Your identity card: ${primaryName}${secondaryLine ? `, ${secondaryLine}` : ''}` : 'Your identity card'}>
          <span className="onb-idcard-logo"><TrueHiveMark size={30} tone="dark" alt="" /></span>
          <p className="onb-idcard-eyebrow">My TrueHive identity</p>
          <p className="onb-idcard-primary">{primaryName || ' '}</p>
          {secondaryLine && <p className="onb-idcard-secondary">{secondaryLine}</p>}
          {showName && firstName && <p className="onb-idcard-name">{firstName}</p>}
          {chips.length > 0 && (
            <ul className="onb-idcard-chips">{chips.map(c => <li key={c}>{c}</li>)}</ul>
          )}
          <div className="onb-idcard-foot">
            <TrueHiveWordmark variant="dark" className="onb-idcard-wordmark" />
            <span>truehive.app</span>
          </div>
        </div>

        <label className="onb-share-switch">
          <input type="checkbox" role="switch" className="onb-switch-input" checked={showName} onChange={e => setShowName(e.target.checked)} />
          <span className="onb-switch" aria-hidden="true"><span className="onb-switch-knob" /></span>
          <span>Show my first name on the card</span>
        </label>

        <div className="onb-share-actions">
          <button type="button" className="onb-primary-btn onb-share-btn" onClick={() => shareCard()} disabled={busy || !identity}>
            <ShareIcon /> Share card
          </button>
          <button type="button" className="onb-secondary-btn onb-share-btn" onClick={copyLink}>Copy invite link</button>
        </div>
        <div className="onb-sizes">
          <button type="button" className="onb-sizes-toggle" aria-expanded={sizesOpen} aria-controls="onb-sizes-menu"
            onClick={() => setSizesOpen(o => !o)} disabled={!identity}>
            More sizes
          </button>
          {sizesOpen && (
            <ul className="onb-sizes-menu" id="onb-sizes-menu" ref={sizesMenuRef}>
              <li>
                <button type="button" className="onb-sizes-option" onClick={() => shareCard(CARD_SIZES.feed)} disabled={busy}>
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
