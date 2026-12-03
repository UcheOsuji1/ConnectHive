import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { base32, decryptSecret, encryptSecret, hotp, matchingStep, mfaKey, recoveryCodes } from '../lib/accountMfa.js';

test('TOTP reference code matches and accepted time steps cannot be replayed', () => {
  const secret = Buffer.from('12345678901234567890');
  assert.equal(base32(secret), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(hotp(secret, 1), '287082');
  assert.equal(matchingStep(secret, '287082', -1, 59000), 1);
  assert.equal(matchingStep(secret, '287082', 1, 59000), null);
  assert.equal(matchingStep(secret, '287082', -1, 120000), null);
});

test('authenticator secrets are encrypted and bound to the account', () => {
  process.env.ACCOUNT_MFA_KEY = 'not-a-key';
  assert.equal(mfaKey(), null);
  process.env.ACCOUNT_MFA_KEY = randomBytes(32).toString('hex');
  const account = randomUUID();
  const secret = randomBytes(20);
  const ciphertext = encryptSecret(secret, account);
  assert.notEqual(encryptSecret(secret, account), ciphertext);
  assert.deepEqual(decryptSecret(ciphertext, account), secret);
  assert.throws(() => decryptSecret(ciphertext, randomUUID()));
});

test('recovery codes are unique, formatted 128-bit random values', () => {
  const codes = recoveryCodes();
  assert.equal(new Set(codes).size, 8);
  for (const code of codes) assert.match(code, /^[a-f0-9]{8}(?:-[a-f0-9]{8}){3}$/);
});
