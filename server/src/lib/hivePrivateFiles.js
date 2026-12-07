const textTypes = new Set(['text/plain', 'text/csv']);

export const privateFileNames = {
  'image/webp': 'image.webp',
  'audio/wav': 'audio.wav',
  'text/plain': 'document.txt',
  'text/csv': 'document.csv',
};

export function validatePrivateFile(bytes, type) {
  if (textTypes.has(type)) {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (!text.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) throw new Error('Invalid text.');
    return bytes;
  }
  // A canonical PCM WAV contains bounded sample data and no metadata or embedded chunks.
  if (type !== 'audio/wav' || bytes.length < 46 ||
      bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.readUInt32LE(4) !== bytes.length - 8 ||
      bytes.toString('ascii', 8, 16) !== 'WAVEfmt ' || bytes.readUInt32LE(16) !== 16 ||
      bytes.readUInt16LE(20) !== 1 || bytes.readUInt16LE(34) !== 16 ||
      bytes.toString('ascii', 36, 40) !== 'data' || bytes.readUInt32LE(40) !== bytes.length - 44) {
    throw new Error('Invalid PCM WAV.');
  }
  const channels = bytes.readUInt16LE(22);
  const rate = bytes.readUInt32LE(24);
  const frameSize = channels * 2;
  if (![1, 2].includes(channels) || rate < 8000 || rate > 48000 ||
      bytes.readUInt16LE(32) !== frameSize || bytes.readUInt32LE(28) !== rate * frameSize ||
      (bytes.length - 44) % frameSize !== 0) throw new Error('Invalid audio frames.');
  return bytes;
}

export function validateVoiceRecording(bytes) {
  validatePrivateFile(bytes, 'audio/wav');
  if (bytes.readUInt16LE(22) !== 1 || bytes.readUInt32LE(24) !== 16000 ||
      bytes.length > 44 + 45 * 16000 * 2) {
    throw new Error('Choose a mono 16 kHz recording of 45 seconds or less.');
  }
  return bytes;
}

export function servePrivateFile(req, res, item) {
  res.set('Cache-Control', 'private, no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cross-Origin-Resource-Policy', 'same-site');
  const download = req.query.download === '1' || item.mime_type.startsWith('text/');
  res.set('Content-Disposition', (download ? 'attachment' : 'inline') + '; filename="' + privateFileNames[item.mime_type] + '"');
  res.set('Content-Security-Policy', "default-src 'none'; sandbox");
  res.type(item.mime_type);
  const total = item.image.length;
  if (item.mime_type === 'audio/wav') {
    res.set('Accept-Ranges', 'bytes');
    if (req.get('Range')) {
      const ranges = req.range(total);
      if (!Array.isArray(ranges) || ranges.type !== 'bytes' || ranges.length !== 1) {
        return res.set('Content-Range', 'bytes */' + total).status(416).end();
      }
      const { start, end } = ranges[0];
      res.status(206).set('Content-Range', 'bytes ' + start + '-' + end + '/' + total);
      return res.set('Content-Length', String(end - start + 1)).end(item.image.subarray(start, end + 1));
    }
  }
  return res.set('Content-Length', String(total)).end(item.image);
}
