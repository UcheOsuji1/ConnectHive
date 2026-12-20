import { useEffect, useRef, useState } from 'react';

function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Format 3: a big number counting up to `figure` over ~1s (instant with
// reduced motion — the accessible label always carries the final value, so
// screen readers never hear the count). When there's no figure (the
// career.stat text-only variant), skip the number/bar and render the
// caption large instead. `verified: false` only ever reaches this component
// in preview (selectStory gates it) — the draft badge is unconditional here
// so the component stays correct even if that gate ever changes.
export default function StatisticStory({ figure, caption, sourceName, sourceYear, sourceUrl, verified, onSourceOpened }) {
  const [display, setDisplay] = useState(figure == null || prefersReducedMotion() ? figure ?? 0 : 0);
  const startedRef = useRef(false);

  useEffect(() => {
    if (figure == null || prefersReducedMotion() || startedRef.current) return;
    startedRef.current = true;
    const start = performance.now();
    const duration = 1000;
    let frame;
    function tick(now) {
      const t = Math.min((now - start) / duration, 1);
      setDisplay(Math.round(figure * t));
      if (t < 1) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [figure]);

  return (
    <div className="onb-story-visual onb-statistic">
      {verified === false && <span className="onb-statistic-draft">Draft · verify source before launch</span>}
      {figure != null ? (
        <>
          <p className="onb-statistic-figure" aria-label={`${figure} percent`}>{display}%</p>
          <div className="onb-statistic-bar"><div className="onb-statistic-bar-fill" style={{ width: `${Math.min(display, 100)}%` }} /></div>
        </>
      ) : (
        <p className="onb-statistic-caption-large">{caption}</p>
      )}
      {figure != null && <p className="onb-statistic-caption">{caption}</p>}
      <p className="onb-statistic-source">
        {sourceUrl ? (
          <a href={sourceUrl} target="_blank" rel="noreferrer" onClick={onSourceOpened}>
            {sourceName}, {sourceYear} · View source
          </a>
        ) : (
          <>{sourceName}, {sourceYear}</>
        )}
      </p>
    </div>
  );
}
