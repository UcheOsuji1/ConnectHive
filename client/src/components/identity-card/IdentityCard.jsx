import { identityName, secondaryParts } from '../../pages/onboarding/identity.js';
import { hexPoints, pointsAttr, sigilPoints, qrPath, initialOf } from './cardGeometry.js';
import '../../styles/identity-card.css';

// Prompt 119: the TrueHive card. The front reads like a personal brand card
// (name, type, side, four lines from the person's own picks, sigil, invite
// QR); the back is the art for their type. Everything inside is laid out on a
// 400 x 700 design grid and scaled by `width`, so one component serves
// screen 08, screen 11 and the profile.
//
// `showPersonal` controls the first name and the area. Off, the front leads
// with the type instead of a name, and "Meets" drops the area: that is the
// default on the share screen, where the card can leave TrueHive.
export default function IdentityCard({
  card, width = 400, flipped = false, onFlip, showPersonal = true, deal = false, float = false, className = '',
}) {
  if (!card) return null;
  const typeName = identityName(card.primary);
  const sec = secondaryParts(card.secondary);
  const sideLine = sec ? `with ${sec.article} ${sec.name} side` : '';
  const named = showPersonal && Boolean(card.firstName);
  const monogram = named ? initialOf(card.firstName) : card.numeral;
  const label = `${named ? `${card.firstName}, ` : ''}${typeName}${sideLine ? `, ${sideLine}` : ''}. Card ${card.numeral}.`;

  return (
    <div className={`idc${float ? ' idc-floating' : ''} ${className}`} style={{ '--idc-w': `${width}px` }}>
      <div className="idc-tilt">
        <div className={`idc-deal${deal ? ' is-dealing' : ''}`}>
          <div
            className={`idc-flipper${flipped ? ' is-flipped' : ''}${onFlip ? ' is-interactive' : ''}`}
            onClick={onFlip}
            role="group"
            aria-roledescription="card"
            aria-label={label}
          >
            <div className="idc-face idc-front" aria-hidden={flipped}>
              <Frame />
              <div className="idc-top">
                <span className="idc-brand">TRUEHIVE</span>
                <span className="idc-no">No. {card.numeral}</span>
              </div>
              <div className="idc-mono" aria-hidden="true">
                <svg viewBox="0 0 92 92">
                  <polygon className="idc-mono-outer" points={pointsAttr(hexPoints(46, 46, 44))} />
                  <polygon className="idc-mono-inner" points={pointsAttr(hexPoints(46, 46, 38))} />
                </svg>
                <span className={named ? '' : 'idc-mono-numeral'}>{monogram}</span>
              </div>
              {named ? (
                <>
                  <p className="idc-name">{card.firstName}</p>
                  <p className="idc-title">{typeName.toUpperCase()}</p>
                  {sideLine && <p className="idc-side">{sideLine}</p>}
                </>
              ) : (
                <>
                  <p className="idc-typename">{typeName}</p>
                  {sideLine && <p className="idc-side idc-side-anon">{sideLine}</p>}
                </>
              )}
              <div className="idc-rule" aria-hidden="true"><i /><b /><i /></div>
              <dl className="idc-rows">
                {card.rows.map(r => (
                  <div className="idc-row" key={r.key}>
                    <dt>{r.label}</dt>
                    <dd>{[...r.items, ...(r.key === 'meets' && showPersonal && card.area ? [card.area] : [])].join(' · ')}</dd>
                  </div>
                ))}
              </dl>
              <div className="idc-bottom">
                <span className="idc-sigil" aria-hidden="true"><Sigil sides={card.sides} /></span>
                <span className="idc-url">
                  <b>truehive.app</b>
                  <small>{card.qr ? 'Scan to find your people' : 'Find your people'}</small>
                </span>
                {card.qr && (
                  <span className="idc-qr" aria-hidden="true">
                    <svg viewBox={`0 0 ${card.qr.size} ${card.qr.size}`} shapeRendering="crispEdges"><path d={qrPath(card.qr)} /></svg>
                  </span>
                )}
              </div>
              <span className="idc-sheen" aria-hidden="true" />
            </div>

            <div className="idc-face idc-back" aria-hidden={!flipped}>
              <Frame />
              <div className="idc-band">
                <span className="idc-num">{card.numeral}</span>
                <span className="idc-brand">TRUEHIVE</span>
                <span className="idc-num">{card.numeral}</span>
              </div>
              <div className="idc-art">
                <img src={card.art} alt={`Art for ${typeName}`} loading="lazy" decoding="async" draggable="false" />
              </div>
              <div className="idc-plate">
                <p className="idc-plate-name">{typeName.toUpperCase()}</p>
                <p className="idc-plate-no">Card {card.numeral} of IX</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Frame() {
  return (
    <>
      <span className="idc-frame" aria-hidden="true" />
      <span className="idc-frame2" aria-hidden="true" />
      {['tl', 'tr', 'bl', 'br'].map(pos => (
        <svg key={pos} className={`idc-corner idc-corner-${pos}`} viewBox="0 0 34 34" aria-hidden="true">
          <path d="M2 32 V2 H32" strokeWidth="1.4" />
          <path d="M7 32 V7 H32" strokeWidth="0.8" />
          <path d="M12 22 V12 H22" strokeWidth="0.8" />
        </svg>
      ))}
    </>
  );
}

export function Sigil({ sides, size = 44 }) {
  const c = size / 2, r = size / 2 - 3;
  const shape = sigilPoints(sides, c, c, r);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="idc-sigil-svg">
      {[1, 0.66, 0.33].map(f => <polygon key={f} className="idc-sigil-ring" points={pointsAttr(hexPoints(c, c, r * f))} />)}
      {shape
        ? <polygon className="idc-sigil-shape" points={pointsAttr(shape)} />
        : <circle className="idc-sigil-dot" cx={c} cy={c} r="2.5" />}
    </svg>
  );
}
