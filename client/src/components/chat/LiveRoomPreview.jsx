import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { socket } from '../../lib/socket.js';
import { DEDICATED_ROOM_TYPES } from '../../lib/liveRoomTypes.js';
import Avatar from '../Avatar.jsx';

export function useLiveRoomActivity(hiveId, enabled) {
  const [activity, setActivity] = useState(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let version = 0;
    let timer;
    async function refresh() {
      clearTimeout(timer);
      const request = ++version;
      try {
        const { rooms } = await api.get('/api/hives/' + hiveId + '/live-room-activity');
        if (active && request === version) setActivity({ hiveId, rooms });
      } catch {
        if (active && request === version) setActivity({ hiveId, unavailable: true });
      } finally {
        if (active && request === version) timer = setTimeout(refresh, 2000);
      }
    }
    function accessChanged(event) {
      if (event.hive_id !== hiveId) return;
      setActivity(null);
      void refresh();
    }
    void refresh();
    socket.on('connect', refresh);
    socket.on('room_access_changed', accessChanged);
    socket.on('room_access_revoked', accessChanged);
    socket.on('hive_access_revoked', accessChanged);
    return () => {
      active = false;
      clearTimeout(timer);
      socket.off('connect', refresh);
      socket.off('room_access_changed', accessChanged);
      socket.off('room_access_revoked', accessChanged);
      socket.off('hive_access_revoked', accessChanged);
    };
  }, [hiveId, enabled]);
  return enabled && activity?.hiveId === hiveId ? activity : {};
}

export function LiveRoomIcon({ kind }) {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"
    {...(kind === 'locked' ? { role: 'img', 'aria-label': 'Restricted room' } : { 'aria-hidden': true })}>
    {kind === 'voice' && <><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-3 0h6" /></>}
    {kind === 'video' && <><rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10 5-3v10l-5-3" /></>}
    {kind === 'locked' && <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>}
  </svg>;
}

export function LiveRoomPreview({ room, availability, active, busy, onJoin, onExpand }) {
  const [devices, setDevices] = useState(null);
  const [preferences, setPreferences] = useState({});
  const participants = availability?.rooms?.[room.channel_id];
  const video = room.channel_type === 'video';
  const activityText = participants
    ? participants.length ? 'Active · ' + participants.length + ' connected' : 'Inactive · 0 connected'
    : availability?.unavailable || availability?.rooms ? 'Room activity unavailable.' : 'Checking room activity…';

  return <section className="hc-live-preview" aria-label="Live room preview">
    <h2><LiveRoomIcon kind={room.channel_type} /> {DEDICATED_ROOM_TYPES.find(type => type.value === room.channel_type).label}</h2>
    {!availability ? <p>Hive Live is unavailable.</p> : <>
      <p role="status">{activityText}</p>
      {participants?.length > 0 && <ul>{participants.map(person => <li key={person.user_id}>
        <Avatar name={person.full_name} src={person.profile_photo_url} size={28} />
        <span>{person.full_name || 'Hive member'} · {person.microphone ? 'Mic on' : 'Muted'}
          {video && (person.camera ? ' · Camera on' : ' · Camera off')}</span>
      </li>)}</ul>}
      {!active && <p>{video ? 'Your microphone and camera start off.' : 'Your microphone starts muted. This room is audio only.'}</p>}
      {active ? <button type="button" onClick={onExpand}>Return to conversation</button> : busy
        ? <p>Leave or resolve your current call before joining this room.</p>
        : <div className="hc-live-preview-actions">
          <button type="button" onClick={() => onJoin(preferences)}>Join conversation</button>
          <button type="button" aria-expanded={devices !== null} onClick={async () => {
            if (devices !== null) return setDevices(null);
            const available = await navigator.mediaDevices?.enumerateDevices().catch(() => []);
            setDevices(available ?? []);
          }}>Device preferences</button>
        </div>}
      {!active && !busy && devices !== null && <fieldset>
        <legend>Devices for this conversation</legend>
        <p>Device names may appear after browser permissions are granted. You can change them during the conversation.</p>
        {[['audioinput', 'Microphone'], ...(video ? [['videoinput', 'Camera']] : [])].map(([kind, label]) =>
          <label key={kind}>{label}
            <select value={preferences[kind] ?? ''} onChange={event =>
              setPreferences(old => ({ ...old, [kind]: event.target.value }))}>
              <option value="">System default</option>
              {devices.filter(device => device.kind === kind && device.deviceId).map((device, index) =>
                <option key={device.deviceId} value={device.deviceId}>{device.label || label + ' ' + (index + 1)}</option>)}
            </select>
          </label>)}
      </fieldset>}
    </>}
  </section>;
}
