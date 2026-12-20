import { useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api.js';
import Universe from '../../../components/onboarding/Universe.jsx';
import { ShareIcon } from '../../../components/onboarding/icons.jsx';
import IdentitySheet from '../../../components/onboarding/IdentitySheet.jsx';
import { identityName, secondaryParts, identityDescription } from '../identity.js';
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
      <p className="onb-eyebrow onb-rise" style={{ animationDelay: '2.6s' }}>Meet your next chapter</p>
      <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-uni-h1 onb-rise" style={{ outline: 'none', animationDelay: '2.6s' }}>
        {identity ? identityName(identity.primary) : failed ? 'Your Universe' : ' '}
      </h1>
      {sec && (
        <p className="onb-uni-secondary onb-rise" style={{ animationDelay: '2.6s' }}>
          with {sec.article} <strong>{sec.name}</strong> side
        </p>
      )}
      {identity && (
        <p className="onb-uni-desc onb-rise" style={{ animationDelay: '2.6s' }}>
          {identityDescription(identity.primary, identity.secondary)}
        </p>
      )}
      {interests.length > 0 && (
        <ul className="onb-uni-chips onb-rise" style={{ animationDelay: '3.3s' }} aria-label="Your interests">
          {interests.map(i => <li key={i} className="onb-uni-chip">{interestLabel(i)}</li>)}
        </ul>
      )}
      {identity && (
        <button type="button" className="onb-uni-change onb-rise" style={{ animationDelay: '3.3s' }} onClick={openSheet}>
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
            <div className="onb-uni-actions-desktop onb-rise" style={{ animationDelay: '0.4s' }}>
              <button type="button" className="onb-primary-btn" onClick={handleContinue}>See Hives picked for you</button>
              <button type="button" className="onb-secondary-btn" onClick={handleShare}><ShareIcon /> Share my card</button>
            </div>
          </div>
        </div>
      </div>
      <div className="onb-sticky-actions onb-uni-actions-mobile onb-rise" style={{ animationDelay: '0.4s' }}>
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

