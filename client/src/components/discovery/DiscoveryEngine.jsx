import { useEffect, useRef, useState } from 'react';
import TrueHiveMark from '../TrueHiveMark.jsx';
import {
  CHAPTERS, REVEAL_INDEX, categoryCopy, chapterAt, revealRemaining, answersFeedScoring,
} from '../../lib/discoveryEngine.js';
import '../../styles/discovery-engine.css';

// TrueHive Discovery Engine — the presentation layer for Hive Discovery's
// search. It never runs or delays the search itself: HiveDiscoveryPage owns
// the request (runMatching) and passes its lifecycle `phase` in. This
// component only decides what to show and when the branded reveal is over
// (onDeliver). See lib/discoveryEngine.js for the truthfulness rules.

const NODE_ANGLES = [-90, -30, 30, 90, 150, 210];
const C = 130;            // SVG centre
const ORBIT_R = 98;

function hexPoints(r) {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 180) * (60 * i - 30);
    return `${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`;
  }).join(' ');
}
const NODE_HEX = hexPoints(9);

function nodeTransform(i, layout) {
  if (layout === 'ranked') {
    // Abstract ranked composition: a tidy descending row under the emblem.
    // Pure decoration — sizes are a fixed sequence, not anyone's score.
    const x = C - 75 + i * 30;
    const s = 1.25 - i * 0.1;
    return `translate(${x}px, 214px) scale(${s.toFixed(2)})`;
  }
  const a = (Math.PI / 180) * NODE_ANGLES[i];
  return `translate(${(C + ORBIT_R * Math.cos(a)).toFixed(1)}px, ${(C + ORBIT_R * Math.sin(a)).toFixed(1)}px)`;
}

function Emblem({ chapter, phase }) {
  const ready = phase === 'results_ready' || phase === 'empty_ready';
  const layout = chapter === 4 ? 'ranked' : 'orbit';
  return (
    <div className={`de-emblem de-ch-${CHAPTERS[chapter].id}${ready ? ' de-emblem--ready' : ''}`} aria-hidden="true">
      <svg className="de-emblem-svg" viewBox="0 0 260 260" focusable="false">
        <defs>
          <radialGradient id="de-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--th-highlight)" stopOpacity="0.32" />
            <stop offset="60%" stopColor="var(--th-highlight)" stopOpacity="0.08" />
            <stop offset="100%" stopColor="var(--th-highlight)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle className="de-glow" cx={C} cy={C} r="128" fill="url(#de-glow)" />
        <circle className="de-ring de-ring-outer" cx={C} cy={C} r="124" />
        <circle className="de-ring de-ring-mid" cx={C} cy={C} r="112" />
        <circle className="de-ring de-ring-inner" cx={C} cy={C} r="72" />
        {/* Radar pulses (Discovery chapter) */}
        <circle className="de-radar de-radar-1" cx={C} cy={C} r="72" />
        <circle className="de-radar de-radar-2" cx={C} cy={C} r="72" />
        {/* Indeterminate scan arc — rotates, never fills like a progress bar */}
        <circle className="de-scan" cx={C} cy={C} r={ORBIT_R} pathLength="100" />
        {/* Complete ring — drawn only in the reveal chapter */}
        <circle className="de-complete" cx={C} cy={C} r={ORBIT_R} pathLength="100" />
        {/* Fine connecting lines (Interests chapter) */}
        <g className="de-links">
          {NODE_ANGLES.map((deg, i) => {
            const a = (Math.PI / 180) * deg;
            return (
              <line key={i} pathLength="100" style={{ '--i': i }}
                x1={(C + 56 * Math.cos(a)).toFixed(1)} y1={(C + 56 * Math.sin(a)).toFixed(1)}
                x2={(C + (ORBIT_R - 12) * Math.cos(a)).toFixed(1)} y2={(C + (ORBIT_R - 12) * Math.sin(a)).toFixed(1)} />
            );
          })}
        </g>
        {/* Honeycomb nodes — decorative, never a count */}
        <g className="de-nodes">
          {NODE_ANGLES.map((_, i) => (
            <g key={i} className="de-node" style={{ transform: nodeTransform(i, layout), '--i': i }}>
              <polygon points={NODE_HEX} />
            </g>
          ))}
        </g>
      </svg>
      <div className="de-mark-wrap">
        <TrueHiveMark size={104} className="de-mark" />
      </div>
    </div>
  );
}

const BG_HEXES = [
  { left: '6%',  top: '14%', size: 54, d: 0 },
  { left: '2%',  top: '52%', size: 36, d: 1 },
  { left: '13%', top: '78%', size: 46, d: 2 },
  { left: '86%', top: '9%',  size: 60, d: 3 },
  { left: '91%', top: '40%', size: 40, d: 4 },
  { left: '82%', top: '72%', size: 44, d: 5 },
  { left: '72%', top: '90%', size: 30, d: 6 },
];
function DriftingHexes() {
  return (
    <div className="de-bg" aria-hidden="true">
      {BG_HEXES.map(h => (
        <svg key={h.d} className="de-bg-hex" style={{ left: h.left, top: h.top, width: h.size, height: h.size, '--d': h.d }}
          viewBox="-30 -30 60 60" focusable="false">
          <polygon points={hexPoints(28)} />
        </svg>
      ))}
    </div>
  );
}

function ChapterBody({ chapter, category, tags, contextLine, hasAges, factors }) {
  const id = CHAPTERS[chapter].id;
  if (id === 'interests') {
    if (!tags.tags.length) return null;
    return (
      <div className="de-body-block">
        <span className="de-body-label">{answersFeedScoring(category) ? 'From your answers' : 'What you’re looking for'}</span>
        <ul className="de-tags">
          {tags.tags.map((t, i) => <li key={t} className="de-tag" style={{ '--i': i }}>{t}</li>)}
          {tags.more > 0 && <li className="de-tag de-tag--more" style={{ '--i': tags.tags.length }}>+{tags.more} more</li>}
        </ul>
      </div>
    );
  }
  if (id === 'discovery' && contextLine) {
    return <p className="de-body-note">{contextLine}</p>;
  }
  if (id === 'compatibility') {
    return (
      <div className="de-body-block">
        <span className="de-body-label">What matters for this search</span>
        <ul className="de-factors">
          {factors.map((f, i) => (
            <li key={f} className="de-factor" style={{ '--i': i }}>
              <svg viewBox="-12 -12 24 24" aria-hidden="true" focusable="false"><polygon points={hexPoints(9)} /></svg>
              {f}
            </li>
          ))}
          <li className="de-factor" style={{ '--i': factors.length }}>
            <svg viewBox="-12 -12 24 24" aria-hidden="true" focusable="false"><polygon points={hexPoints(9)} /></svg>
            People fit
          </li>
        </ul>
      </div>
    );
  }
  if (id === 'refinement' && hasAges) {
    return <p className="de-body-note">Your age preference adjusts the order — it never hides a Hive.</p>;
  }
  return null;
}

function HowCalculated({ category, factors }) {
  const copy = categoryCopy(category);
  return (
    <details className="de-how">
      <summary>How matches are calculated</summary>
      <div className="de-how-body">
        <p>
          Each Hive gets a <strong>Hive fit</strong> score. It blends how well the Hive’s purpose fits yours
          ({factors.map(f => f.toLowerCase()).join(', ')}) with <strong>people fit</strong>: how your profile
          lines up with each current member’s interests, goals, personality and availability.
        </p>
        {copy.collab && (
          <p>
            Hives that list their roles, industries or project details are scored on those; Hives that haven’t
            added them yet are scored on interests, goals, skills, location and meeting rhythm.
          </p>
        )}
        <p>Results are ranked by Hive fit. The percentage you’ll see on each card is that Hive’s own fit with you.</p>
      </div>
    </details>
  );
}

function Skeletons() {
  return (
    <div className="de-skeletons" aria-hidden="true">
      {[0, 1, 2].map(i => (
        <div key={i} className="de-skel" style={{ '--i': i }}>
          <div className="de-skel-cover" />
          <div className="de-skel-line de-skel-line--title" />
          <div className="de-skel-line" />
          <div className="de-skel-line de-skel-line--short" />
        </div>
      ))}
    </div>
  );
}

/**
 * Props:
 *  phase        'searching' | 'slow' | 'results_ready' | 'empty_ready' | 'error'
 *  startedAt    performance.now() when this request started
 *  pacingMs     optional presentation window for this search (0 = none)
 *  category     category key; contextChips [{key,label}]; tags {tags, more}
 *  resultCount  number of Hives the finished search returned (real data)
 *  errorMessage server-provided message for 4xx errors, else null
 *  reducedMotion boolean
 *  onDeliver()  hand off to the existing result page
 *  onCancel()   cancel this search (returns to the Deep Dive answers)
 *  onRetry()    start a new search with the same answers
 */
export default function DiscoveryEngine({
  phase, startedAt, pacingMs, category, contextChips, tags, contextLine, hasAges,
  resultCount = 0, errorMessage = null, reducedMotion = false, onDeliver, onCancel, onRetry,
}) {
  const copy = categoryCopy(category);
  const [elapsed, setElapsed] = useState(0);
  const deliveredRef = useRef(false);
  const retryRef = useRef(null);
  const done = phase === 'results_ready' || phase === 'empty_ready';

  // Presentation clock — a coarse tick is plenty; chapters change every ~2s.
  useEffect(() => {
    deliveredRef.current = false;
    const tick = () => setElapsed(performance.now() - startedAt);
    tick();
    if (reducedMotion || pacingMs <= 0) return undefined;
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [startedAt, pacingMs, reducedMotion]);

  // Hand-off: once the search is done, let the optional reveal finish, then
  // deliver exactly once. Skip/Continue deliver immediately.
  useEffect(() => {
    if (!done) return undefined;
    const wait = reducedMotion ? 0 : revealRemaining({ phase, elapsed: performance.now() - startedAt, pacingMs });
    const t = setTimeout(() => {
      if (deliveredRef.current) return;
      deliveredRef.current = true;
      onDeliver();
    }, wait);
    return () => clearTimeout(t);
    // elapsed deliberately not a dependency — the timer is set once per phase.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, phase, startedAt, pacingMs, reducedMotion]);

  useEffect(() => { if (phase === 'error') retryRef.current?.focus(); }, [phase]);

  const deliverNow = () => {
    if (deliveredRef.current) return;
    deliveredRef.current = true;
    onDeliver();
  };

  const { index, still } = chapterAt(elapsed, pacingMs || 1, phase);
  const chapter = reducedMotion ? (phase === 'results_ready' ? REVEAL_INDEX : 0) : index;
  const isReveal = phase === 'results_ready' && chapter === REVEAL_INDEX;

  // Headline / status copy — completion copy replaces processing copy the
  // moment the real response arrives (spec §4/§5).
  let headline; let status; let pill;
  if (phase === 'error') {
    headline = 'We couldn’t finish your search';
    status = errorMessage || 'Something went wrong on our side or your connection dropped. Your answers are saved — try again.';
    pill = 'Stopped';
  } else if (isReveal) {
    headline = 'Your next circle awaits.';
    status = `${resultCount} Hive${resultCount === 1 ? '' : 's'} ready for you.`;
    pill = 'Complete';
  } else if (phase === 'results_ready') {
    headline = 'Your search is complete';
    status = `${resultCount} Hive${resultCount === 1 ? '' : 's'} ready for you.`;
    pill = 'Complete';
  } else if (phase === 'empty_ready') {
    headline = 'Your search is complete';
    status = 'Taking you to your next step…';
    pill = 'Complete';
  } else if (phase === 'slow') {
    headline = 'Still searching…';
    status = 'This is taking longer than usual. You can keep waiting, try again, or change your search.';
    pill = 'Still searching';
  } else if (still) {
    headline = 'Still searching…';
    status = 'Your matches will appear as soon as they’re ready.';
    pill = 'Searching';
  } else {
    headline = reducedMotion ? copy.headline : CHAPTERS[chapter].headline;
    status = reducedMotion ? 'Searching now — results appear as soon as they’re ready.' : copy.headline;
    pill = 'Searching';
  }

  // Polite live region: announce meaningful state changes only.
  const announcement = phase === 'error' ? '' // role=alert below carries it
    : phase === 'results_ready' ? `Your search is complete. ${resultCount} Hive${resultCount === 1 ? '' : 's'} found.`
    : phase === 'empty_ready' ? 'Your search is complete.'
    : phase === 'slow' ? 'Still searching. This is taking longer than usual.'
    : `Searching for ${contextChips.find(c => c.key === 'category')?.label ?? ''} Hives.`;

  const factors = copy.factors;
  const busy = phase === 'searching' || phase === 'slow';

  return (
    <section
      className={`de-root de-phase-${phase}${reducedMotion ? ' de-reduced' : ''}${isReveal ? ' de-revealing' : ''}`}
      aria-labelledby="de-headline"
      aria-busy={busy}
    >
      <DriftingHexes />
      <div className="de-stage">
        <Emblem chapter={chapter} phase={phase} />

        <div className="de-eyebrow">
          <span className="de-eyebrow-line" aria-hidden="true" />
          <span>TrueHive matchmaking</span>
          <span className="de-eyebrow-line" aria-hidden="true" />
        </div>

        <h1 id="de-headline" className="de-headline" key={headline}>{headline}</h1>
        <p className="de-status">{status}</p>
        <p className="de-sr" role="status" aria-live="polite">{announcement}</p>
        {phase === 'error' && <p className="de-sr" role="alert">{headline}. {status}</p>}

        {contextChips.length > 0 && (
          <ul className="de-context" aria-label="Your search">
            {contextChips.map(c => <li key={c.key}>{c.label}</li>)}
          </ul>
        )}

        <div className="de-actions">
          {phase === 'results_ready' && (
            <button type="button" className="de-btn de-btn--primary" onClick={deliverNow}>View results now</button>
          )}
          {phase === 'empty_ready' && (
            <button type="button" className="de-btn de-btn--primary" onClick={deliverNow}>Continue</button>
          )}
          {(phase === 'error' || phase === 'slow') && (
            <button type="button" ref={retryRef} className="de-btn de-btn--primary" onClick={onRetry}>Try again</button>
          )}
          {(busy || phase === 'error') && (
            <button type="button" className="de-btn de-btn--ghost" onClick={onCancel}>
              {phase === 'error' ? 'Edit your search' : 'Cancel search'}
            </button>
          )}
        </div>

        {phase !== 'error' && (
          <div className="de-card">
            <div className="de-card-head">
              <span className="de-card-title">Matching overview</span>
              <span className={`de-pill${busy ? ' de-pill--live' : ''}`}>
                <span className="de-pill-dot" aria-hidden="true" />{pill}
              </span>
            </div>

            <ol className="de-rail" aria-label="How matching works">
              {CHAPTERS.map((ch, i) => {
                const state = i === chapter ? 'active' : i < chapter ? 'seen' : 'next';
                return (
                  <li key={ch.id} className={`de-step de-step--${state}`} aria-current={i === chapter ? 'step' : undefined}>
                    <span className="de-step-hex" aria-hidden="true" />
                    <span className="de-step-label">{ch.label}</span>
                  </li>
                );
              })}
            </ol>
            <p className="de-rail-mobile" aria-hidden="true">
              {chapter + 1} of {CHAPTERS.length} · {CHAPTERS[chapter].label}
            </p>

            <div className="de-card-body" key={reducedMotion ? 'static' : chapter}>
              {reducedMotion ? (
                <>
                  <p className="de-detail">
                    We compare your profile and answers with each open Hive, score how well its purpose and its
                    members fit you, and rank the results by fit.
                  </p>
                  <ChapterBody chapter={1} category={category} tags={tags} factors={factors} />
                  <ChapterBody chapter={3} category={category} tags={tags} factors={factors} />
                </>
              ) : (
                <>
                  <p className="de-detail">{CHAPTERS[chapter].detail}</p>
                  <ChapterBody chapter={chapter} category={category} tags={tags} contextLine={contextLine}
                    hasAges={hasAges} factors={factors} />
                </>
              )}
            </div>

            <HowCalculated category={category} factors={factors} />
          </div>
        )}

        {phase !== 'error' && <Skeletons />}
      </div>
    </section>
  );
}
