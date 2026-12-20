import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';

const path = '/api/notifications/message-preferences';

export default function MessageNotificationSettings() {
  const [values, setValues] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let current = true;
    api.get(path).then(data => { if (current) setValues(data); })
      .catch(() => { if (current) setFeedback('Could not load message notification preferences.'); });
    return () => { current = false; };
  }, []);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      setValues(await api.put(path, values));
      setFeedback('Message notification preferences saved.');
    } catch (error) {
      setFeedback(error.message);
    } finally {
      setSaving(false);
    }
  }

  return <form onSubmit={save} className="stn-radius stn-msgprefs">
    <fieldset disabled={saving || !values}>
      <legend>Message notifications</legend>
      {values && <>
        <label>Hive messages
          <select value={values.message_notifications}
            onChange={event => setValues({ ...values, message_notifications: event.target.value })}>
            <option value="all">All eligible activity</option>
            <option value="mentions">Mentions and selected replies</option>
            <option value="muted">Mute Hive messages</option>
          </select>
        </label>
        <label><input type="checkbox" checked={values.dm_badge_notifications}
          onChange={event => setValues({ ...values, dm_badge_notifications: event.target.checked })} /> Private Messages badge</label>
        <label><input type="checkbox" checked={values.message_reminders}
          onChange={event => setValues({ ...values, message_reminders: event.target.checked })} /> Private message reminders</label>
        <button type="submit" className="acct-btn acct-btn-gold">Save preferences</button>
      </>}
    </fieldset>
    {feedback && <p role="status">{feedback}</p>}
  </form>;
}
