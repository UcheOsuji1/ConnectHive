import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { createSocialChallenge, verifySocialCredential } from '../lib/mobileSocialProviders.js';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.JWT_SECRET = randomBytes(48).toString('hex');
process.env.MOBILE_GOOGLE_IOS_CLIENT_ID = 'native.fixture.apps.googleusercontent.com';
process.env.MOBILE_GOOGLE_SERVER_CLIENT_ID = 'server.fixture.apps.googleusercontent.com';
process.env.MOBILE_APPLE_CLIENT_ID = 'app.truehive.mobile.fixture';

const google = new OAuth2Client();
google.getFederatedSignonCertsAsync = async () => ({
  certs: { fixture: keys.publicKey.export({ type: 'spki', format: 'pem' }) }, format: 'PEM',
});
const adapters = { google, appleKey: async kid => kid === 'fixture' ? keys.publicKey : undefined };
const now = () => Math.floor(Date.now() / 1000);
function token(provider, claims = {}, signingKey = keys.privateKey) {
  return jwt.sign({
    iss: provider === 'apple' ? 'https://appleid.apple.com' : 'https://accounts.google.com',
    aud: provider === 'apple' ? process.env.MOBILE_APPLE_CLIENT_ID : process.env.MOBILE_GOOGLE_IOS_CLIENT_ID,
    sub: 'verified-subject', email: 'verified@example.test', email_verified: true, exp: now() + 300, ...claims,
  }, signingKey, { algorithm: 'RS256', keyid: 'fixture' });
}

test('Google verifies signature, nonce-free native audience and identity, and rejects web-only assertions', async () => {
  const verify = idToken => verifySocialCredential({ provider: 'google', idToken, email: 'spoof@example.test' }, null, adapters);
  const native = await verify(token('google'));
  assert.equal(native.subject, 'verified-subject');
  assert.equal(native.email, 'verified@example.test');
  assert.equal(native.authoritativeEmail, false);
  assert.equal((await verify(token('google', { email: 'example@gmail.com' }))).authoritativeEmail, true);
  const serverAudience = process.env.MOBILE_GOOGLE_SERVER_CLIENT_ID;
  await verify(token('google', { aud: serverAudience, azp: process.env.MOBILE_GOOGLE_IOS_CLIENT_ID }));
  for (const bad of [
    token('google', { aud: 'other' }), token('google', { iss: 'https://other.invalid' }),
    token('google', { exp: now() - 3600 }), token('google', { aud: serverAudience }),
    token('google', {}, other.privateKey),
  ]) await assert.rejects(verify(bad), error => error.status === 401);
});

test('Apple requires a valid signature, bundle audience, expiration and matching actor-bound server nonce', async () => {
  const { nonce, challenge } = createSocialChallenge('apple', 'actor-fixture');
  const verify = (idToken, actor = 'actor-fixture') => verifySocialCredential({ provider: 'apple', idToken, challenge }, actor, adapters);
  const good = token('apple', { nonce, email_verified: 'true' });
  assert.equal((await verify(good)).appleNonce.value, nonce);
  await assert.rejects(verify(good, null), error => error.status === 401);
  for (const bad of [
    token('apple', { nonce: 'wrong' }), token('apple', { nonce, aud: 'other-bundle' }),
    token('apple', { nonce, exp: now() - 1 }), token('apple', { nonce, iss: 'https://other.invalid' }),
    token('apple', { nonce }, other.privateKey),
  ]) await assert.rejects(verify(bad), error => error.status === 401);
  assert.equal((await verify(token('apple', { nonce, email: undefined }))).email, null);
});
