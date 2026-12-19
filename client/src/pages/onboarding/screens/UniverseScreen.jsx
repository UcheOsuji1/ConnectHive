import { useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api.js';
import Universe from '../../../components/onboarding/Universe.jsx';
import { CheckIcon, ShareIcon } from '../../../components/onboarding/icons.jsx';
import { IDENTITIES, identityName, secondaryParts, identityDescription } from '../identity.js';
import { interestLabel } from '../labels.js';

// Screen 08 — the Universe reveal and identity (Appendix D). The identity is
// computed server-side (POST /identity); "Change it" saves the person's own
// pick through PUT /identity, after which it is never rescored.
export default function UniverseScreen({ ctx }) {
  const { purposes, fire, advance, headingRef, openShareFromUniverse } = ctx;
  const explore = purposes.length === 0 || purposes.includes('explore');
  const [identity, setIdentity] = useState(null);
  const [interests, setInterests] = useState([]);
  const [failed, setFailed] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const revealedRef = useRef(false);

  useEffect(() => {
    let alive = true;
    fire('universe_viewed');
    api.post('/api/app-onboarding/identity', {})
      .then(data => {
        if (!alive) return;
        setIdentity({ primary: data.primary, secondary: data.secondary ?? null });
        setInterests(Array.isArray(data.interests) ? data.interests.slice(0, 3) : []);
      })
      .catch(err => {
        if (!alive) return;
        setFailed(true);
        fire('onboarding_error', { code: err?.status ?? 'network' });
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!identity || revealedRef.current) return;
    revealedRef.current = true;
    fire('identity_revealed', { identity_primary: identity.primary, identity_secondary: identity.secondary });
    fire('magic_moment_viewed');
  }, [identity, fire]);

  function openSheet() {
    fire('universe_interacted');
    setSheetOpen(true);
  }

  async function handleContinue() {
    fire('screen_completed');
    await advance();
  }

  async function handleShare() {
    fire('screen_completed');
    await openShareFromUniverse();
  }

  const sec = identity ? secondaryParts(identity.secondary) : null;

  const textBlock = (
    <div className="onb-uni-text">
      <p className="onb-eyebrow onb-rise" style={{ animationDelay: '2.3s' }}>Meet your next chapter</p>
      <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-uni-h1 onb-rise" style={{ outline: 'none', animationDelay: '2.5s' }}>
        {identity ? identityName(identity.primary) : failed ? 'Your Universe' : ' '}
      </h1>
      {sec && (
        <p className="onb-uni-secondary onb-rise" style={{ animationDelay: '2.7s' }}>
          with {sec.article} <strong>{sec.name}</strong> side
        </p>
      )}
      {identity && (
        <p className="onb-uni-desc onb-rise" style={{ animationDelay: '2.9s' }}>
          {identityDescription(identity.primary, identity.secondary)}
        </p>
      )}
      {interests.length > 0 && (
        <ul className="onb-uni-chips onb-rise" style={{ animationDelay: '3.1s' }} aria-label="Your interests">
          {interests.map(i => <li key={i} className="onb-uni-chip">{interestLabel(i)}</li>)}
        </ul>
      )}
      {identity && (
        <button type="button" className="onb-uni-change onb-rise" style={{ animationDelay: '3.2s' }} onClick={openSheet}>
          Not quite you? Change it
        </button>
      )}
    </div>
  );

  return (
    <div className="onb-content onb-content-desktop-split">
      <div className="onb-screen onb-uni-screen">
        <div className="onb-uni-split">
          <div className="onb-uni-visual">
            <Universe lit={explore ? [] : purposes} size="large" labels animate soft={explore} />
          </div>
          <div className="onb-uni-right">
            {textBlock}
            <div className="onb-uni-actions-desktop onb-rise" style={{ animationDelay: '3.3s' }}>
              <button type="button" className="onb-primary-btn" onClick={handleContinue}>See Hives picked for you</button>
              <button type="button" className="onb-secondary-btn" onClick={handleShare}><ShareIcon /> Share my card</button>
            </div>
          </div>
        </div>
      </div>
      <div className="onb-sticky-actions onb-uni-actions-mobile onb-rise" style={{ animationDelay: '3.3s' }}>
        <button type="button" className="onb-primary-btn" onClick={handleContinue}>See Hives picked for you</button>
        <button type="button" className="onb-secondary-btn onb-uni-share-btn" onClick={handleShare}><ShareIcon /> Share my card</button>
      </div>

      {sheetOpen && identity && (
        <IdentitySheet
          current={identity}
          onClose={() => setSheetOpen(false)}
          onSaved={next => { setIdentity(next); setSheetOpen(false); }}
        />
      )}
    </div>
  );
}

function IdentitySheet({ current, onClose, onSaved }) {
  const [primary, setPrimary] = useState(current.primary);
  const [secondary, setSecondary] = useState(current.secondary);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  function pickPrimary(id) {
    setPrimary(id);
    if (secondary === id) setSecondary(null);
  }

  async function save() {
    setSaving(true);
    setError('');
    try {
      const data = await api.put('/api/app-onboarding/identity', {
        primary, secondary: secondary === primary ? null : secondary,
      });
      onSaved({ primary: data.primary, secondary: data.secondary ?? null });
    } catch (err) {
      setError(err?.data?.error || 'That didn’t save. Try again.');
      setSaving(false);
    }
  }

  return (
    <div className="onb-sheet-backdrop" onClick={onClose}>
      <div className="onb-sheet" role="dialog" aria-modal="true" aria-labelledby="onb-id-sheet-title" onClick={e => e.stopPropagation()}>
        <div className="onb-sheet-head">
          <p className="onb-sheet-title" id="onb-id-sheet-title">Choose your identity</p>
          <button type="button" className="onb-text-link" onClick={onClose} autoFocus>Cancel</button>
        </div>
        <div className="onb-sheet-body">
          <section className="onb-sheet-section" aria-labelledby="onb-id-main">
            <p className="onb-sheet-cat" id="onb-id-main">Your main side</p>
            <div className="onb-id-list" role="radiogroup" aria-labelledby="onb-id-main">
              {IDENTITIES.map(i => (
                <IdentityRow key={i.id} identity={i} selected={primary === i.id} onPick={() => pickPrimary(i.id)} />
              ))}
            </div>
          </section>
          <section className="onb-sheet-section" aria-labelledby="onb-id-second">
            <p className="onb-sheet-cat" id="onb-id-second">A second side (optional)</p>
            <div className="onb-id-list" role="radiogroup" aria-labelledby="onb-id-second">
              <IdentityRow identity={{ id: null, name: 'No second side', phrase: 'Keep it to one' }} selected={!secondary} onPick={() => setSecondary(null)} />
              {IDENTITIES.filter(i => i.id !== primary).map(i => (
                <IdentityRow key={i.id} identity={i} selected={secondary === i.id} onPick={() => setSecondary(i.id)} />
              ))}
            </div>
          </section>
          {error && <p className="onb-field-error" role="alert">{error}</p>}
          <button type="button" className="onb-primary-btn onb-id-save" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}

function IdentityRow({ identity, selected, onPick }) {
  return (
    <button type="button" role="radio" aria-checked={selected} className={`onb-id-row${selected ? ' is-selected' : ''}`} onClick={onPick}>
      <span className="onb-id-ring" aria-hidden="true">{selected && <CheckIcon size={12} />}</span>
      <span className="onb-id-text">
        <span className="onb-id-name">{identity.name}</span>
        <span className="onb-id-phrase">{identity.phrase}</span>
      </span>
    </button>
  );
}
