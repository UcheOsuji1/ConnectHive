import { ChatAssetText } from './ChatAssets.jsx';
import { FormattedMessage } from './MessageFormatting.jsx';
import { MentionedText, useChatRooms } from './ChatMentionText.jsx';
import { roomTokensToText } from '../../lib/chatMentions.js';
﻿import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';

export default function ChatThreadPanel({ hiveId, roomId, root, blockedIds, onClose, onReply, viewerId }) {
  const roomsContext = useChatRooms();
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [preference, setPreference] = useState(null);
  const [saving, setSaving] = useState(false);
  const preferencePath = '/api/hives/' + hiveId + '/channels/' + roomId +
    '/messages/' + root.message_id + '/thread-preferences';

  useEffect(() => {
    let current = true;
    setPreference(null);
    api.get(preferencePath).then(data => { if (current) setPreference(data.mode); })
      .catch(() => {});
    return () => { current = false; };
  }, [preferencePath]);

  async function changePreference(event) {
    setSaving(true);
    setError('');
    try {
      const data = await api.put(preferencePath, { mode: event.target.value });
      setPreference(data.mode);
    } catch (failure) {
      setError(failure.message);
    } finally { setSaving(false); }
  }
  useEffect(() => {
    let current = true;
    api.get(`/api/hives/${hiveId}/messages?channel_id=${roomId}&thread=${root.message_id}&limit=50`)
      .then(value => { if (current) setResult(value); })
      .catch(failure => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [hiveId, roomId, root.message_id]);

  return <section className="hc-lookup" aria-label="Message thread"
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
    <div className="hc-lookup-actions">
      <strong>Thread</strong>
      {onReply && <button type="button" onClick={onReply}>Reply to thread</button>}
      <button className="hc-lookup-close" type="button" onClick={onClose}>Close</button>
    </div>
    {root.message_format === 'markdown' && root.message_text
      ? <FormattedMessage text={root.message_text} mentions={root.mentions} groups={root.group_mentions} meId={viewerId} />
      : <p>{root.message_text
        ? <MentionedText text={root.message_text} mentions={root.mentions} groups={root.group_mentions} meId={viewerId} />
        : 'Original message'}</p>}
    {preference && <label>Thread notifications
      <select value={preference} onChange={changePreference} disabled={saving}>
        <option value="default">Use room preferences</option>
        <option value="followed">Follow thread</option>
        <option value="muted">Mute thread</option>
      </select>
    </label>}
    {error && <p role="alert">{error}</p>}
    {!result && !error && <p role="status">Loading replies…</p>}
    {result?.messages.length === 0 && <p>No replies yet.</p>}
    {result && <ul className="hc-lookup-results">
      {result.messages.filter(message => !blockedIds.has(message.sender_user_id)).map(message => (
        <li key={message.message_id}>
          <Link to={`/hive/${hiveId}/chat/${roomId}?message=${message.message_id}`} onClick={onClose}>
            <small>{message.sender?.full_name ?? 'Member'}</small>
            {message.message_format !== 'markdown' && <span><ChatAssetText text={roomTokensToText(message.message_text, roomsContext?.rooms) || (message.is_deleted ? 'Deleted message' : 'Open reply')} /></span>}
          </Link>
          {message.message_format === 'markdown' && message.message_text &&
            <FormattedMessage text={message.message_text} mentions={message.mentions} groups={message.group_mentions} meId={viewerId} />}
        </li>
      ))}
    </ul>}
    {result?.has_more && <p>Showing the 50 most recent replies. Earlier replies remain in room history.</p>}
  </section>;
}
