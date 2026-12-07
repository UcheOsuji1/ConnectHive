import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';

export default function RoomMessagePreferences({ hiveId, channelId, onClose }) {
  const [prefs, setPrefs] = useState(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const close = useRef(null);
  const path = '/api/hives/' + hiveId + '/channels/' + channelId + '/message-preferences';
  useEffect(() => {
    let active = true;
    const previous = document.activeElement;
    close.current?.focus();
    api.get(path).then(result => { if (active) setPrefs(result); })
      .catch(error => { if (active) setStatus(error.message); });
    return () => { active = false; previous?.focus(); };
  }, [path]);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    try {
      setPrefs(await api.put(path, prefs));
      setStatus('Room notification preferences saved.');
    } catch (error) {
      setStatus(error.message);
    } finally { setBusy(false); }
  }

  return <div className="hc-modal-overlay" onClick={onClose}>
    <section className="hc-modal hc-message-actions" role="dialog" aria-modal="true" aria-label="Room notifications"
      onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
      <header className="hc-modal-header">
        <h2>Room notifications</h2>
        <button ref={close} type="button" className="hc-modal-close" onClick={onClose} aria-label="Close">×</button>
      </header>
      <div className="hc-modal-body">
        {prefs && <form onSubmit={save}>
          <label>Notify me about
            <select value={prefs.mode} onChange={event => setPrefs({ ...prefs, mode: event.target.value })}>
              <option value="inherit">Use Hive preferences</option>
              <option value="all">All messages allowed by Hive settings</option>
              <option value="mentions">Mentions only</option>
              <option value="muted">Mute this room</option>
            </select>
          </label>
          <label><input type="checkbox" checked={prefs.replies}
            onChange={event => setPrefs({ ...prefs, replies: event.target.checked })} /> Replies to my messages</label>
          <label><input type="checkbox" checked={prefs.reminders}
            onChange={event => setPrefs({ ...prefs, reminders: event.target.checked })} /> Private message reminders</label>
          <button type="submit" disabled={busy}>Save preferences</button>
        </form>}
        <p aria-live="polite">{status}</p>
      </div>
    </section>
  </div>;
}
