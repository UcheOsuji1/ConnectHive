import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { api } from '../../lib/api.js';
import { socket } from '../../lib/socket.js';
import './hive-live.css';

const Context = createContext(null);
const enabled = import.meta.env.DEV && import.meta.env.VITE_HIVE_LIVE_DEV === '1';
const CallPanel = enabled ? lazy(() => import('./HiveLivePanel.jsx')) : null;
export const useDirectCalls = () => useContext(Context);

function Calls({ userId, children }) {
  const [calls, setCalls] = useState([]);
  const [available, setAvailable] = useState(false);
  const [groupActive, setGroupActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dismissed, setDismissed] = useState(null);
  const [joinIntent, setJoinIntent] = useState(null);
  const requestVersion = useRef(0);
  const reload = useCallback(async () => {
    const version = ++requestVersion.current;
    try {
      const data = await api.get('/api/dm/calls');
      if (version !== requestVersion.current) return;
      const enabled = Array.isArray(data.calls);
      setCalls(enabled ? data.calls : []);
      setAvailable(enabled);
    } catch (error) {
      if (version === requestVersion.current && [401, 404].includes(error.status)) {
        setAvailable(false);
        setCalls([]);
      }
    }
  }, []);
  useEffect(() => {
    socket.on('direct_call_changed', reload);
    socket.on('connect', reload);
    if (!socket.connected) socket.connect();
    void reload();
    const timer = setInterval(reload, 2500);
    return () => {
      requestVersion.current++;
      clearInterval(timer);
      socket.off('direct_call_changed', reload);
      socket.off('connect', reload);
    };
  }, [reload]);

  const call = calls.find(item => ['accepted', 'pending'].includes(item.status));
  const latest = calls[0];
  const active = call?.status === 'accepted';
  const incoming = call?.recipient_id === userId;
  const canJoinAccepted = active && !groupActive && (!call.group_channel_id || incoming);
  const outcome = { missed: 'Missed', declined: 'Declined', canceled: 'Canceled', ended: 'Completed' };

  async function perform(operation) {
    setBusy(true);
    setError('');
    try {
      await operation();
      await reload();
    } catch (error) {
      setError(error.message || 'Calling is unavailable.');
      await reload();
    } finally { setBusy(false); }
  }

  async function dial(conversationId, body) {
    const result = await api.post('/api/dm/conversations/' + conversationId + '/calls', body);
    setJoinIntent(result.call.call_id);
  }

  const value = {
    available,
    directActive: Boolean(call),
    setGroupActive,
    callHistory: conversationId => calls.filter(item => item.conversation_id === conversationId && outcome[item.status])
      .map(item => {
        const duration = item.status === 'ended' && item.accepted_at && item.ended_at
          ? Math.max(0, Math.floor((new Date(item.ended_at) - new Date(item.accepted_at)) / 1000)) : null;
        return {
          id: item.call_id,
          text: outcome[item.status] + ' ' + item.media_kind + ' call' +
            (duration === null ? '' : ' · ' + Math.floor(duration / 60) + ':' + String(duration % 60).padStart(2, '0')),
        };
      }),
    canStart: available && !call && !groupActive && !busy,
    start: (conversationId, kind) => perform(() => dial(conversationId, { kind })),
    startForMember: (memberId, kind) => perform(async () => {
      const { conversation } = await api.post('/api/dm/conversations', { userId: memberId });
      if (!conversation?.conversation_id || conversation.status !== 'active') {
        throw new Error('An existing active conversation is required to call this member.');
      }
      await dial(conversation.conversation_id, { kind });
    }),
    inviteToGroup: available && groupActive && !call && !busy ? (conversationId, hiveId, channelId, kind) =>
      perform(() => dial(conversationId, {
        kind, groupHiveId: hiveId, groupChannelId: channelId,
      })) : null,
  };
  const action = name => perform(async () => {
    await api.patch('/api/dm/calls/' + call.call_id, { action: name });
    setJoinIntent(name === 'accept' ? call.call_id : null);
  });
  const showOutcome = !call && !groupActive && latest && outcome[latest.status] && latest.call_id !== dismissed;

  return <Context.Provider value={value}>
    {children}
    {canJoinAccepted && joinIntent === call.call_id && <Suspense fallback={<p role="status">Connecting call…</p>}>
      <CallPanel key={call.call_id} hiveId={call.hive_id} call={{
        name: (call.media_kind === 'voice' ? 'Voice' : 'Video') + ' call with ' + (call.other_name || 'Hive member'),
        kind: !call.group_channel_id && call.media_kind === 'voice' ? 'voice' : undefined,
        tokenPath: '/api/dm/calls/' + call.call_id + '/token',
        members: { [incoming ? call.caller_id : call.recipient_id]: call.other_name },
      }} onLeave={() => action('end')} />
    </Suspense>}
    {canJoinAccepted && joinIntent !== call.call_id && <section className="hl-panel hl-invitation" aria-label="Active call">
      <p role="status">A {call.media_kind} call is active.</p>
      <button type="button" onClick={() => setJoinIntent(call.call_id)}>Join from this tab</button>
      <button type="button" disabled={busy} onClick={() => action('end')}>End call</button>
    </section>}
    {(call?.status === 'pending' || showOutcome || error) && <section className="hl-panel hl-invitation" aria-label="Call invitation">
      {call?.status === 'pending' && <>
        <header>
          {call.other_avatar ? <img className="hl-invite-avatar" src={call.other_avatar} alt="" />
            : <span className="hl-invite-avatar hl-invite-initial" aria-hidden="true">{(call.other_name || 'Hive member')[0]}</span>}
          <strong>{incoming ? 'Incoming' : 'Outgoing'} {call.group_channel_id ? 'group ' : ''}{call.media_kind} call</strong>
        </header>
        <p role="status">{incoming ? 'From ' : 'Calling '}{call.other_name || 'Hive member'} · {call.hive_name}</p>
        <div className="hl-actions">
          {incoming ? <>
            <button type="button" disabled={busy || groupActive} onClick={() => action('accept')}>Accept call</button>
            <button type="button" disabled={busy} onClick={() => action('decline')}>Decline call</button>
            {groupActive && <span>Leave the current call to accept this invitation.</span>}
          </> : <button type="button" disabled={busy} onClick={() => action('cancel')}>Cancel call</button>}
        </div>
      </>}
      {showOutcome && <>
        <p role="status">{outcome[latest.status]} {latest.media_kind} call · {latest.other_name || 'Hive member'}</p>
        <button type="button" onClick={() => setDismissed(latest.call_id)}>Dismiss</button>
      </>}
      {error && <p role="alert">{error} <button type="button" onClick={() => setError('')}>Dismiss error</button></p>}
    </section>}
  </Context.Provider>;
}

export default function DirectCallsProvider({ children }) {
  const { user } = useAuth();
  if (!enabled || !user?.userId) return children;
  return <Calls key={user.userId} userId={user.userId}>{children}</Calls>;
}
