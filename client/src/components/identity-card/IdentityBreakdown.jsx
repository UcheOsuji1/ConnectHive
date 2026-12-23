// Prompt 119: the "Who you are" paragraph and the six sides, written by the
// server from the person's own answers (GET /api/app-onboarding/card).
// Used on screen 08 and in the profile card sheet.
export default function IdentityBreakdown({ card, animate = false, delay = 0, idPrefix = 'idc' }) {
  if (!card) return null;
  const rise = step => (animate ? { className: 'onb-rise', style: { animationDelay: `${delay + step}s` } } : {});
  return (
    <>
      <p id={`${idPrefix}-who`} {...withClass(rise(0), 'idc-eyebrow')}>Who you are</p>
      <p aria-labelledby={`${idPrefix}-who`} {...withClass(rise(0.1), 'idc-paragraph')}>{card.paragraph}</p>
      {card.sides?.length === 6 && (
        <>
          <p id={`${idPrefix}-sides`} {...withClass(rise(0.35), 'idc-eyebrow idc-eyebrow-gap')}>Your six sides · from your answers</p>
          <ul aria-labelledby={`${idPrefix}-sides`} {...withClass(rise(0.4), 'idc-sides')}>
            {card.sides.map((s, i) => (
              <li key={s.id} className="idc-side-row">
                <span className="idc-side-head">
                  <span>{s.label}</span>
                  {s.top && <span className="idc-side-top">Top</span>}
                </span>
                <span className="idc-track" role="img" aria-label={`${s.label}: ${Math.round(s.value * 100)} percent of your strongest side`}>
                  <span
                    className={`idc-fill${animate ? ' is-growing' : ''}`}
                    style={{ width: `${Math.round(s.value * 100)}%`, ...(animate ? { animationDelay: `${delay + 0.5 + i * 0.08}s` } : {}) }}
                  />
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function withClass(props, cls) {
  return { ...props, className: [cls, props.className].filter(Boolean).join(' ') };
}
