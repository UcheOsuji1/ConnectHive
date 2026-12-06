import { useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track } from 'livekit-client';
import { socket } from '../../lib/socket.js';
import { api } from '../../lib/api.js';
import './hive-live.css';

function Media({ track, audio = false, muted = false }) {
  const element = useRef(null);
  useEffect(() => {
    const target = element.current;
    track?.attach(target);
    return () => { track?.detach(target); };
  }, [track]);
  return audio ? <audio ref={element} autoPlay />
    : <video ref={element} autoPlay playsInline muted={muted} data-local={muted} />;
}

export default function HiveLivePanel({ hiveId, call, onLeave, onGroupInvite }) {
  const [room] = useState(() => new Room({
    audioCaptureDefaults: { deviceId: call.devicePreferences?.audioinput || undefined },
    videoCaptureDefaults: { deviceId: call.devicePreferences?.videoinput || undefined },
  }));
  const voiceOnly = call.kind === 'voice';
  const [status, setStatus] = useState('connecting');
  const [error, setError] = useState('');
  const [canPublish, setCanPublish] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [inviteChoices, setInviteChoices] = useState(null);
  const [inviteChoice, setInviteChoice] = useState('');
  const [showDevices, setShowDevices] = useState(false);
  const [devices, setDevices] = useState([]);
  const [elapsed, setElapsed] = useState(0);
  const [speakerLayout, setSpeakerLayout] = useState(false);
  const startedAt = useRef(null);
  const [, update] = useState(0);

  useEffect(() => {
    if (call.expand) setMinimized(false);
  }, [call.expand]);

  useEffect(() => {
    let active = true;
    const redraw = () => { if (active) update(version => version + 1); };
    const stateChanged = state => { if (active) setStatus(state); };
    const checkAdmission = async () => {
      if (!call.kind) return;
      try {
        await api.get('/api/hives/' + hiveId + '/channels/' + call.channelId + '/live-access');
      } catch (failure) {
        if (active && [401, 403, 404].includes(failure.status)) {
          setError('You no longer have access to this room.');
          await room.disconnect();
        }
      }
    };
    const checkChangedAccess = event => {
      if (event.hive_id === hiveId) void checkAdmission();
    };
    if (call.kind) {
      socket.on('room_access_changed', checkChangedAccess);
      socket.on('connect', checkAdmission);
    }
    room.on(RoomEvent.Reconnecting, checkAdmission);
    room.on(RoomEvent.Reconnected, checkAdmission);
    const events = [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected,
      RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished,
      RoomEvent.ActiveSpeakersChanged];
    for (const event of events) room.on(event, redraw);
    room.on(RoomEvent.ConnectionStateChanged, stateChanged);
    async function connect() {
      try {
        const tokenPath = call.tokenPath ?? '/api/hives/' + hiveId + '/channels/' + call.channelId + '/live-dev-token';
        const credentials = await api.post(tokenPath, {});
        if (!active) return;
        setCanPublish(credentials.canPublish === true);
        await room.connect(credentials.url, credentials.token);
        if (!active) await room.disconnect();
      } catch (failure) {
        if (active) {
          setStatus('disconnected');
          setError(failure?.data?.error || 'Could not connect to Hive Live. Check that the local media server is running.');
        }
      }
    }
    connect();
    return () => {
      active = false;
      for (const event of events) room.off(event, redraw);
      room.off(RoomEvent.ConnectionStateChanged, stateChanged);
      if (call.kind) {
        socket.off('room_access_changed', checkChangedAccess);
        socket.off('connect', checkAdmission);
      }
      room.off(RoomEvent.Reconnecting, checkAdmission);
      room.off(RoomEvent.Reconnected, checkAdmission);
      void room.disconnect();
    };
  }, [call.channelId, call.kind, call.tokenPath, hiveId, room]);

  const connected = status === 'connected';
  useEffect(() => {
    if (!connected) return;
    startedAt.current ??= Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [connected]);

  useEffect(() => {
    if (!connected || !showDevices || !navigator.mediaDevices?.enumerateDevices) return;
    let active = true;
    const refresh = () => navigator.mediaDevices.enumerateDevices()
      .then(entries => { if (active) setDevices(entries.filter(entry => entry.deviceId)); })
      .catch(() => { if (active) setDevices([]); });
    void refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    room.on(RoomEvent.LocalTrackPublished, refresh);
    return () => {
      active = false;
      navigator.mediaDevices.removeEventListener('devicechange', refresh);
      room.off(RoomEvent.LocalTrackPublished, refresh);
    };
  }, [connected, showDevices, room]);

  const local = room.localParticipant;
  const participants = [local, ...room.remoteParticipants.values()];
  const speaker = room.activeSpeakers[0];
  const orderedParticipants = speakerLayout && speaker
    ? [speaker, ...participants.filter(person => person.identity !== speaker.identity)]
    : participants;
  const duration = Math.floor(elapsed / 60) + ':' + String(elapsed % 60).padStart(2, '0');
  async function changeMedia(action) {
    setError('');
    try {
      await action();
      update(version => version + 1);
    } catch {
      setError('Could not start or change media. Check device permissions and availability.');
    }
  }

  return <section className="hl-panel" aria-label="Hive Live">
    <header>
      <strong>{call.name}</strong>
      <span role="status">{status} · {connected ? participants.length : 0} participants</span>
      {connected && <span aria-label="Call duration">{duration}</span>}
      <button type="button" onClick={() => setMinimized(value => !value)}>{minimized ? 'Expand call' : 'Minimize call'}</button>
    </header>
    {error && <p role="alert">{error}</p>}
    {connected && participants.map(person => {
      if (person === local) return null;
      const audio = person.getTrackPublication(Track.Source.Microphone)?.track;
      return audio ? <Media key={person.identity} audio track={audio} /> : null;
    })}
    {connected && !minimized && <div className={speakerLayout ? 'hl-grid hl-speaker-layout' : 'hl-grid'}>
      {orderedParticipants.map(person => {
        const camera = person.getTrackPublication(Track.Source.Camera);
        const screen = person.getTrackPublication(Track.Source.ScreenShare);
        const name = person === local ? 'You' : person.name || call.members[person.identity] || 'Hive member';
        return <article key={person.identity} className={person.isSpeaking ? 'hl-speaking' : ''}>
          {screen?.track && !screen.isMuted && <div><Media track={screen.track} muted={person === local} /><span>{name} is sharing</span></div>}
          {camera?.track && !camera.isMuted ? <Media track={camera.track} muted={person === local} /> : (
            <div className="hl-camera-off"><span aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>{voiceOnly ? 'Voice participant' : 'Camera off'}</div>
          )}
          <span>{name} · {person.isMicrophoneEnabled ? 'Mic on' : 'Muted'}{person.isSpeaking ? ' · Speaking' : ''}</span>
        </article>;
      })}
    </div>}
    <div className="hl-actions">
      {connected && canPublish && <>
        <button type="button" onClick={() => changeMedia(() => local.setMicrophoneEnabled(!local.isMicrophoneEnabled))}>
          {local.isMicrophoneEnabled ? 'Mute microphone' : 'Turn on microphone'}
        </button>
        {!voiceOnly && <button type="button" onClick={() => changeMedia(() => local.setCameraEnabled(!local.isCameraEnabled))}>
          {local.isCameraEnabled ? 'Turn off camera' : 'Turn on camera'}
        </button>}
        {!voiceOnly && navigator.mediaDevices?.getDisplayMedia && <button type="button"
          onClick={() => changeMedia(() => local.setScreenShareEnabled(!local.isScreenShareEnabled))}>
          {local.isScreenShareEnabled ? 'Stop sharing' : 'Share screen'}
        </button>}
      </>}
      {connected && <>
        <button type="button" onClick={() => changeMedia(() => room.startAudio())}>Enable call audio</button>
        {!minimized && <button type="button" aria-pressed={speakerLayout}
          onClick={() => setSpeakerLayout(value => !value)}>Speaker layout</button>}
        <button type="button" aria-expanded={showDevices}
          onClick={() => setShowDevices(value => !value)}>Media devices</button>
        {!minimized && onGroupInvite && <button type="button" onClick={async () => {
          if (inviteChoices) { setInviteChoices(null); return; }
          setError('');
          try {
            const result = await api.get('/api/dm/conversations');
            setInviteChoices(result.conversations.filter(item => item.status === 'active' &&
              Object.hasOwn(call.members, item.other.user_id) && !room.remoteParticipants.has(item.other.user_id)));
          } catch { setError('Could not load eligible conversations.'); }
        }}>Invite to group call</button>}
      </>}
      <button type="button" onClick={onLeave}>Leave call</button>
    </div>
    {connected && !minimized && onGroupInvite && inviteChoices && <div className="hl-actions">
      <label>Member to invite <select value={inviteChoice} onChange={event => setInviteChoice(event.target.value)}>
        <option value="">{inviteChoices.length ? 'Choose a member' : 'No existing eligible conversations'}</option>
        {inviteChoices.map(item => <option key={item.conversation_id} value={item.conversation_id}>{item.other.full_name}</option>)}
      </select></label>
      <button type="button" disabled={!inviteChoice} onClick={() => {
        onGroupInvite(inviteChoice, hiveId, call.channelId, local.isCameraEnabled ? 'video' : 'voice');
        setInviteChoices(null);
        setInviteChoice('');
      }}>Send invitation</button>
    </div>}
    {connected && showDevices && <fieldset className="hl-devices">
      <legend>Media devices</legend>
      {[
        ['audioinput', 'Microphone', canPublish],
        ['videoinput', 'Camera', canPublish && !voiceOnly],
        ['audiooutput', 'Speaker', typeof HTMLMediaElement.prototype.setSinkId === 'function'],
      ].filter(([, , supported]) => supported).map(([kind, label]) => {
        const options = devices.filter(device => device.kind === kind);
        return <label key={kind}>{label}
          <select disabled={!options.length} value={room.getActiveDevice(kind) ?? ''}
            onChange={event => changeMedia(() => room.switchActiveDevice(kind, event.target.value))}>
            <option value="" disabled>{options.length ? 'System default' : 'No devices available'}</option>
            {options.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>{device.label || label + ' ' + (index + 1)}</option>
            ))}
          </select>
        </label>;
      })}
    </fieldset>}
  </section>;
}
