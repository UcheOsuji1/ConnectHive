import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api.js';
import Universe from '../../../components/onboarding/Universe.jsx';
import { ShareIcon } from '../../../components/onboarding/icons.jsx';
import IdentitySheet from '../../../components/onboarding/IdentitySheet.jsx';
import IdentityCard from '../../../components/identity-card/IdentityCard.jsx';
import IdentityBreakdown from '../../../components/identity-card/IdentityBreakdown.jsx';
import { TurnIcon, useCardWidth } from '../../../components/identity-card/cardUi.jsx';
import { identityName, secondaryParts } from '../identity.js';

// Screen 08: the TrueHive card (Prompt 119). The identity is still computed
// server-side (POST /identity, Appendix D); GET /card?context=onboarding then
// builds the card and the "Who you are" paragraph from the person's answers.
// The card is dealt in, lands on its front (a personal brand card) and turns
// over to the art for the type. "Change it" saves the person's own pick
// through PUT /identity, after which it is never rescored.
export default function UniverseScreen({ ctx }) {
  const { purposes, fire, advance, headingRef, openShareFromUniverse } = ctx;
  const explore = purposes.length === 0 || purposes.includes('explore');
  const [identity, setIdentity] = useState(null);
  // undefined while loading, null when there is no card to show.
  const [card, setCard] = useState(undefined);
  const [failed, setFailed] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const revealedRef = useRef(false);
  const cardWidth = useCardWidth({ desktopMax: 400, mobileMax: 300 });

  const loadCard = useCallback(() => api.get('/api/app-onboarding/card?context=onboarding')
    .then(d => setCard(d.card ?? null))
    .catch(err => {
      setCard(null);
      fire('onboarding_error', { code: err?.status ?? 'network' });
    }), [fire]);

  useEffect(() => {
    let alive = true;
    fire('universe_viewed');
    api.post('/api/app-onboarding/identity', {})
      .then(data => {
        if (!alive) return null;
        setIdentity({ primary: data.primary, secondary: data.secondary ?? null });
        return loadCard();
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

  function flip() {
    setFlipped(f => !f);
    fire('identity_card_flipped', { side: flipped ? 'front' : 'back' });
  }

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
  const typeName = identity ? identityName(identity.primary) : '';

  return (
    <div className="onb-content onb-content-desktop-split">
      <div className="onb-screen onb-uni-screen">
        <div className="idc-screen">
          <div className="idc-screen-card">
            {card ? (
              <>
                <IdentityCard card={card} width={cardWidth} flipped={flipped} onFlip={flip} deal float />
                <button type="button" className="idc-turn onb-rise" style={{ animationDelay: '2.1s' }} onClick={flip} aria-pressed={flipped}>
                  <TurnIcon /> {flipped ? 'See the front' : 'Turn it over'}
                </button>
              </>
            ) : failed || card === null ? (
              <Universe lit={explore ? [] : purposes} size="large" labels animate soft={explore} />
            ) : (
              <div className="idc-placeholder" style={{ '--idc-w': `${cardWidth}px` }} aria-hidden="true" />
            )}
          </div>

          <div className="idc-screen-text">
            <p className="onb-eyebrow onb-rise" style={{ animationDelay: '1.6s' }}>
              {card ? `Your TrueHive card · No. ${card.numeral}` : 'Your TrueHive card'}
            </p>
            <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-uni-h1 onb-rise" style={{ outline: 'none', animationDelay: '1.7s' }}>
              {typeName || (failed ? 'Your Universe' : ' ')}
            </h1>
            {sec && (
              <p className="onb-uni-secondary onb-rise" style={{ animationDelay: '1.8s' }}>
                with {sec.article} <strong>{sec.name}</strong> side
              </p>
            )}
            {card && (
              <div className="idc-screen-breakdown">
                <IdentityBreakdown card={card} animate delay={2.0} idPrefix="onb-idc" />
                <p className="idc-note onb-rise" style={{ animationDelay: '2.7s' }}>
                  The front is your card. Turn it over for your art. Private answers never go on it.
                </p>
              </div>
            )}
            <div className="onb-uni-actions-desktop onb-rise" style={{ animationDelay: '2.8s' }}>
              <button type="button" className="onb-primary-btn" onClick={handleContinue}>See Hives picked for you</button>
              <button type="button" className="onb-secondary-btn" onClick={handleShare}><ShareIcon /> Share my card</button>
            </div>
            {identity && (
              <button type="button" className="onb-uni-change onb-rise" style={{ animationDelay: '2.9s' }} onClick={openSheet}>
                Not quite you? Change it
              </button>
            )}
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
          onSaved={next => { setIdentity(next); setSheetOpen(false); setFlipped(false); loadCard(); }}
        />
      )}
    </div>
  );
}
