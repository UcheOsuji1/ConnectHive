import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import posthog, { isPostHogEnabled } from '../lib/posthog';
import { copyLinkToClipboard } from '../lib/shareLink.js';
import Navbar from '../components/Navbar.jsx';
import '../styles/truehive-brand.css';
import '../styles/hive-invite.css';

const GOLD = '#c49a28';
const INK = '#1e1b18';
const PAPER = '#f5f0e8';

const card = { background: '#fff', border: '1px solid #e4d9c3', borderRadius: 18, padding: 28, display: 'flex', flexDirection: 'column', gap: 16 };
const sectionTitle = { margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 28, fontWeight: 700 };

const STATUS_STYLE = {
  'On TrueHive':             { background: '#e7f1e4', color: '#2f5a2a' },
  'Waiting in line':         { background: '#fbf3dc', color: '#8a6510' },
  "Hasn't verified email":   { background: '#f1ede6', color: '#5c554a' },
};

// Friend-list avatar initial chip — color carries the same status the
// badge beside it names, instead of every avatar reading identically.
const AVATAR_STYLE = {
  'On TrueHive':           { background: '#8a6510', color: '#fff' },
  'Waiting in line':       { background: '#c49a28', color: '#1e1b18' },
  "Hasn't verified email": { background: '#e4d9c3', color: '#1e1b18' },
};

export default function InviteFriendsPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [copiedPersonal, setCopiedPersonal] = useState(false);
  const [copiedHiveId, setCopiedHiveId] = useState(null);

  const load = useCallback(() => {
    api.get('/api/invites/me').then(setData).catch(() => setError('Could not load your invites.'));
  }, []);

  useEffect(() => {
    load();
    if (isPostHogEnabled) posthog.capture('invite_page_viewed');
  }, [load]);

  function copyPersonal(channel) {
    if (!data) return;
    copyLinkToClipboard(data.referralLink);
    setCopiedPersonal(true);
    setTimeout(() => setCopiedPersonal(false), 2000);
    if (isPostHogEnabled) posthog.capture('invite_link_copied', { kind: 'personal', channel });
  }

  function copyHiveLink(hive) {
    copyLinkToClipboard(hive.link);
    setCopiedHiveId(hive.hiveId);
    setTimeout(() => setCopiedHiveId(null), 2000);
    if (isPostHogEnabled) posthog.capture('invite_link_copied', { kind: 'hive', channel: 'invite_page' });
  }

  async function toggleLeaderboard(show) {
    setData(d => ({ ...d, showOnLeaderboard: show }));
    try {
      await api.put('/api/invites/me/leaderboard', { show });
    } catch {
      setData(d => ({ ...d, showOnLeaderboard: !show }));
    }
  }

  if (error && !data) return <div style={{ padding: 40 }}>{error}</div>;
  if (!data) return <div style={{ padding: 40 }}>Loading…</div>;

  const text = encodeURIComponent(`Join me on TrueHive: ${data.referralLink}`);
  const displayLink = data.referralLink.replace(/^https?:\/\//, '');
  const remaining = 25 - data.credits;

  return (
    <div style={{ minHeight: '100vh', background: PAPER, fontFamily: "'DM Sans', sans-serif", color: INK }}>
      <Navbar />
      <main style={{ maxWidth: 1120, margin: '0 auto', padding: '48px 24px 72px', paddingTop: 'calc(var(--nav-h, 64px) + 48px)', display: 'flex', flexDirection: 'column', gap: 28 }}>

        <section style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 720 }}>
          <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 52, lineHeight: 1.04, fontWeight: 700 }}>
            Invite friends to <span className="th-oldgold-text th-oldgold-text--deep">TrueHive</span>
          </h1>
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.6, color: '#4a443b' }}>
            Bring 25 friends and get a free month on a paid Hive you own.
          </p>
        </section>

        {data.waitlistOn && (
          <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', background: '#fbf3dc', border: '1px solid #ecd9a0', borderRadius: 14, padding: '16px 20px' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8a6510" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }}>
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="11" />
              <line x1="12" y1="8" x2="12" y2="8" />
            </svg>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55, color: '#1e1b18' }}>
              TrueHive has a waitlist right now. Friends who use this link wait in line like everyone else.{' '}
              <strong>To bring someone straight in, invite them to one of your Hives below.</strong>
            </p>
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>

          <div style={{ flex: '1 1 520px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 24 }}>

            <section style={card}>
              <h2 style={sectionTitle}>Your invite link</h2>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <label htmlFor="if-link" style={{ position: 'absolute', left: -9999 }}>Your invite link</label>
                <input id="if-link" readOnly value={displayLink}
                  style={{ flex: '1 1 240px', minWidth: 0, font: 'inherit', fontSize: 15, padding: '13px 16px', border: '1px solid #d6c8a8', borderRadius: 12, background: '#fbf8f2', color: INK, boxSizing: 'border-box' }} />
                <button type="button" onClick={() => copyPersonal('link_button')} className="if-copy-btn"
                  style={{ font: 'inherit', fontWeight: 700, fontSize: 15, padding: '13px 22px', border: 'none', borderRadius: 12, background: `linear-gradient(135deg,#e8c84a,${GOLD})`, color: INK, cursor: 'pointer', minHeight: 44 }}>
                  {copiedPersonal ? 'Copied' : 'Copy link'}
                </button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <a href={`sms:?&body=${text}`} onClick={() => isPostHogEnabled && posthog.capture('invite_link_copied', { kind: 'personal', channel: 'sms' })}
                  style={{ font: 'inherit', fontSize: 14, padding: '10px 16px', border: '1px solid #d6c8a8', borderRadius: 999, background: '#fff', color: INK, textDecoration: 'none' }}>Text a friend</a>
                <button type="button" onClick={() => copyPersonal('instagram')}
                  style={{ font: 'inherit', fontSize: 14, padding: '10px 16px', border: '1px solid #d6c8a8', borderRadius: 999, background: '#fff', color: INK, cursor: 'pointer' }}>Share to Instagram</button>
                <button type="button" onClick={() => copyPersonal('tiktok')}
                  style={{ font: 'inherit', fontSize: 14, padding: '10px 16px', border: '1px solid #d6c8a8', borderRadius: 999, background: '#fff', color: INK, cursor: 'pointer' }}>Share to TikTok</button>
                <a href={`mailto:?body=${text}`} onClick={() => isPostHogEnabled && posthog.capture('invite_link_copied', { kind: 'personal', channel: 'email' })}
                  style={{ font: 'inherit', fontSize: 14, padding: '10px 16px', border: '1px solid #d6c8a8', borderRadius: 999, background: '#fff', color: INK, textDecoration: 'none' }}>Email</a>
              </div>
              <p style={{ margin: 0, fontSize: 13, color: '#5c554a' }}>A friend counts once they sign up with your link and verify their email.</p>
            </section>

            <section style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
                <h2 style={sectionTitle}>Free paid-Hive month</h2>
                <span style={{ fontSize: 15, fontWeight: 600 }}>{data.credits} of 25 friends</span>
              </div>
              <div style={{ height: 10, borderRadius: 999, background: '#efe6d3', overflow: 'hidden' }} role="img" aria-label={`${data.credits} of 25 friends`}>
                <div style={{ width: `${Math.min(100, (data.credits / 25) * 100)}%`, height: '100%', background: `linear-gradient(90deg,#e8c84a,${GOLD})` }} />
              </div>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: data.freeMonth.earned ? '#8a6510' : '#4a443b', fontWeight: data.freeMonth.earned ? 600 : 400 }}>
                {data.freeMonth.earned
                  ? "We'll apply it to a paid Hive you own once you're in."
                  : <>{remaining} more friend{remaining === 1 ? '' : 's'} and your next month on a paid Hive you own is free. Don't own a paid Hive yet? It waits for you.</>}
              </p>
            </section>

            <section style={{ ...card, gap: 6 }}>
              <h2 style={{ ...sectionTitle, marginBottom: 8 }}>Friends who joined</h2>
              {data.friends.length === 0 ? (
                <p style={{ margin: 0, fontSize: 14, color: '#4a443b' }}>No friends yet. Share your link above.</p>
              ) : data.friends.map((f, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderBottom: i < data.friends.length - 1 ? '1px solid #efe6d3' : 'none' }}>
                  <span style={{ width: 34, height: 34, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700, flexShrink: 0, ...(AVATAR_STYLE[f.status] ?? AVATAR_STYLE['On TrueHive']) }}>
                    {f.name[0]?.toUpperCase() ?? '?'}
                  </span>
                  <span style={{ flex: 1, fontSize: 15 }}>{f.name}</span>
                  <span style={{ fontSize: 13, fontWeight: 600, padding: '5px 10px', borderRadius: 999, ...(STATUS_STYLE[f.status] ?? {}) }}>{f.status}</span>
                </div>
              ))}
              <p style={{ margin: '8px 0 0', fontSize: 13, color: '#5c554a' }}>Friends who haven't verified don't count yet.</p>
            </section>
          </div>

          <div style={{ flex: '1 1 400px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 24 }}>

            <section style={{ background: INK, color: PAPER, borderRadius: 18, padding: 28, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <h2 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 28, fontWeight: 700, color: '#fff' }}>
                Bring friends straight into a Hive
              </h2>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: '#d8cfbf' }}>
                Invite links from Hives you own or run skip the waitlist. Friends join the Hive directly.
              </p>

              {data.hives.length === 0 ? (
                <>
                  <p style={{ margin: 0, fontSize: 14, color: '#d8cfbf' }}>
                    Start a Hive and its invite link will skip the waitlist too.
                  </p>
                  <Link to="/create-hive" style={{ alignSelf: 'flex-start', fontWeight: 700, fontSize: 14, color: GOLD }}>Create a Hive →</Link>
                </>
              ) : (
                data.hives.map(h => (
                  <div key={h.hiveId} style={{ background: '#2a2621', borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
                      <span style={{ fontWeight: 700, fontSize: 15 }}>{h.name}</span>
                      <span style={{ fontSize: 12, color: '#d8cfbf' }}>{h.role === 'owner' ? 'Owner' : 'Admin'}</span>
                    </div>
                    <span style={{ fontSize: 13, color: '#d8cfbf' }}>
                      {h.skipUsed >= h.skipCap
                        ? `All ${h.skipCap} skip-the-line spots used. New friends wait in line, then join the Hive once they're in.`
                        : `Skips the line for ${h.skipUsed} of ${h.skipCap} new accounts`}
                    </span>
                    <button type="button" onClick={() => copyHiveLink(h)}
                      style={h.skipUsed >= h.skipCap
                        ? { alignSelf: 'flex-start', font: 'inherit', fontWeight: 700, fontSize: 14, padding: '10px 16px', borderRadius: 10, border: '1px solid #5c554a', background: 'transparent', color: '#f5f0e8', cursor: 'pointer' }
                        : { alignSelf: 'flex-start', font: 'inherit', fontWeight: 700, fontSize: 14, padding: '10px 16px', borderRadius: 10, border: 'none', background: '#e8c84a', color: INK, cursor: 'pointer' }}>
                      {copiedHiveId === h.hiveId ? 'Copied' : 'Copy Hive invite link'}
                    </button>
                  </div>
                ))
              )}

              <Link to="/my-hive" style={{ fontSize: 14, fontWeight: 600, color: GOLD }}>Manage invite links in each Hive</Link>
            </section>

            <section style={card}>
              <h2 style={sectionTitle}>Top inviters this week</h2>
              {data.leaderboard.empty ? (
                <p style={{ margin: 0, fontSize: 14, color: '#4a443b' }}>No invites yet this week. Be the first.</p>
              ) : (
                <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {data.leaderboard.top.map(p => (
                    <li key={p.userId} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderBottom: '1px solid #efe6d3' }}>
                      <span style={{ width: 20, fontWeight: 700, color: '#8a6510' }}>{p.rank}</span>
                      <span style={{ flex: 1 }}>{p.name}</span>
                      <strong style={{ fontSize: 14 }}>{p.credits} friend{p.credits === 1 ? '' : 's'}</strong>
                    </li>
                  ))}
                  {data.leaderboard.viewer && !data.leaderboard.top.some(p => p.userId === data.leaderboard.viewer.userId) && (
                    <li style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 10px', background: '#fbf3dc', borderRadius: 10 }}>
                      <span style={{ width: 20, fontWeight: 700, color: '#5c554a' }}>{data.leaderboard.viewer.rank ?? '—'}</span>
                      <span style={{ flex: 1, fontWeight: 600 }}>You</span>
                      <strong style={{ fontSize: 14 }}>{data.leaderboard.viewer.credits} friend{data.leaderboard.viewer.credits === 1 ? '' : 's'}</strong>
                    </li>
                  )}
                </ol>
              )}
              <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 14, marginTop: 4 }}>
                <input type="checkbox" checked={data.showOnLeaderboard} onChange={e => toggleLeaderboard(e.target.checked)} style={{ accentColor: GOLD }} />
                Show my first name on this list
              </label>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
