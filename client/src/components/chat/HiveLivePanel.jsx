import { useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track } from 'livekit-client';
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

export default function HiveLivePanel({ hiveId, call, onLeave }) {
  const [room] = useState(() => new Room());
  const [status, setStatus] = useState('connecting');
  const [error, setError] = useState('');
  const [canPublish, setCanPublish] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [, update] = useState(0);

  useEffect(() => {
    let active = true;
    const redraw = () => { if (active) update(version => version + 1); };
    const stateChanged = state => { if (active) setStatus(state); };
    const events = [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected,
      RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished,
      RoomEvent.ActiveSpeakersChanged];
    for (const event of events) room.on(event, redraw);
    room.on(RoomEvent.ConnectionStateChanged, stateChanged);
    async function connect() {
      try {
        const credentials = await api.post('/api/hives/' + hiveId + '/channels/' + call.channelId + '/live-dev-token', {});
        if (!active) return;
        setCanPublish(credentials.canPublish === true);
        await room.connect(credentials.url, credentials.token);
        if (!active) await room.disconnect();
      } catch {
        if (active) {
          setStatus('disconnected');
          setError('Could not connect to Hive Live. Check that the local media server is running.');
        }
      }
    }
    connect();
    return () => {
      active = false;
      for (const event of events) room.off(event, redraw);
      room.off(RoomEvent.ConnectionStateChanged, stateChanged);
      void room.disconnect();
    };
  }, [call.channelId, hiveId, room]);

  const local = room.localParticipant;
  const participants = [local, ...room.remoteParticipants.values()];
  const connected = status === 'connected';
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
      <button type="button" onClick={() => setMinimized(value => !value)}>{minimized ? 'Expand call' : 'Minimize call'}</button>
    </header>
    {error && <p role="alert">{error}</p>}
    {connected && participants.map(person => {
      if (person === local) return null;
      const audio = person.getTrackPublication(Track.Source.Microphone)?.track;
      return audio ? <Media key={person.identity} audio track={audio} /> : null;
    })}
    {connected && !minimized && <div className="hl-grid">
      {participants.map(person => {
        const camera = person.getTrackPublication(Track.Source.Camera);
        const screen = person.getTrackPublication(Track.Source.ScreenShare);
        const name = person === local ? 'You' : person.name || call.members[person.identity] || 'Hive member';
        return <article key={person.identity} className={person.isSpeaking ? 'hl-speaking' : ''}>
          {screen?.track && !screen.isMuted && <div><Media track={screen.track} muted={person === local} /><span>{name} is sharing</span></div>}
          {camera?.track && !camera.isMuted ? <Media track={camera.track} muted={person === local} /> : <div className="hl-camera-off">Camera off</div>}
          <span>{name} · {person.isMicrophoneEnabled ? 'Mic on' : 'Muted'}{person.isSpeaking ? ' · Speaking' : ''}</span>
        </article>;
      })}
    </div>}
    <div className="hl-actions">
      {connected && canPublish && <>
        <button type="button" onClick={() => changeMedia(() => local.setMicrophoneEnabled(!local.isMicrophoneEnabled))}>
          {local.isMicrophoneEnabled ? 'Mute microphone' : 'Turn on microphone'}
        </button>
        <button type="button" onClick={() => changeMedia(() => local.setCameraEnabled(!local.isCameraEnabled))}>
          {local.isCameraEnabled ? 'Turn off camera' : 'Turn on camera'}
        </button>
        {navigator.mediaDevices?.getDisplayMedia && <button type="button"
          onClick={() => changeMedia(() => local.setScreenShareEnabled(!local.isScreenShareEnabled))}>
          {local.isScreenShareEnabled ? 'Stop sharing' : 'Share screen'}
        </button>}
        <button type="button" onClick={() => changeMedia(() => room.startAudio())}>Enable call audio</button>
      </>}
      <button type="button" onClick={onLeave}>Leave call</button>
    </div>
  </section>;
}
