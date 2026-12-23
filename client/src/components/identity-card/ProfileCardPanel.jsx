import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { identityName, secondaryParts } from '../../pages/onboarding/identity.js';
import IdentitySheet from '../onboarding/IdentitySheet.jsx';
import IdentityCard from './IdentityCard.jsx';
import IdentityBreakdown from './IdentityBreakdown.jsx';
import { TurnIcon, useCardWidth } from './cardUi.jsx';
import { SHARE_SIZES, renderShareImage, shareOrDownload } from './renderShareImage.js';
import '../../styles/app-onboarding.css';
import '../../styles/identity-card.css';

// Prompt 119: "Your TrueHive card" on the signed-in person's own profile
// (ProfilePage never renders anyone else, so nothing here is public). It
// replaces the Prompt 112 Universe panel. Hidden when no identity was ever
// revealed. The card here never uses the life-chapter answer: screen 03
// promises it is never shown on a profile.
export default function ProfileCardPanel() {
  const [card, setCard] = useState(null);
  const [open, setOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const openerRef = useRef(null);

  function load() {
    return api.get('/api/app-onboarding/card')
      .then(d => setCard(d?.card ?? null))
      .catch(() => setCard(null));
  }
  useEffect(() => { load(); }, []);

  if (!card) return null;
  const sec = secondaryParts(card.secondary);

  function close() {
    setOpen(false);
    requestAnimationFrame(() => openerRef.current?.focus());
  }

  return (
    <section className="idc-profile" aria-labelledby="idc-profile-title">
      <button type="button" className="idc-profile-thumb" onClick={() => setOpen(true)} aria-label="Open your TrueHive card">
        <IdentityCard card={card} width={96} />
      </button>
      <div className="idc-profile-text">
        <p className="idc-eyebrow" id="idc-profile-title">Your TrueHive card · No. {card.numeral}</p>
        <p className="idc-profile-name">{identityName(card.primary)}</p>
        {sec && <p className="idc-profile-second">with {sec.article} {sec.name} side</p>}
        <div className="idc-profile-actions">
          <button type="button" ref={openerRef} className="idc-profile-open" onClick={() => setOpen(true)}>Open my card</button>
          <button type="button" className="idc-profile-change" onClick={() => setSheetOpen(true)}>Change</button>
        </div>
      </div>

      {open && <CardDialog card={card} onClose={close} />}
      {sheetOpen && (
        <IdentitySheet
          current={{ primary: card.primary, secondary: card.secondary }}
          onClose={() => setSheetOpen(false)}
          onSaved={() => { setSheetOpen(false); load(); }}
        />
      )}
    </section>
  );
}

function CardDialog({ card, onClose }) {
  const [flipped, setFlipped] = useState(false);
  const [showPersonal, setShowPersonal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const closeRef = useRef(null);
  const width = useCardWidth({ desktopMax: 360, mobileMax: 280, desktopReserve: 200 });

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  async function share() {
    setBusy(true);
    setStatus('');
    try {
      const blob = await renderShareImage(card, SHARE_SIZES.story, { showPersonal });
      if (!blob) throw new Error('render failed');
      const method = await shareOrDownload(blob, 'truehive-card.png');
      if (method === 'download') setStatus('Card downloaded.');
    } catch {
      setStatus('That didn’t work. Try again.');
    }
    setBusy(false);
  }

  return (
    <div className="idc-modal-backdrop" onClick={onClose}>
      <div className="idc-modal" role="dialog" aria-modal="true" aria-labelledby="idc-modal-title" onClick={e => e.stopPropagation()}>
        <div className="idc-modal-head">
          <p className="idc-modal-title" id="idc-modal-title">Your TrueHive card</p>
          <button type="button" ref={closeRef} className="onb-text-link" onClick={onClose}>Close</button>
        </div>
        <div className="idc-modal-body">
          <div className="idc-modal-card">
            <IdentityCard card={card} width={width} flipped={flipped} onFlip={() => setFlipped(f => !f)} showPersonal />
            <button type="button" className="idc-turn" onClick={() => setFlipped(f => !f)} aria-pressed={flipped}>
              <TurnIcon /> {flipped ? 'See the front' : 'Turn it over'}
            </button>
          </div>
          <div className="idc-modal-text">
            <p className="idc-modal-type">{identityName(card.primary)}</p>
            <IdentityBreakdown card={card} idPrefix="idc-modal" />
            <label className="onb-share-switch idc-modal-switch">
              <input type="checkbox" role="switch" className="onb-switch-input" checked={showPersonal} onChange={e => setShowPersonal(e.target.checked)} />
              <span className="onb-switch" aria-hidden="true"><span className="onb-switch-knob" /></span>
              <span>Show my first name and area when I share</span>
            </label>
            <button type="button" className="onb-primary-btn idc-modal-share" onClick={share} disabled={busy}>
              {busy ? 'Making your card…' : 'Share my card'}
            </button>
            <p className="onb-share-status" role="status" aria-live="polite">{status}</p>
            <p className="idc-note">Only you can see this. Your card never shows your age, exact location or private answers.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
