import crypto from 'crypto';

export function isValidEmail(str) { return typeof str === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str); }
export function generateToken() { return crypto.randomBytes(32).toString('hex'); }
export function hashToken(rawToken) { return crypto.createHash('sha256').update(rawToken).digest('hex'); }
