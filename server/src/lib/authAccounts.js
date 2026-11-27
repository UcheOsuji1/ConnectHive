import bcrypt from 'bcryptjs';
import { query, getClient } from '../db/index.js';
import { sendVerificationEmail } from './email.js';
import { POLICY_VERSION, MIN_AGE, ageFromDob } from './policy.js';
import { generateToken, hashToken, isValidEmail } from './authTokens.js';
const SALT_ROUNDS = 10;
// Equalize unknown/Google-only credential checks without creating an account or
// changing the public invalid-credentials response or existing password hashes.
const dummyPasswordHash = bcrypt.hashSync('truehive-non-account-timing-check', SALT_ROUNDS);
export class AccountError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export async function _cancelPendingDeletionIfAny(userId) {
  const { rows: [u] } = await query(
    `SELECT account_status, deletion_requested_at FROM users WHERE user_id = $1`,
    [userId],
  );
  if (!u || u.account_status !== 'pending_deletion') return;

  const client = await getClient();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE hives
          SET hive_status = 'active', deleted_at = NULL, deleted_by = NULL, purge_after = NULL, updated_at = NOW()
        WHERE deleted_by = $1 AND hive_status = 'deleted' AND deleted_at >= $2`,
      [userId, u.deletion_requested_at],
    );
    await client.query(
      `UPDATE users
          SET account_status = 'active', deletion_requested_at = NULL, deletion_scheduled_for = NULL
        WHERE user_id = $1`,
      [userId],
    );
    await client.query('COMMIT');
    console.log(`[auth] login cancelled pending deletion for user ${userId} — account and any solo-owned Hives restored.`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[auth/_cancelPendingDeletionIfAny]', err);
    throw err;
  } finally {
    client.release();
  }
}

export async function _createVerificationToken(userId) {
  const rawToken  = generateToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await query('DELETE FROM auth_tokens WHERE user_id = $1 AND type = $2', [userId, 'email_verification']);
  await query(
    `INSERT INTO auth_tokens (user_id, type, token_hash, expires_at)
     VALUES ($1, 'email_verification', $2, $3)`,
    [userId, tokenHash, expiresAt],
  );
  return rawToken;
}

export async function registerAccount(input) {
    const { email, password, acceptedTerms, dateOfBirth, newsOptIn } = input ?? {};

    if (!email || !isValidEmail(email)) {
      throw new AccountError(400, 'A valid email address is required.');
    }
    if (!password || password.length < 8) {
      throw new AccountError(400, 'Password must be at least 8 characters.');
    }
    if (!acceptedTerms) {
      throw new AccountError(400, 'You must accept the Terms of Service and Privacy Policy.');
    }
    if (!dateOfBirth) {
      throw new AccountError(400, 'Date of birth is required.');
    }
    const age = ageFromDob(dateOfBirth);
    if (isNaN(age) || age < MIN_AGE) {
      throw new AccountError(400, `You must be at least ${MIN_AGE} years old to create an account.`);
    }

    const existing = await query('SELECT user_id FROM users WHERE email = $1', [email.toLowerCase()]);
    if (existing.rows.length > 0) {
      throw new AccountError(409, 'Email already registered.');
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    // newsOptIn is opt-in only — the checkbox is never pre-ticked (S2), so a
    // missing/false value here just leaves email_news at its schema default
    // (false) with no opted_in_at, same as never touching this at all.
    const newsOptInBool = newsOptIn === true;
    const { rows } = await query(
      `INSERT INTO users (email, password_hash, date_of_birth, terms_accepted_at, terms_policy_version,
                           email_news, email_news_opted_in_at)
       VALUES ($1, $2, $3, NOW(), $4, $5, CASE WHEN $5 THEN NOW() ELSE NULL END)
       RETURNING user_id, email, account_status, created_at, member_id, token_version`,
      [email.toLowerCase(), passwordHash, dateOfBirth, POLICY_VERSION, newsOptInBool],
    );
    const user = rows[0];

    // Send verification email (non-blocking — registration succeeds either way)
    _createVerificationToken(user.user_id)
      .then(rawToken => sendVerificationEmail(user.email, rawToken))
      .catch(e => console.error('[auth/register] verification email failed:', e.message));

    return user;
}

export async function authenticateAccount(input) {
    const { email, password } = input ?? {};

    if (!email || !password) {
      throw new AccountError(400, 'Email and password are required.');
    }

    const { rows } = await query(
      `SELECT user_id, email, password_hash, account_status, token_version
       FROM users WHERE email = $1`,
      [email.toLowerCase()],
    );
    const user = rows[0];

    const INVALID = 'Invalid credentials.';
    const match = await bcrypt.compare(password, user?.password_hash ?? dummyPasswordHash);
    // Google-only accounts still require their original provider.
    if (!user?.password_hash || !match) throw new AccountError(401, INVALID);

    if (user.account_status === 'suspended') {
      throw new AccountError(403, 'Your account is suspended. Contact hello@truehive.app.');
    }

    await _cancelPendingDeletionIfAny(user.user_id);
    if (user.account_status === 'pending_deletion') user.account_status = 'active';

    query('UPDATE users SET last_login = NOW() WHERE user_id = $1', [user.user_id])
      .catch(e => console.error('[auth/login] last_login update failed:', e.message));

    return user;
}
