import { FormattedMessage } from './MessageFormatting.jsx';
﻿import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';

export default function ChatThreadPanel({ hiveId, roomId, root, blockedIds, onClose, onReply }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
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
    {root.message_format === 'markdown' && root.message_text ? <FormattedMessage text={root.message_text} /> : <p>{root.message_text || 'Original message'}</p>}
    {error && <p role="alert">{error}</p>}
    {!result && !error && <p role="status">Loading replies…</p>}
    {result?.messages.length === 0 && <p>No replies yet.</p>}
    {result && <ul className="hc-lookup-results">
      {result.messages.filter(message => !blockedIds.has(message.sender_user_id)).map(message => (
        <li key={message.message_id}>
          <Link to={`/hive/${hiveId}/chat/${roomId}?message=${message.message_id}`} onClick={onClose}>
            <small>{message.sender?.full_name ?? 'Member'}</small>
            <span>{message.message_text || (message.is_deleted ? 'Deleted message' : 'Open reply')}</span>
          </Link>
        </li>
      ))}
    </ul>}
    {result?.has_more && <p>Showing the 50 most recent replies. Earlier replies remain in room history.</p>}
  </section>;
}
