import { useEffect, useState } from 'react';
import Segmented from '../../../components/onboarding/Segmented.jsx';
import { DEMO_CAPTIONS, demoFor } from '../demoContent.js';

const TABS = [
  { value: 'match', label: 'Match' },
  { value: 'chat', label: 'Chat' },
  { value: 'plan', label: 'Plan' },
];

function Hex({ size = 40 }) {
  const r = size / 2;
  const pts = [0, 1, 2, 3, 4, 5].map(i => {
    const a = (Math.PI / 180) * (60 * i - 90);
    return `${r + r * Math.cos(a)},${r + r * Math.sin(a)}`;
  }).join(' ');
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="onb-demo-hex">
      <polygon points={pts} />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M3 7.2l2.6 2.6L11 4.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2.5" y="3.5" width="11" height="10" rx="2" stroke="currentColor" strokeWidth="1.7" />
      <path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 14s4.5-4.2 4.5-7.5a4.5 4.5 0 10-9 0C3.5 9.8 8 14 8 14z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <circle cx="8" cy="6.5" r="1.6" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

function MatchTab({ hive }) {
  return (
    <div className="onb-demo-match">
      <div className="onb-demo-hive-head">
        <Hex />
        <div>
          <p className="onb-demo-hive-name">{hive.name}</p>
          <p className="onb-demo-hive-meta">{hive.category} · {hive.area}</p>
        </div>
      </div>
      <div className="onb-demo-tags">
        {hive.tags.map(t => <span key={t} className="onb-demo-tag">{t}</span>)}
      </div>
      <div className="onb-demo-why">
        <p className="onb-eyebrow onb-demo-why-eyebrow">Why it could fit</p>
        <ul>
          {hive.why.map(w => <li key={w}><span className="onb-demo-check"><CheckIcon /></span>{w}</li>)}
        </ul>
      </div>
      <div className="onb-demo-foot">
        <span className="onb-demo-hive-meta">{hive.members} members</span>
        <span className="onb-demo-pill" aria-hidden="true">Request to join</span>
      </div>
    </div>
  );
}

function ChatTab({ hive }) {
  return (
    <div className="onb-demo-chat">
      <div className="onb-demo-chat-head">
        <span className="onb-chat-name">{hive.name}</span>
        <span className="onb-demo-hive-meta">Group chat</span>
      </div>
      <div className="onb-chat-messages">
        {hive.chat.map((m, i) => (
          <div key={i} className="onb-chat-row onb-demo-static">
            <span className="onb-chat-avatar" aria-hidden="true">{m.name[0]}</span>
            <div className="onb-chat-bubble-col">
              <p className="onb-chat-sender">{m.name}</p>
              <p className="onb-chat-bubble">{m.text}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="onb-demo-input" aria-hidden="true">Message the Hive…</div>
    </div>
  );
}

function PlanTab({ hive }) {
  const { plan } = hive;
  const initials = hive.chat.map(m => m.name[0]);
  return (
    <div className="onb-demo-plan">
      <p className="onb-eyebrow onb-demo-why-eyebrow">Plan · voting open</p>
      <p className="onb-demo-plan-title">{plan.title}</p>
      <p className="onb-demo-plan-line"><CalendarIcon />{plan.when}</p>
      <p className="onb-demo-plan-line"><PinIcon />{plan.where}</p>
      <div className="onb-demo-rsvp">
        <span className="onb-demo-avatars" aria-hidden="true">
          {initials.map((c, i) => <span key={i} className="onb-chat-avatar">{c}</span>)}
        </span>
        <span className="onb-demo-hive-meta">{plan.going} going · {plan.maybe} maybe</span>
      </div>
      <div className="onb-demo-plan-btns" aria-hidden="true">
        <span className="onb-demo-pill">I’m in</span>
        <span className="onb-demo-pill onb-demo-pill-outline">Maybe</span>
      </div>
    </div>
  );
}

// Screen 06 — one interactive example of how a Hive works, for the primary
// purpose (explore falls back to friends). Everything is example data.
export default function DemoScreen({ ctx }) {
  const { primaryPurpose, fire, advance, headingRef } = ctx;
  const [tab, setTab] = useState('match');
  const hive = demoFor(primaryPurpose);

  useEffect(() => {
    fire('product_demo_started');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function pickTab(next) {
    if (next === tab) return;
    setTab(next);
    fire('demo_interacted', { tab: next });
  }

  function handleContinue() {
    fire('product_demo_completed');
    fire('screen_completed');
    advance();
  }

  return (
    <div className="onb-content">
      <div className="onb-screen onb-demo-screen">
        <p className="onb-eyebrow">See how it works</p>
        <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-demo-h1" style={{ outline: 'none' }}>Here’s how a Hive works.</h1>
        <Segmented options={TABS} value={tab} onChange={pickTab} label="Demo view" className="onb-demo-tabs" />
        <div className="onb-demo-card">
          <span className="onb-example-badge onb-demo-badge">Example</span>
          {tab === 'match' && <MatchTab hive={hive} />}
          {tab === 'chat' && <ChatTab hive={hive} />}
          {tab === 'plan' && <PlanTab hive={hive} />}
        </div>
        <p className="onb-demo-caption" aria-live="polite">{DEMO_CAPTIONS[tab]}</p>
        <p className="onb-demo-note">Example Hive. The names and messages are made up.</p>
      </div>
      <div className="onb-sticky-actions">
        <button type="button" className="onb-primary-btn" onClick={handleContinue}>Next: build your TrueHive</button>
      </div>
    </div>
  );
}
