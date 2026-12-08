import { createPublicKey, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { AccountError } from './authAccounts.js';
import { POLICY_VERSION } from './policy.js';

const google = new OAuth2Client();
const appleIssuer = 'https://appleid.apple.com';
const noncePurpose = 'truehive-mobile-apple-challenge';
let appleKeys = new Map();
let appleKeysUntil = 0;
let appleRefresh;
const invalid = () => new AccountError(401, 'Provider authentication could not be verified.');
const unavailable = () => new AccountError(503, 'This sign-in provider is unavailable.');

function challengeSecret() {
  if (!process.env.JWT_SECRET) throw unavailable();
  return process.env.JWT_SECRET;
}

export function createSocialChallenge(provider, userId = null) {
  if (provider === 'google' && process.env.MOBILE_GOOGLE_IOS_CLIENT_ID) return { policyVersion: POLICY_VERSION };
  if (provider !== 'apple' || !process.env.MOBILE_APPLE_CLIENT_ID) throw unavailable();
  const nonce = randomBytes(32).toString('hex');
  const challenge = jwt.sign({ nonce, userId, purpose: noncePurpose }, challengeSecret(), {
    algorithm: 'HS256', audience: noncePurpose, expiresIn: '10m',
  });
  return { nonce, challenge, policyVersion: POLICY_VERSION };
}

async function appleKey(kid) {
  if (Date.now() >= appleKeysUntil) {
    appleRefresh ??= (async () => {
      const response = await fetch(appleIssuer + '/auth/keys', {
        signal: AbortSignal.timeout(5000), redirect: 'error',
      });
      if (!response.ok) throw unavailable();
      const { keys } = await response.json();
      appleKeys = new Map(keys.filter(key => key.kty === 'RSA' && key.alg === 'RS256' && key.use === 'sig')
        .map(key => [key.kid, createPublicKey({ key, format: 'jwk' })]));
      appleKeysUntil = Date.now() + 5 * 60_000;
    })().finally(() => { appleRefresh = undefined; });
    await appleRefresh;
  }
  return appleKeys.get(kid);
}

// Pass injectable provider adapters in tests while exercising claim verification.
export async function verifySocialCredential(body, userId = null, providers = { google, appleKey }) {
  const { provider, idToken, challenge } = body ?? {};
  if (typeof idToken !== 'string' || idToken.length > 12_000 || !['google', 'apple'].includes(provider)) throw invalid();
  let payload, appleNonce;
  if (provider === 'google') {
    const iosClient = process.env.MOBILE_GOOGLE_IOS_CLIENT_ID;
    if (!iosClient) throw unavailable();
    try {
      const webClient = process.env.MOBILE_GOOGLE_SERVER_CLIENT_ID;
      const ticket = await providers.google.verifyIdToken({ idToken, audience: webClient ? [iosClient, webClient] : iosClient });
      payload = ticket.getPayload();
      if (!payload || !['https://accounts.google.com', 'accounts.google.com'].includes(payload.iss) ||
          (payload.aud !== iosClient && (!webClient || payload.aud !== webClient || payload.azp !== iosClient)) ||
          (payload.azp && payload.azp !== iosClient)) throw invalid();
    } catch { throw invalid(); }
  } else {
    const audience = process.env.MOBILE_APPLE_CLIENT_ID;
    if (!audience) throw unavailable();
    if (typeof challenge !== 'string' || challenge.length > 2048) throw invalid();
    let expected;
    try {
      expected = jwt.verify(challenge, challengeSecret(), { algorithms: ['HS256'], audience: noncePurpose });
    } catch { throw invalid(); }
    if (expected.purpose !== noncePurpose || expected.userId !== userId || typeof expected.nonce !== 'string') throw invalid();
    const header = jwt.decode(idToken, { complete: true })?.header;
    if (header?.alg !== 'RS256' || typeof header.kid !== 'string' || header.kid.length > 100) throw invalid();
    const key = await providers.appleKey(header.kid).catch(() => { throw unavailable(); });
    if (!key) throw invalid();
    try {
      payload = jwt.verify(idToken, key, { algorithms: ['RS256'], issuer: appleIssuer, audience });
    } catch { throw invalid(); }
    if (payload.nonce !== expected.nonce) throw invalid();
    appleNonce = { value: expected.nonce, expiresAt: new Date(expected.exp * 1000) };
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 255 ||
      !Number.isInteger(payload.exp) || payload.exp <= Date.now() / 1000) throw invalid();
  const emailVerified = payload.email_verified === true || provider === 'apple' && payload.email_verified === 'true';
  const email = emailVerified && typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : null;
  return { provider, subject: payload.sub, email, appleNonce,
    authoritativeEmail: Boolean(email && (provider === 'apple' || email.endsWith('@gmail.com') || payload.hd)) };
}
