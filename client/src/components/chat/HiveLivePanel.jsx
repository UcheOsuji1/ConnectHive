import { useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track } from 'livekit-client';
import { socket } from '../../lib/socket.js';
import { api, apiUrl } from '../../lib/api.js';
import ReportModal from '../ReportModal.jsx';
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
  const [moderationRole, setModerationRole] = useState(null);
  const [hostedGroup, setHostedGroup] = useState(null);
  const [moderationMessage, setModerationMessage] = useState('');
  const [reportTarget, setReportTarget] = useState(null);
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
    let reservationId;
    let group;
    let groupTimer;
    let releasePath = '/api/hives/' + hiveId + '/channels/' + call.channelId + '/live-release';
    function release() {
      if (!reservationId) return;
      const id = reservationId;
      reservationId = null;
      return api.post(releasePath,
        { reservationId: id }).catch(() => {});
    }
    function removed(event) {
      if (event.hive_id !== hiveId || event.channel_id !== (group?.channelId ?? call.channelId) ||
          (event.group_id ?? null) !== (group?.id ?? null)) return;
      setError('A room moderator removed you from this conversation.');
      void room.disconnect().finally(release);
    }
    function releaseOnPageHide() {
      if (!reservationId) return;
      void fetch(apiUrl(releasePath), {
        method: 'POST', credentials: 'include', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reservationId }),
      }).catch(() => {});
    }
    window.addEventListener('pagehide', releaseOnPageHide);
    socket.on('live_room_removed', removed);
    const redraw = () => { if (active) update(version => version + 1); };
    const stateChanged = state => { if (active) setStatus(state); };
    const checkAdmission = async () => {
      if (!call.kind || call.tokenPath) return;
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
    if (call.kind && !call.tokenPath) {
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
        const credentials = await api.post(tokenPath, { hosted: !call.kind && !call.tokenPath });
        reservationId = credentials.reservationId;
        releasePath = credentials.releasePath ?? releasePath;
        if (!active) {
          await release();
          return;
        }
        group = credentials.hostedGroup;
        setHostedGroup(group ?? null);
        if (group) {
          const groupPath = '/api/hives/' + hiveId + '/channels/' + group.channelId + '/live-groups/' + group.id;
          groupTimer = setInterval(async () => {
            try {
              const { hostId } = await api.get(groupPath);
              if (active) setHostedGroup({ ...group, hostId });
            } catch (error) {
              if (active && [403, 404].includes(error.status)) {
                clearInterval(groupTimer);
                setError('The hosted call has ended or is no longer available.');
                await room.disconnect();
              }
            }
          }, 4000);
        }
        setModerationRole(credentials.moderationRole ?? null);
        setCanPublish(credentials.canPublish === true);
        await room.connect(credentials.url, credentials.token);
        if (!active) await room.disconnect();
        await release();
      } catch (failure) {
        void release();
        if (active) {
          setStatus('disconnected');
          setError(failure?.data?.error || 'Could not connect to Hive Live. Check that the local media server is running.');
        }
      }
    }
    const start = setTimeout(connect, 0);
    return () => {
      active = false;
      clearTimeout(start);
      clearInterval(groupTimer);
      for (const event of events) room.off(event, redraw);
      room.off(RoomEvent.ConnectionStateChanged, stateChanged);
      if (call.kind && !call.tokenPath) {
        socket.off('room_access_changed', checkChangedAccess);
        socket.off('connect', checkAdmission);
      }
      room.off(RoomEvent.Reconnecting, checkAdmission);
      room.off(RoomEvent.Reconnected, checkAdmission);
      window.removeEventListener('pagehide', releaseOnPageHide);
      socket.off('live_room_removed', removed);
      void room.disconnect().finally(release);
    };
  }, [call.channelId, call.kind, call.tokenPath, hiveId, room]);

  const connected = status === 'connected';
  const signalingInterrupted = status === 'signalReconnecting';
  const hasMedia = connected || signalingInterrupted;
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

  async function moderate(person, action) {
    const channelId = hostedGroup?.channelId ?? call.channelId;
    if (action === 'remove' && !window.confirm('Remove this participant and block future joins to this room?')) return;
    setError('');
    setModerationMessage('');
    try {
      await api.post('/api/hives/' + hiveId + '/channels/' + channelId + '/live-moderation', {
        targetId: person.identity, action, groupId: hostedGroup?.id,
      });
      setModerationMessage('Moderation action recorded.');
    } catch (failure) {
      setError(failure?.data?.error || 'Unable to apply the moderation action.');
    }
  }

  const isHost = Boolean(hostedGroup && hostedGroup.hostId === room.localParticipant.identity);
  async function manageGroup(action, targetId) {
    const warning = action === 'end' ? 'End this call for everyone?' : 'Transfer host controls to this participant?';
    if (!window.confirm(warning)) return;
    try {
      const result = await api.patch('/api/hives/' + hiveId + '/channels/' + hostedGroup.channelId +
        '/live-groups/' + hostedGroup.id, { action, targetId });
      if (result.ended) {
        setModerationMessage('The hosted call has ended.');
        await room.disconnect();
      } else {
        setHostedGroup(current => ({ ...current, hostId: result.hostId }));
        setModerationMessage('Host controls transferred.');
      }
    } catch (failure) {
      setError(failure?.data?.error || 'Could not manage this call.');
    }
  }

  return <section className="hl-panel" aria-label="Hive Live">
    <header>
      <strong>{call.name}</strong>
      <span role="status">{signalingInterrupted ? 'reconnecting' : status}
        {hasMedia && ' · ' + participants.length + (participants.length === 1 ? ' participant' : ' participants')}</span>
      {connected && <span aria-label="Call duration">{duration}</span>}
      <button type="button" onClick={() => setMinimized(value => !value)}>{minimized ? 'Expand call' : 'Minimize call'}</button>
    </header>
    {error && <p role="alert">{error}</p>}
    {moderationMessage && <p aria-live="polite">{moderationMessage}</p>}
    {reportTarget && <ReportModal targetType="user" targetId={reportTarget.id} personName={reportTarget.name}
      onClose={() => setReportTarget(null)} onReported={() => {
        setReportTarget(null);
        setModerationMessage('Report submitted.');
      }} />}
    {hasMedia && participants.map(person => {
      if (person === local) return null;
      const audio = person.getTrackPublication(Track.Source.Microphone)?.track;
      return audio ? <Media key={person.identity} audio track={audio} /> : null;
    })}
    {hasMedia && !minimized && <div className={speakerLayout ? 'hl-grid hl-speaker-layout' : 'hl-grid'}>
      {orderedParticipants.map(person => {
        const camera = person.getTrackPublication(Track.Source.Camera);
        const screen = person.getTrackPublication(Track.Source.ScreenShare);
        const name = person === local ? 'You' : person.name || call.members[person.identity] || 'Hive member';
        const targetRole = call.memberRoles?.[person.identity];
        const canModerate = (moderationRole || isHost) && person !== local && targetRole !== 'owner' &&
          (moderationRole === 'owner' || targetRole !== 'admin');
        return <article key={person.identity} className={person.isSpeaking ? 'hl-speaking' : ''}>
          {screen?.track && !screen.isMuted && <div><Media track={screen.track} muted={person === local} /><span>{name} is sharing</span></div>}
          {camera?.track && !camera.isMuted ? <Media track={camera.track} muted={person === local} /> : (
            <div className="hl-camera-off"><span aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>{voiceOnly ? 'Voice participant' : 'Camera off'}</div>
          )}
          <span>{name} · {person.isMicrophoneEnabled ? 'Mic on' : 'Muted'}{person.isSpeaking ? ' · Speaking' : ''}</span>
          {(canModerate || (isHost && person !== local)) && <details>
            <summary>Actions for {name}</summary>
            <div className="hl-actions">
              {isHost && <button type="button" onClick={() => manageGroup('transfer', person.identity)}>Transfer host</button>}
              {canModerate && <>
              {person.isMicrophoneEnabled && <button type="button" onClick={() => moderate(person, 'mute')}>Mute participant</button>}
              <button type="button" onClick={() => moderate(person, 'restrict-microphone')}>Restrict microphone</button>
              <button type="button" onClick={() => moderate(person, 'restore-microphone')}>Restore microphone permission</button>
              {!voiceOnly && <>
                <button type="button" onClick={() => moderate(person, 'restore-camera')}>Restore camera permission</button>
                <button type="button" onClick={() => moderate(person, 'restore-screen')}>Restore screen-sharing permission</button>
                <button type="button" onClick={() => moderate(person, 'restrict-camera')}>Restrict camera</button>
                <button type="button" onClick={() => moderate(person, 'restrict-screen')}>Restrict screen sharing</button>
              </>}
              <button type="button" onClick={() => moderate(person, 'remove')}>Remove participant</button>
              <button type="button" onClick={() => setReportTarget({ id: person.identity, name })}>Report participant</button>
              </>}
            </div>
          </details>}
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
      {connected && isHost && <button type="button" onClick={() => manageGroup('end')}>End call for everyone</button>}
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
