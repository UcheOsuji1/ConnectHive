import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';

// Prompt 111 §6.5 / Prompt 112 §4 — the person's "tell me when a matching
// Hive opens" alerts, with a Remove button each.
export default function HiveAlertsSettings() {
  const [alerts, setAlerts] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    let current = true;
    api.get('/api/app-onboarding/alerts')
      .then(d => { if (current) setAlerts(d.alerts ?? []); })
      .catch(() => { if (current) { setAlerts([]); setFeedback('Your Hive alerts couldn’t load. Refresh to try again.'); } });
    return () => { current = false; };
  }, []);

  async function remove(alert) {
    setBusyId(alert.id);
    setFeedback('');
    try {
      await api.delete(`/api/app-onboarding/alerts/${alert.id}`);
      setAlerts(list => list.filter(a => a.id !== alert.id));
      setFeedback(`Removed the ${alert.category} alert for ${alert.area}.`);
    } catch (err) {
      setFeedback(err?.data?.error ?? 'That didn’t work. Try again.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="acct-card hva" aria-busy={alerts == null}>
      <h2 className="acct-section-label">Hive alerts</h2>
      <p className="acct-session-sub">New Hives you asked to hear about when they open near you.</p>
      {alerts == null ? <p className="acct-session-sub">Loading…</p> : alerts.length === 0 ? (
        <p className="acct-session-sub">You'll see alerts here when you ask to hear about new Hives.</p>
      ) : (
        <ul className="hva-list">
          {alerts.map(a => (
            <li key={a.id} className="hva-row">
              <span className="hva-text">
                <span className="hva-cat">{a.category}</span>
                <small>{a.area}{a.notifiedAt ? ' · already sent' : ''}</small>
              </span>
              <button type="button" className="acct-btn" onClick={() => remove(a)} disabled={busyId === a.id}
                aria-label={`Remove the ${a.category} alert for ${a.area}`}>
                {busyId === a.id ? 'Removing…' : 'Remove'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {feedback && <p role="status" className="hva-feedback">{feedback}</p>}
    </div>
  );
}
