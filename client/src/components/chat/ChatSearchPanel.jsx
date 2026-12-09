import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';

export default function ChatSearchPanel({ hiveId, roomId, onClose }) {
  const [collection, setCollection] = useState('search');
  const [scope, setScope] = useState('room');
  const [term, setTerm] = useState('');
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(0);
  const input = useRef(null);
  useEffect(() => {
    input.current?.focus();
    return () => { request.current++; };
  }, []);

  async function load({ saved = false } = {}) {
    const id = ++request.current;
    setBusy(true);
    setError('');
    setData(null);
    const query = new URLSearchParams(saved ? { saved: 'true' } : { q: term.trim() });
    if (!saved && scope === 'room' && roomId) query.set('room', roomId);
    try {
      const result = await api.get(`/api/hives/${hiveId}/messages/search?${query}`);
      if (id === request.current) setData(result);
    } catch (failure) {
      if (id === request.current) setError(failure.message);
    } finally {
      if (id === request.current) setBusy(false);
    }
  }

  async function remove(messageId) {
    setBusy(true);
    setError('');
    try {
      await api.delete(`/api/hives/${hiveId}/messages/${messageId}/bookmark`);
      setData(previous => ({ ...previous, results: previous.results.filter(message => message.message_id !== messageId) }));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="hc-lookup" aria-label="Message search and saved messages"
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
    <div className="hc-lookup-actions">
      <button type="button" aria-pressed={collection === 'search'} onClick={() => {
        request.current++; setCollection('search'); setData(null); setError(''); setBusy(false);
      }}>Search</button>
      <button type="button" aria-pressed={collection === 'saved'} disabled={busy} onClick={() => {
        setCollection('saved'); void load({ saved: true });
      }}>Saved messages</button>
      <button type="button" className="hc-lookup-close" onClick={onClose}>Close</button>
    </div>
    {collection === 'search' && <form className="hc-lookup-actions" onSubmit={event => { event.preventDefault(); void load(); }}>
      <input type="search" ref={input} aria-label="Search message text" placeholder="Search message text"
        value={term} onChange={event => setTerm(event.target.value)} minLength={2} maxLength={120} required />
      <select aria-label="Search scope" value={scope} onChange={event => setScope(event.target.value)}>
        <option value="room">This room</option>
        <option value="hive">This Hive</option>
      </select>
      <button disabled={busy || term.trim().length < 2}>Find messages</button>
    </form>}
    {busy && <p role="status">Loading messages…</p>}
    {error && <p role="alert">{error}</p>}
    {data && (data.results.length ? <ul className="hc-lookup-results">
      {data.results.map(message => <li key={message.message_id}>
        <Link to={`/hive/${hiveId}/chat/${message.channel_id}?message=${message.message_id}`} onClick={onClose}>
          <small>{message.room_name} · {message.full_name ?? 'Member'} · {new Date(message.sent_at).toLocaleDateString()}</small>
          <span>{message.snippet || 'Open message'}</span>
        </Link>
        {collection === 'saved' && <button disabled={busy} onClick={() => remove(message.message_id)}>Remove</button>}
      </li>)}
    </ul> : <p>No messages found.</p>)}
    {data?.truncated && <p>Showing the 30 most recent matches. Refine your search for earlier results.</p>}
  </section>;
}
