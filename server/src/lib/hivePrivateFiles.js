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
