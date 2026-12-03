import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const hashSecurityToken = value => createHash('sha256').update(value).digest('hex');

export function mfaKey() {
  const encoded = process.env.ACCOUNT_MFA_KEY;
  return /^[a-f0-9]{64}$/i.test(encoded ?? '') ? Buffer.from(encoded, 'hex') : null;
}

export function encryptSecret(secret, userId) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', mfaKey(), nonce);
  cipher.setAAD(Buffer.from(userId));
  return Buffer.concat([nonce, cipher.update(secret), cipher.final(), cipher.getAuthTag()]).toString('base64');
}

export function decryptSecret(encrypted, userId) {
  const value = Buffer.from(encrypted, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', mfaKey(), value.subarray(0, 12));
  decipher.setAAD(Buffer.from(userId));
  decipher.setAuthTag(value.subarray(-16));
  return Buffer.concat([decipher.update(value.subarray(12, -16)), decipher.final()]);
}

export function base32(bytes) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let output = '';
  let value = 0;
  let bits = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      output += alphabet[(value >>> bits) & 31];
    }
  }
  if (bits) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}

export function hotp(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const offset = digest.at(-1) & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}

export function matchingStep(secret, code, lastStep, now = Date.now()) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / 30000);
  for (const step of [current, current - 1, current + 1]) {
    if (step > lastStep && step >= 0 && timingSafeEqual(Buffer.from(hotp(secret, step)), Buffer.from(code))) return step;
  }
  return null;
}

export function recoveryCodes() {
  return Array.from({ length: 8 }, () => randomBytes(16).toString('hex').match(/.{8}/g).join('-'));
}
