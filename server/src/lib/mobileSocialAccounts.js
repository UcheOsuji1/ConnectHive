import { getClient } from '../db/index.js';
import { AccountError } from './authAccounts.js';
import { hashToken, isValidEmail } from './authTokens.js';
import { ageFromDob, MIN_AGE, POLICY_VERSION } from './policy.js';

function failure(status, code, message) {
  return Object.assign(new AccountError(status, message), { code });
}

const conflict = () => failure(409, 'link_required', 'Sign in to your existing TrueHive account first, then link this provider from Account.');
const consentRequired = () => failure(428, 'social_consent_required', 'Confirm your date of birth and accept the current Terms and Privacy Policy.');
const unavailable = () => failure(403, 'account_unavailable', 'This TrueHive account is unavailable.');

function adultDob(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value &&
    ageFromDob(value) >= MIN_AGE;
}

function consent(input, storedDob) {
  if (input.acceptedTerms !== true || input.policyVersion !== POLICY_VERSION) throw consentRequired();
  if (storedDob) return;
  if (!adultDob(input.dateOfBirth)) throw failure(400, 'age_restricted', 'Enter a valid date of birth. You must be at least 18.');
}

function assertActive(user) {
  if (!user || user.account_status !== 'active') throw unavailable();
  if (user.date_of_birth && !(ageFromDob(user.date_of_birth) >= MIN_AGE)) {
    throw failure(403, 'age_restricted', 'You must be at least 18 to use TrueHive.');
  }
}

async function consumeAppleNonce(client, nonce) {
  if (!nonce) return;
  await client.query('DELETE FROM mobile_apple_used_nonces WHERE expires_at <= NOW()');
  const inserted = await client.query(
    `INSERT INTO mobile_apple_used_nonces (nonce_hash, expires_at)
     SELECT $1, $2 WHERE $2::timestamptz > NOW()
     ON CONFLICT DO NOTHING`,
    [hashToken(nonce.value), nonce.expiresAt],
  );
  if (!inserted.rowCount) throw failure(401, 'challenge_used', 'Restart Sign in with Apple to continue.');
}

export async function authorizeSocialAccount(identity, input, actor = null) {
  const { provider, subject, email, authoritativeEmail, appleNonce } = identity;
  const client = await getClient();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`mobile-social:${provider}:${subject}`]);
    if (actor) {
      const { rowCount } = await client.query(
        `SELECT 1 FROM mobile_auth_sessions WHERE id = $1 AND session_id = id AND user_id = $2
           AND revoked_at IS NULL AND expires_at > NOW() AND token_version = $3 FOR SHARE`,
        [actor.sessionId, actor.userId, actor.tokenVersion],
      );
      if (!rowCount) throw failure(401, 'session_expired', 'Sign in again before linking a provider.');
    }
    const { rows: [linked] } = await client.query(
      `SELECT u.* FROM auth_identities i JOIN users u USING (user_id)
       WHERE i.provider = $1 AND i.provider_user_id = $2 FOR UPDATE OF u`, [provider, subject],
    );
    let user = linked;
    if (actor) {
      if (linked && linked.user_id !== actor.userId) throw conflict();
      ({ rows: [user] } = await client.query('SELECT * FROM users WHERE user_id = $1 FOR UPDATE', [actor.userId]));
      assertActive(user);
      if (user.token_version !== actor.tokenVersion) throw unavailable();
      if (!user.date_of_birth || user.terms_policy_version !== POLICY_VERSION || !user.terms_accepted_at) throw consentRequired();
      await consumeAppleNonce(client, appleNonce);
      if (!linked) {
        if (!email || !isValidEmail(email)) throw failure(400, 'provider_email_required', 'The provider must supply a verified email.');
        const { rowCount } = await client.query('SELECT 1 FROM users WHERE lower(email) = $1 AND user_id <> $2', [email, user.user_id]);
        if (rowCount) throw conflict();
        await client.query('INSERT INTO auth_identities (user_id,provider,provider_user_id,email) VALUES ($1,$2,$3,$4)',
          [user.user_id, provider, subject, email]);
      }
    } else if (linked) {
      assertActive(user);
      const needsConsent = !user.date_of_birth || user.terms_policy_version !== POLICY_VERSION || !user.terms_accepted_at;
      if (needsConsent) consent(input, user.date_of_birth);
      await consumeAppleNonce(client, appleNonce);
      if (needsConsent) await client.query(
        `UPDATE users SET date_of_birth = COALESCE(date_of_birth, $2::date), terms_accepted_at = NOW(), terms_policy_version = $3
         WHERE user_id = $1`, [user.user_id, user.date_of_birth ? null : input.dateOfBirth, POLICY_VERSION],
      );
    } else {
      if (!email || !isValidEmail(email)) throw failure(400, 'provider_email_required', 'The provider must supply a verified email.');
      if ((await client.query('SELECT 1 FROM users WHERE lower(email) = $1', [email])).rowCount) throw conflict();
      consent(input, null);
      await consumeAppleNonce(client, appleNonce);
      ({ rows: [user] } = await client.query(
        `INSERT INTO users (email, password_hash, email_verified, date_of_birth, terms_accepted_at, terms_policy_version)
         VALUES ($1, NULL, $2, $3, NOW(), $4) RETURNING user_id, token_version`,
        [email, authoritativeEmail, input.dateOfBirth, POLICY_VERSION],
      ));
      await client.query('INSERT INTO auth_identities (user_id,provider,provider_user_id,email) VALUES ($1,$2,$3,$4)',
        [user.user_id, provider, subject, email]);
    }
    await client.query('COMMIT');
    return user;
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') throw conflict();
    throw error;
  } finally { client.release(); }
}
