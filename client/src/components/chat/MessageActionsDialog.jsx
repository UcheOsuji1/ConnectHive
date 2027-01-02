import { useEffect, useRef, useState } from 'react';
import { FormattedMessage } from './MessageFormatting.jsx';
import { api } from '../../lib/api.js';
import { composerToStored, normalisePicks, outgoingMentions, picksInText, roomTokensToText, storedToComposer } from '../../lib/chatMentions.js';

function localTime(date) {
  const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return adjusted.toISOString().slice(0, 16);
}
const ahead = minutes => localTime(new Date(Date.now() + minutes * 60000));
function calendarAhead(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return localTime(date);
}

export default function MessageActionsDialog({ hiveId, channelId, conversationId, kind, sourceId, draft, draftPicks, rooms, markdown, attachments = [], prepareAttachment, onScheduled, onClose }) {
  const [actions, setActions] = useState([]);
  const [editing, setEditing] = useState(null);
  const [time, setTime] = useState(() => ahead(30));
  const [text, setText] = useState(draft ?? '');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [formKind, setFormKind] = useState(kind);
  // Prompt 125: the composer's mention and #room choices travel with a new
  // scheduled message; an edited one keeps its saved choices on the server,
  // which drops any name no longer in the text when it sends.
  const [picks] = useState(() => normalisePicks(draftPicks));
  const [editRoomPicks, setEditRoomPicks] = useState([]);
  const dialog = useRef(null);
  const path = conversationId ? '/api/dm/conversations/' + conversationId + '/message-actions'
    : '/api/hives/' + hiveId + '/channels/' + channelId + '/message-actions';

  useEffect(() => {
    const previous = document.activeElement;
    dialog.current?.querySelector('button')?.focus();
    return () => previous?.focus();
  }, []);
  useEffect(() => {
    let active = true;
    api.get(path).then(result => { if (active) setActions(result.actions); })
      .catch(error => { if (active) setFeedback(error.message); });
    return () => { active = false; };
  }, [path]);

  async function save(event) {
    event.preventDefault();
    const date = new Date(time);
    if (!Number.isFinite(date.getTime()) || localTime(date) !== time) {
      setFeedback('Choose a time that exists in your time zone.');
      return;
    }
    setSaving(true);
    setFeedback('');
    const details = { due_at: date.toISOString(), kind: formKind, source_message_id: sourceId };
    if (formKind === 'schedule') {
      details.message_text = text;
      if (!conversationId) {
        details.message_text = composerToStored(text, picksInText(text, editing ? editRoomPicks : picks.rooms));
        if (!editing) {
          const outgoing = outgoingMentions(details.message_text, picks);
          if (outgoing.people.length) details.mentionUserIds = outgoing.people;
          if (outgoing.groups.length) details.groupMentions = outgoing.groups;
        }
      }
      if (!editing) details.attachment_ids = attachments.map(file => file.private_image_id);
      details.message_format = markdown ? 'markdown' : 'plain';
    }
    try {
      if (!editing && formKind === 'schedule' && prepareAttachment) details.attachment_ids = [await prepareAttachment()];
      const result = editing ? await api.patch(path + '/' + editing, details) : await api.post(path, details);
      setActions(items => [...items.filter(item => item.action_id !== result.action_id), result]);
      if (!editing && formKind === 'schedule') onScheduled?.();
      setFeedback(formKind === 'schedule' ? 'Message scheduled.' : 'Private reminder saved.');
      setEditing(null);
      setFormKind(null);
    } catch (error) {
      setFeedback(error.message);
    } finally { setSaving(false); }
  }

  async function cancel(id) {
    try {
      await api.delete(path + '/' + id);
      setActions(items => items.filter(item => item.action_id !== id));
      if (editing === id) { setEditing(null); setFormKind(null); }
      setFeedback('Action canceled.');
    } catch (error) { setFeedback(error.message); }
  }

  return <div className="hc-modal-overlay" onClick={onClose}>
    <section className="hc-modal hc-message-actions" ref={dialog} role="dialog" aria-modal="true"
      aria-label="Scheduled messages and reminders" onClick={event => event.stopPropagation()}
      onKeyDown={event => {
        if (event.key === 'Escape') onClose();
        if (event.key !== 'Tab') return;
        const focusable = [...dialog.current.querySelectorAll('button:not([disabled]), input, textarea')];
        const first = focusable[0];
        const last = focusable.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }}>
      <header className="hc-modal-header">
        <h2>Scheduled messages and reminders</h2>
        <button className="hc-modal-close" type="button" onClick={onClose} aria-label="Close">×</button>
      </header>
      <div className="hc-modal-body">
        {formKind && <form onSubmit={save}>
          {formKind === 'schedule' && <label>Message<textarea value={text} onChange={event => setText(event.target.value)}
            maxLength={2000} required={!editing && !attachments.length && !prepareAttachment} /></label>}
          {formKind === 'schedule' && !editing && attachments.length > 0 &&
            <p>{attachments.length} protected {attachments.length === 1 ? 'attachment' : 'attachments'} will be sent at delivery.</p>}
          {formKind === 'reminder' && <div className="hc-format-controls">
            {[[() => ahead(30), 'In 30 minutes'], [() => ahead(60), 'In one hour'], [() => calendarAhead(1), 'Tomorrow'], [() => calendarAhead(7), 'Next week']].map(([getTime, label]) =>
              <button type="button" key={label} onClick={() => setTime(getTime())}>{label}</button>)}
          </div>}
          <label>Delivery time <input type="datetime-local" required value={time} onChange={event => setTime(event.target.value)} /></label>
          <small>{Intl.DateTimeFormat().resolvedOptions().timeZone}</small>
          <button type="submit" disabled={saving}>{editing ? 'Save changes' : formKind === 'schedule' ? 'Schedule message' : 'Save reminder'}</button>
        </form>}
        <p aria-live="polite">{feedback}</p>
        {!actions.length && !formKind && <p>No pending messages or reminders in this conversation.</p>}
        {actions.map(item => <article key={item.action_id}>
          {item.kind === 'schedule' && item.message_format === 'markdown'
            ? <FormattedMessage text={item.message_text} />
            : <strong>{item.kind === 'schedule' ? (conversationId ? item.message_text : roomTokensToText(item.message_text, rooms)) : 'Private reminder'}</strong>}
          {item.attachment_count > 0 && <small>{item.attachment_count} protected {item.attachment_count === 1 ? 'attachment' : 'attachments'}</small>}
          <time dateTime={item.due_at}>{new Date(item.due_at).toLocaleString()}</time>
          {item.last_error && <p>{item.last_error}</p>}
          {item.state === 'pending' && <div className="hc-format-controls">
            <button type="button" onClick={() => {
              setEditing(item.action_id); setFormKind(item.kind);
              setTime(localTime(new Date(item.due_at)));
              if (conversationId) setText(item.message_text ?? '');
              else {
                const shown = storedToComposer(item.message_text ?? '', rooms);
                setText(shown.text); setEditRoomPicks(shown.picks);
              }
            }}>Edit</button>
            <button type="button" onClick={() => cancel(item.action_id)}>Cancel</button>
          </div>}
        </article>)}
      </div>
    </section>
  </div>;
}
