import { useEffect, useRef, useState } from 'react';
import captureModule from './voiceCaptureWorklet.js?url&no-inline';

const RATE = 16000;
const LIMIT = 45;
const byteLength = 2;

function encodeWav(chunks, count) {
  const data = new ArrayBuffer(44 + count * byteLength);
  const output = new DataView(data);
  const write = (offset, value) => [...value].forEach((letter, index) => output.setUint8(offset + index, letter.charCodeAt(0)));
  write(0, 'RIFF');
  output.setUint32(4, data.byteLength - 8, true);
  write(8, 'WAVEfmt ');
  output.setUint32(16, 16, true);
  output.setUint16(20, 1, true);
  output.setUint16(22, 1, true);
  output.setUint32(24, RATE, true);
  output.setUint32(28, RATE * byteLength, true);
  output.setUint16(32, byteLength, true);
  output.setUint16(34, 16, true);
  write(36, 'data');
  output.setUint32(40, count * byteLength, true);
  let offset = 44;
  for (const chunk of chunks) {
    for (const sample of chunk) {
      const clipped = Math.max(-1, Math.min(1, sample));
      output.setInt16(offset, clipped * (clipped < 0 ? 32768 : 32767), true);
      offset += byteLength;
    }
  }
  return new File([data], 'Voice message.wav', { type: 'audio/wav' });
}

function release(session) {
  if (!session) return;
  if (session.node) {
    session.node.port.onmessage = null;
    session.node.disconnect();
  }
  session.stream?.getTracks().forEach(track => track.stop());
  if (session.context.state !== 'closed') void session.context.close().catch(() => {});
}

export function pauseOtherRecordings(event) {
  document.querySelectorAll('.hc-att-audio, .hc-voice-recorder audio').forEach(audio => {
    if (audio !== event.currentTarget && !audio.paused) audio.pause();
  });
}

export default function VoiceRecorder({ onAttach, onClose }) {
  const recording = useRef(null);
  const [state, setState] = useState('idle');
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState('');
  const startButton = useRef(null);
  const supported = Boolean(globalThis.AudioContext && globalThis.AudioWorkletNode && navigator.mediaDevices?.getUserMedia);

  useEffect(() => {
    startButton.current?.focus();
    return () => {
      release(recording.current);
      recording.current = null;
    };
  }, []);
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function stop(session) {
    if (recording.current !== session) return;
    recording.current = null;
    release(session);
    if (session.samples > 0) {
      setFile(encodeWav(session.chunks, session.samples));
      setState('preview');
    } else {
      setError('No microphone audio was captured.');
      setState('idle');
    }
  }

  async function start() {
    if (!supported || recording.current) return;
    setError('');
    setDuration(0);
    setState('requesting');
    let session;
    try {
      const context = new AudioContext({ sampleRate: RATE });
      session = { context, stream: null, node: null, chunks: [], samples: 0 };
      recording.current = session;
      const resumed = context.resume();
      // A denied microphone prompt can outlive audio context startup.
      void resumed.catch(() => {});
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      session.stream = stream;
      if (recording.current !== session) return release(session);
      await resumed;
      if (context.sampleRate !== RATE || !context.audioWorklet) throw new Error('Unsupported audio format');
      await context.audioWorklet.addModule(captureModule);
      if (recording.current !== session) return release(session);
      session.node = new AudioWorkletNode(context, 'truehive-voice-capture');
      const quiet = context.createGain();
      quiet.gain.value = 0;
      context.createMediaStreamSource(stream).connect(session.node);
      session.node.connect(quiet).connect(context.destination);
      stream.getAudioTracks()[0]?.addEventListener('ended', () => {
        if (recording.current !== session) return;
        stop(session);
        setError('The microphone disconnected.');
      }, { once: true });
      session.node.port.onmessage = ({ data }) => {
        if (recording.current !== session) return;
        const block = data.subarray(0, RATE * LIMIT - session.samples);
        session.chunks.push(block);
        session.samples += block.length;
        setDuration(Math.floor(session.samples / RATE));
        if (session.samples >= RATE * LIMIT) stop(session);
      };
      setState('recording');
    } catch {
      if (session && recording.current !== session) return;
      recording.current = null;
      release(session);
      setState('idle');
      setError('Could not start recording. Check your microphone and browser permissions.');
    }
  }

  return <section className="hc-voice-recorder" aria-label="Voice recording">
    {!supported && <p>Voice recording requires a supported browser and microphone access.</p>}
    {error && <p role="alert">{error}</p>}
    {state === 'idle' && <button ref={startButton} disabled={!supported} type="button" onClick={start}>Start recording</button>}
    {state === 'requesting' && <span role="status">Waiting for microphone permission</span>}
    {state === 'recording' && <>
      <span role="status">Recording</span>
      <span aria-label="Recording duration">{duration} / {LIMIT} seconds</span>
      <button type="button" onClick={() => stop(recording.current)}>Stop recording</button>
    </>}
    {state === 'preview' && <>
      <audio controls onPlay={pauseOtherRecordings} preload="metadata" src={preview} aria-label="Preview voice recording" />
      <button type="button" onClick={() => onAttach(file)}>Attach recording</button>
    </>}
    <button type="button" onClick={onClose}>{file ? 'Delete recording' : 'Cancel recording'}</button>
  </section>;
}
