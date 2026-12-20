import bcrypt       from 'bcryptjs';
import crypto        from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import { query, getClient } from '../db/index.js';
import {
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendPasswordChangedEmail,
  sendAccountDeletionEmail,
  sendAccountSecurityEmail,
} from '../lib/email.js';
import { accountDevice, accountTransaction, createAccountSession, readAccountSession, recentlyAuthenticated, securityEvent, sessionCookie as COOKIE_OPTS, setAccountSession } from '../lib/accountSessions.js';
import { consumeMfaChallenge, requireMfaChallenge } from './accountMfaController.js';
import { disconnectAccountSession, disconnectUserSockets }  from '../realtime/socket.js';
import { financialBlockers, assertNoFinancialBlockers, hasPlus } from '../lib/billingStore.js';
import { BILLING_DELETE_MESSAGE } from '../lib/billingPolicy.js';
import { POLICY_VERSION, MIN_AGE, ageFromDob } from '../lib/policy.js';
import { isWaitlistOn, createEntry, recordReferral, creditReferral, checkReferralTiers, letIn } from '../lib/siteWaitlist.js';
import { resolveCode as resolveHiveInviteCode, trySkipSpot, getPendingInvite } from '../lib/hiveInvites.js';
import { siteAdminEmails } from '../lib/siteAdmin.js';
import { appOnboardingV2For } from '../lib/appOnboardingAccess.js';
import { profileFinishedSql } from '../lib/profileFinished.js';

// ── Constants ─────────────────────────────────────────────────────────────────

const SALT_ROUNDS = 10;
const isProd       = process.env.NODE_ENV === 'production';
const CLIENT_URL   = process.env.CLIENT_URL;

// Sign-in history (Prompt 91) — fire-and-forget on every successful sign-in
// path (password login, Google sign-in, the auto sign-in after email
// verification). Never awaited by a caller: a failed insert here must never
// turn a successful sign-in into a failed one.
function recordSignIn(userId, method) {
  query('INSERT INTO sign_in_events (user_id, method) VALUES ($1, $2)', [userId, method])
    .catch(err => console.error('[auth] sign_in_events insert failed:', err.message));
}

// Short-lived cookie used only during the OAuth redirect round-trip.
const STATE_COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  secure:   isProd,
  maxAge:   10 * 60 * 1000, // 10 minutes
  path:     '/',
};

const googleClient = new OAuth2Client(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI,
);

// ── Helpers ───────────────────────────────────────────────────────────────────

function isValidEmail(str) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str);
}

async function startSession(req, res, userId, version, kind, fresh = true) {
  const device = accountDevice(req);
  const { session, notifyAddress } = await accountTransaction(async client => {
    const { rows: [account] } = await client.query(
      'SELECT email, email_verified FROM users WHERE user_id = $1 AND token_version = $2 FOR UPDATE', [userId, version],
    );
    const canNotify = account?.email_verified && kind.startsWith('login_') && device !== 'Unknown device';
    const seen = canNotify && await client.query(
      `SELECT 1 FROM account_security_events WHERE user_id = $1 AND device = $2
       AND kind IN ('registered', 'login_password', 'login_google')
       AND created_at > NOW() - interval '90 days' LIMIT 1`, [userId, device],
    );
    const session = await createAccountSession(client, userId, version, device, fresh);
    await securityEvent(client, userId, kind, device);
    return { session, notifyAddress: canNotify && !seen.rowCount ? account.email : null };
  });
  setAccountSession(res, session);
  if (notifyAddress) {
    void sendAccountSecurityEmail(notifyAddress, 'New sign-in', 'Your TrueHive account signed in using ' + device + '.')
      .catch(() => console.error('[auth] sign-in notification delivery failed'));
  }
}

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

// A login while account_status = 'pending_deletion' cancels the deletion —
// the account and any solo-owned Hives it soft-deleted come back. Only Hives
// deleted by THIS deletion event are restored (deleted_at >= the moment this
// deletion was requested), so a Hive the user deleted independently via
// deleteHive, before ever requesting account deletion, is never touched.
async function _cancelPendingDeletionIfAny(userId) {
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

async function _createVerificationToken(userId) {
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

// ── register ──────────────────────────────────────────────────────────────────

export async function register(req, res) {
  try {
    const { email, password, acceptedTerms, dateOfBirth, newsOptIn, ref, hiveInvite } = req.body ?? {};

    if (!email || !isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }
    if (!password || password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }
    if (!acceptedTerms) {
      return res.status(400).json({ error: 'You must accept the Terms of Service and Privacy Policy.' });
    }
    if (!dateOfBirth) {
      return res.status(400).json({ error: 'Date of birth is required.' });
    }
    const age = ageFromDob(dateOfBirth);
    if (isNaN(age) || age < MIN_AGE) {
      return res.status(400).json({ error: `You must be at least ${MIN_AGE} years old to create an account.` });
    }

    const existing = await query('SELECT user_id FROM users WHERE email = $1', [email.toLowerCase()]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'Email already registered.' });
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    // newsOptIn is opt-in only — the checkbox is never pre-ticked (S2), so a
    // missing/false value here just leaves email_news at its schema default
    // (false) with no opted_in_at, same as never touching this at all.
    const newsOptInBool = newsOptIn === true;

    // Waitlist (Prompt 89): site admins are always 'active'; everyone else
    // gets 'waiting' while the setting is on. Insert + waitlist entry happen
    // in one transaction so a half-created account never exists.
    let toWaitlist = (await isWaitlistOn()) && !siteAdminEmails().includes(email.toLowerCase());

    // Hive invite link (Prompt 90) — resolved before the transaction opens;
    // trySkipSpot itself still runs inside it, atomically with the insert.
    const inviteHive = hiveInvite ? await resolveHiveInviteCode(hiveInvite) : null;

    let user;
    let skippedLine = false;
    const client = await getClient();
    try {
      await client.query('BEGIN');

      if (inviteHive && toWaitlist) {
        const spot = await trySkipSpot(client, inviteHive.hive_id);
        if (spot) { toWaitlist = false; skippedLine = true; }
      }

      const { rows } = await client.query(
        `INSERT INTO users (email, password_hash, date_of_birth, terms_accepted_at, terms_policy_version,
                             email_news, email_news_opted_in_at, access_status)
         VALUES ($1, $2, $3, NOW(), $4, $5, CASE WHEN $5 THEN NOW() ELSE NULL END, $6)
         RETURNING user_id, email, account_status, created_at, member_id, token_version, access_status`,
        [email.toLowerCase(), passwordHash, dateOfBirth, POLICY_VERSION, newsOptInBool, toWaitlist ? 'waiting' : 'active'],
      );
      user = rows[0];

      if (toWaitlist) {
        await createEntry(client, user.user_id, { refCode: ref });
      } else if (skippedLine) {
        // Same shape a normal waitlist→let-in takes (site_waitlist row,
        // then flipped), so this person shows up in the admin "recently
        // let in" list with reason 'hive_invite' — just compressed into
        // one request instead of two. No verified email yet, hence the
        // explicit opt-out; no "You're in" screen/email either, since
        // letIn() itself never sends one (only its admin-batch callers do).
        await createEntry(client, user.user_id, { refCode: ref });
        await letIn(client, [user.user_id], { reason: 'hive_invite', batchId: null, requireVerifiedEmail: false });
        await client.query(`UPDATE site_waitlist SET youre_in_seen_at = NOW() WHERE user_id = $1`, [user.user_id]);
      } else if (ref) {
        await recordReferral(client, user.user_id, ref);
      }

      if (inviteHive) {
        await client.query(
          `INSERT INTO hive_invite_joins (hive_id, user_id, skipped_line) VALUES ($1, $2, $3)
           ON CONFLICT (hive_id, user_id) DO UPDATE SET skipped_line = EXCLUDED.skipped_line`,
          [inviteHive.hive_id, user.user_id, skippedLine],
        );
        await client.query(
          `INSERT INTO pending_hive_invites (user_id, hive_id) VALUES ($1, $2)
           ON CONFLICT (user_id) DO UPDATE SET hive_id = EXCLUDED.hive_id, created_at = NOW()`,
          [user.user_id, inviteHive.hive_id],
        );
      }

      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
    }

    // Send verification email (non-blocking — registration succeeds either way)
    _createVerificationToken(user.user_id)
      .then(rawToken => sendVerificationEmail(user.email, rawToken))
      .catch(e => console.error('[auth/register] verification email failed:', e.message));

    await startSession(req, res, user.user_id, user.token_version, 'registered', false);

    return res.status(201).json({
      user: {
        userId:        user.user_id,
        email:         user.email,
        accountStatus: user.account_status,
        accessStatus:  user.access_status,
        createdAt:     user.created_at,
        memberId:      user.member_id,
        emailVerified: false,
      },
    });
  } catch (err) {
    console.error('[auth/register]', err);
    return res.status(500).json({ error: 'Registration failed — please try again.' });
  }
}

// ── login ─────────────────────────────────────────────────────────────────────

export async function login(req, res) {
  try {
    const { email, password } = req.body ?? {};

    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password || password.length > 4096) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const { rows } = await query(
      `SELECT user_id, email, password_hash, account_status, token_version
       FROM users WHERE email = $1`,
      [email.toLowerCase()],
    );
    const user = rows[0];

    const INVALID = 'Invalid credentials.';
    if (!user) return res.status(401).json({ error: INVALID });

    // Google-only accounts have no password — must not be able to log in here.
    if (!user.password_hash) return res.status(401).json({ error: INVALID });

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      void query(`INSERT INTO account_security_events (user_id, kind, device)
        SELECT $1, 'login_failed', $2 WHERE NOT EXISTS (
          SELECT 1 FROM account_security_events WHERE user_id = $1 AND kind = 'login_failed'
            AND created_at > NOW() - interval '15 minutes')`, [user.user_id, accountDevice(req)])
        .catch(() => console.error('[auth] failed sign-in event was not recorded'));
      return res.status(401).json({ error: INVALID });
    }

    if (user.account_status === 'suspended') {
      return res.status(403).json({ error: 'Your account is suspended. Contact hello@truehive.app.' });
    }

    if (await requireMfaChallenge(res, user.user_id, user.token_version, 'password', 'default')) {
      return res.status(202).json({ mfaRequired: true });
    }
    await _cancelPendingDeletionIfAny(user.user_id);
    if (user.account_status === 'pending_deletion') user.account_status = 'active';

    query('UPDATE users SET last_login = NOW() WHERE user_id = $1', [user.user_id])
      .catch(e => console.error('[auth/login] last_login update failed:', e.message));
    recordSignIn(user.user_id, 'password');

    await startSession(req, res, user.user_id, user.token_version, 'login_password');

    return res.json({
      user: {
        userId:        user.user_id,
        email:         user.email,
        accountStatus: user.account_status,
      },
    });
  } catch (err) {
    console.error('[auth/login]', err);
    return res.status(500).json({ error: 'Login failed — please try again.' });
  }
}

// ── logout ────────────────────────────────────────────────────────────────────

export async function completeMfaLogin(req, res) {
  res.set('Cache-Control', 'no-store');
  try {
    const user = await consumeMfaChallenge(req, res);
    if (!user) return res.status(401).json({ error: 'The code or sign-in request was not accepted. Try a current code or start sign-in again.' });
    await _cancelPendingDeletionIfAny(user.user_id);
    await startSession(req, res, user.user_id, user.token_version, user.method === 'google' ? 'login_google' : 'login_password');
    query('UPDATE users SET last_login = NOW() WHERE user_id = $1', [user.user_id]).catch(() => {});
    recordSignIn(user.user_id, user.method);
    const destinations = { delete: '/settings?confirmDelete=1', email: '/settings/security?view=email', mfa: '/settings/security?view=mfa', home: '/home' };
    return res.json({ next: destinations[user.destination] ?? null });
  } catch {
    return res.status(503).json({ error: 'Could not complete sign-in. Please try again.' });
  }
}

export async function logout(req, res) {
  res.clearCookie('token', COOKIE_OPTS);
  try {
    const session = await readAccountSession(req.cookies?.token).catch(error => {
      if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') return null;
      throw error;
    });
    if (session?.sid) {
      await query('DELETE FROM account_sessions WHERE user_id = $1 AND session_id = $2', [session.userId, session.sid]);
      disconnectAccountSession(session.sid);
    } else if (session) {
      await query('UPDATE users SET token_version = token_version + 1 WHERE user_id = $1 AND token_version = $2',
        [session.userId, session.tokenVersion]);
      disconnectUserSockets(session.userId);
    }
    return res.json({ message: 'Logged out.' });
  } catch {
    return res.status(503).json({ error: 'The browser was signed out, but session revocation could not be confirmed.' });
  }
}

// ── getMe ─────────────────────────────────────────────────────────────────────

export async function getMe(req, res) {
  try {
    const userId = req.userId;

    const userResult = await query(
      `SELECT user_id, email, account_status, access_status, created_at, member_id, email_verified, exclude_from_stats
       FROM users WHERE user_id = $1`,
      [userId],
    );
    if (!userResult.rows.length) {
      return res.status(404).json({ error: 'User not found.' });
    }
    const user = userResult.rows[0];

    const waitlistEntryResult = await query(
      `SELECT status, youre_in_seen_at FROM site_waitlist WHERE user_id = $1`,
      [userId],
    );
    const waitlistEntry = waitlistEntryResult.rows[0];
    const youreInPending = Boolean(waitlistEntry && waitlistEntry.status === 'let_in' && !waitlistEntry.youre_in_seen_at);

    const profileResult = await query(
      `SELECT profile_id, full_name, profile_photo_url, ${profileFinishedSql('profiles')} AS finished
       FROM profiles WHERE user_id = $1 LIMIT 1`,
      [userId],
    );
    const profile = profileResult.rows[0];
    const profileFinished = Boolean(profile?.finished);

    const journeyResult = await query(
      `SELECT status, current_screen FROM app_onboarding_journeys WHERE user_id = $1`,
      [userId],
    );
    const journey = journeyResult.rows[0];
    const appOnboardingV2 = await appOnboardingV2For(user);
    const onboardingStatus = journey?.status ?? 'none';
    const onboardingNeeded = appOnboardingV2 && user.access_status !== 'waiting' &&
      onboardingStatus !== 'completed' && !profileFinished;

    const hiveResult = await query(
      `SELECT hive_member_id FROM hive_members
       WHERE user_id = $1 AND membership_status = 'active'
       LIMIT 1`,
      [userId],
    );

    const googleResult = await query(
      `SELECT id FROM auth_identities WHERE user_id = $1 AND provider = 'google' LIMIT 1`,
      [userId],
    );

    const pending = await getPendingInvite(userId);
    const isPlus = await hasPlus(userId);

    return res.json({
      user: {
        userId:          user.user_id,
        email:           user.email,
        accountStatus:   user.account_status,
        accessStatus:    user.access_status,
        youreInPending,
        createdAt:       user.created_at,
        memberId:        user.member_id,
        emailVerified:   user.email_verified,
        hasProfile:      Boolean(profile),
        hasActiveHive:   hiveResult.rows.length > 0,
        fullName:        profile?.full_name         ?? null,
        profilePhotoUrl: profile?.profile_photo_url ?? null,
        hasGoogle:       googleResult.rows.length > 0,
        pendingHiveInvite: pending ? { code: pending.code, hiveId: pending.hiveId, hiveName: pending.hiveName } : null,
        isSiteAdmin:     siteAdminEmails().includes(user.email.toLowerCase()),
        appOnboardingV2,
        profileFinished,
        onboarding: {
          status: onboardingStatus,
          currentScreen: journey?.current_screen ?? null,
          needed: onboardingNeeded,
        },
        isPlus,
      },
    });
  } catch (err) {
    console.error('[auth/me]', err);
    return res.status(500).json({ error: 'Failed to fetch user.' });
  }
}

// ── Google OAuth ──────────────────────────────────────────────────────────────

export async function googleRedirect(req, res) {
  if (!process.env.GOOGLE_CLIENT_ID) {
    return res.status(503).json({ error: 'Google sign-in is not configured on this server.' });
  }
  const state = crypto.randomBytes(16).toString('hex');
  res.cookie('oauth_state', state, STATE_COOKIE_OPTS);

  // Only the literal value is ever accepted — never a URL. Accepting an
  // arbitrary redirect target from a query string here would be an open
  // redirect the moment googleCallback trusted it back.
  const intent = ['confirm-delete', 'confirm-email', 'confirm-mfa'].includes(req.query?.intent) ? req.query.intent : null;
  if (intent) {
    const session = await readAccountSession(req.cookies?.token).catch(() => null);
    if (!session) return res.redirect(`${CLIENT_URL}/login`);
    res.cookie('oauth_intent', intent, STATE_COOKIE_OPTS);
    res.cookie('oauth_account', session.userId, STATE_COOKIE_OPTS);
  } else {
    res.clearCookie('oauth_intent', STATE_COOKIE_OPTS);
    res.clearCookie('oauth_account', STATE_COOKIE_OPTS);
  }

  // Waitlist referral code (Prompt 89) — validated to the exact 8-character
  // shape and stored in a cookie, same as intent above. Never a URL.
  if (typeof req.query?.ref === 'string' && /^[A-Za-z0-9]{8}$/.test(req.query.ref)) {
    res.cookie('oauth_ref', req.query.ref, STATE_COOKIE_OPTS);
  }

  // Hive invite link (Prompt 90) — same shape check, same short-lived
  // cookie pattern as ref above.
  if (typeof req.query?.hi === 'string' && /^[A-Za-z0-9]{8}$/.test(req.query.hi)) {
    res.cookie('oauth_hi', req.query.hi, STATE_COOKIE_OPTS);
  }

  const url = googleClient.generateAuthUrl({
    access_type: 'offline',
    scope:       ['openid', 'email', 'profile'],
    state,
    ...(intent ? { prompt: 'select_account' } : {}),
  });
  return res.redirect(url);
}

export async function googleCallback(req, res) {
  const { code, state } = req.query;
  const storedState     = req.cookies?.oauth_state;

  // CSRF guard — reject if state param is absent or doesn't match the cookie.
  if (!state || !storedState || state !== storedState) {
    return res.redirect(`${CLIENT_URL}/login?error=oauth_state_mismatch`);
  }
  res.clearCookie('oauth_state', { ...STATE_COOKIE_OPTS, maxAge: 0 });

  // Read and clear unconditionally — whatever happens next, this single-use
  // cookie doesn't survive the round trip either way.
  const confirmDelete = req.cookies?.oauth_intent === 'confirm-delete';
  const confirmEmail = req.cookies?.oauth_intent === 'confirm-email';
  const confirmMfa = req.cookies?.oauth_intent === 'confirm-mfa';
  const expectedAccount = req.cookies?.oauth_account;
  res.clearCookie('oauth_account', { ...STATE_COOKIE_OPTS, maxAge: 0 });
  res.clearCookie('oauth_intent', { ...STATE_COOKIE_OPTS, maxAge: 0 });
  const postLoginUrl = confirmDelete ? `${CLIENT_URL}/settings?confirmDelete=1`
    : confirmEmail ? `${CLIENT_URL}/settings/security?view=email`
      : confirmMfa ? `${CLIENT_URL}/settings/security?view=mfa` : `${CLIENT_URL}/home`;

  const oauthRef = req.cookies?.oauth_ref;
  res.clearCookie('oauth_ref', { ...STATE_COOKIE_OPTS, maxAge: 0 });

  const oauthHi = req.cookies?.oauth_hi;
  res.clearCookie('oauth_hi', { ...STATE_COOKIE_OPTS, maxAge: 0 });

  try {
    const { tokens } = await googleClient.getToken(code);

    const ticket = await googleClient.verifyIdToken({
      idToken:  tokens.id_token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const gPayload = ticket.getPayload();

    // CRITICAL: the server never trusts email from the browser.
    // We read it from Google's verified response only.
    // Never match an existing account by email unless the provider asserts it is verified.
    if (!gPayload.email_verified) {
      return res.redirect(`${CLIENT_URL}/login?error=google_email_unverified`);
    }

    const googleId = gPayload.sub;
    const email    = gPayload.email.toLowerCase();
    const name     = gPayload.name ?? null;

    // 1. This Google account already linked to a TrueHive account?
    const { rows: identityRows } = await query(
      `SELECT u.user_id, u.token_version, u.account_status
       FROM auth_identities ai
       JOIN users u ON u.user_id = ai.user_id
       WHERE ai.provider = 'google' AND ai.provider_user_id = $1`,
      [googleId],
    );

    if (confirmDelete || confirmEmail || confirmMfa) {
      const currentSession = await readAccountSession(req.cookies?.token).catch(() => null);
      if (!expectedAccount || currentSession?.userId !== expectedAccount || identityRows[0]?.user_id !== expectedAccount) {
        return res.redirect(`${CLIENT_URL}/login?error=oauth_account_mismatch`);
      }
    }
    if (identityRows.length > 0 && identityRows[0].account_status === 'suspended') {
      return res.redirect(`${CLIENT_URL}/login?error=account_suspended`);
    }

    if (identityRows.length > 0) {
      const { user_id, token_version } = identityRows[0];
      const destination = confirmDelete ? 'delete' : confirmEmail ? 'email' : confirmMfa ? 'mfa' : 'home';
      if (await requireMfaChallenge(res, user_id, token_version, 'google', destination)) {
        return res.redirect(`${CLIENT_URL}/login?mfa=1`);
      }
      await _cancelPendingDeletionIfAny(user_id);
      query('UPDATE users SET last_login = NOW() WHERE user_id = $1', [user_id]).catch(() => {});
      recordSignIn(user_id, 'google');
      await startSession(req, res, user_id, token_version, 'login_google');
      return res.redirect(postLoginUrl);
    }

    // 2. Does a TrueHive account with this email already exist?
    const { rows: userRows } = await query(
      'SELECT user_id, token_version, account_status FROM users WHERE email = $1',
      [email],
    );

    if (userRows.length || confirmDelete) return res.redirect(`${CLIENT_URL}/login?error=oauth_failed`);
    let userId;
    let tokenVersion;
    // 3. No existing account — create one (no password, email pre-verified).
    // Consent is recorded here because the "Sign up with Google" button on the
    // signup page is gated behind the Terms checkbox (client-side). The consent
    // timestamp and policy version are stored so the record exists server-side.
    let toWaitlist = (await isWaitlistOn()) && !siteAdminEmails().includes(email);

    const inviteHive = oauthHi ? await resolveHiveInviteCode(oauthHi) : null;

    const client = await getClient();
    let skippedLine = false;
    try {
      await client.query('BEGIN');

      if (inviteHive && toWaitlist) {
        const spot = await trySkipSpot(client, inviteHive.hive_id);
        if (spot) { toWaitlist = false; skippedLine = true; }
      }

      const { rows: [newUser] } = await client.query(
        `INSERT INTO users (email, password_hash, email_verified, terms_accepted_at, terms_policy_version, access_status)
         VALUES ($1, NULL, TRUE, NOW(), $2, $3)
         RETURNING user_id, token_version`,
        [email, POLICY_VERSION, toWaitlist ? 'waiting' : 'active'],
      );
      userId       = newUser.user_id;
      tokenVersion = newUser.token_version;

      await client.query(
        `INSERT INTO auth_identities (user_id, provider, provider_user_id, email)
         VALUES ($1, 'google', $2, $3)`,
        [userId, googleId, email],
      );

      // Pre-fill profile with name from Google.
      if (name) {
        await client.query(
          'INSERT INTO profiles (user_id, full_name) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [userId, name],
        );
      }

      if (toWaitlist) {
        await createEntry(client, userId, { refCode: oauthRef });
      } else if (skippedLine) {
        await createEntry(client, userId, { refCode: oauthRef });
        await letIn(client, [userId], { reason: 'hive_invite', batchId: null, requireVerifiedEmail: false });
        await client.query(`UPDATE site_waitlist SET youre_in_seen_at = NOW() WHERE user_id = $1`, [userId]);
      } else if (oauthRef) {
        await recordReferral(client, userId, oauthRef);
      }
      // Google emails are verified at creation, so a credited friend
      // counts immediately regardless of waitlist status — no separate
      // verify-email step for them. Safe unconditionally: a no-op when
      // there's nothing to credit.
      await creditReferral(client, userId);

      if (inviteHive) {
        await client.query(
          `INSERT INTO hive_invite_joins (hive_id, user_id, skipped_line) VALUES ($1, $2, $3)
           ON CONFLICT (hive_id, user_id) DO UPDATE SET skipped_line = EXCLUDED.skipped_line`,
          [inviteHive.hive_id, userId, skippedLine],
        );
        await client.query(
          `INSERT INTO pending_hive_invites (user_id, hive_id) VALUES ($1, $2)
           ON CONFLICT (user_id) DO UPDATE SET hive_id = EXCLUDED.hive_id, created_at = NOW()`,
          [userId, inviteHive.hive_id],
        );
      }

      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
    }

    recordSignIn(userId, 'google');
    await startSession(req, res, userId, tokenVersion, 'login_google');
    return res.redirect(toWaitlist ? `${CLIENT_URL}/waitlist` : postLoginUrl);

  } catch (err) {
    console.error('[auth/googleCallback]', err);
    return res.redirect(`${CLIENT_URL}/login?error=oauth_failed`);
  }
}

// ── Email verification ────────────────────────────────────────────────────────

export async function resendVerification(req, res) {
  try {
    const { rows } = await query(
      'SELECT email, email_verified FROM users WHERE user_id = $1',
      [req.userId],
    );
    if (!rows.length) return res.status(404).json({ error: 'User not found.' });
    if (rows[0].email_verified) return res.json({ message: 'Email already verified.' });

    const rawToken = await _createVerificationToken(req.userId);
    sendVerificationEmail(rows[0].email, rawToken)
      .catch(e => console.error('[auth/resendVerification] email failed:', e.message));

    return res.json({ message: 'Verification email sent.' });
  } catch (err) {
    console.error('[auth/resendVerification]', err);
    return res.status(500).json({ error: 'Failed to send verification email.' });
  }
}

export async function verifyEmail(req, res) {
  try {
    const { token: rawToken } = req.body ?? {};
    if (typeof rawToken !== 'string' || !/^[a-f0-9]{64}$/.test(rawToken)) {
      return res.status(400).json({ error: 'This verification link is invalid or has expired.' });
    }

    const tokenHash = hashToken(rawToken);
    const { rows } = await query(
      `SELECT id, user_id, used_at, expires_at
       FROM auth_tokens
       WHERE token_hash = $1 AND type = 'email_verification'`,
      [tokenHash],
    );

    if (!rows.length || rows[0].used_at || new Date(rows[0].expires_at) < new Date()) {
      return res.status(400).json({ error: 'This verification link is invalid or has expired.' });
    }

    const { id: tokenId, user_id: userId } = rows[0];

    const client = await getClient();
    try {
      await client.query('BEGIN');
      await client.query('SELECT user_id FROM users WHERE user_id = $1 FOR UPDATE', [userId]);
      const consumed = await client.query(
        'UPDATE auth_tokens SET used_at = NOW() WHERE id = $1 AND used_at IS NULL AND expires_at > NOW()', [tokenId],
      );
      if (!consumed.rowCount) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'This verification link is invalid or has expired.' });
      }
      await client.query('UPDATE users SET email_verified = TRUE WHERE user_id = $1', [userId]);
      // Credit whoever referred this user (now that their email is verified),
      // and separately re-check this user's OWN tier in case they already
      // had 10+ credits of their own as an inviter while still unverified.
      await creditReferral(client, userId);
      await checkReferralTiers(client, userId);
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
    }

    recordSignIn(userId, 'verify');
    return res.json({ message: 'Email verified.' });
  } catch (err) {
    console.error('[auth/verifyEmail]', err);
    return res.status(500).json({ error: 'Verification failed — please try again.' });
  }
}

// ── Password reset ────────────────────────────────────────────────────────────

export async function forgotPassword(req, res) {
  const RESPONSE = { message: 'If an account with that email exists, a reset link has been sent.' };
  const { email } = req.body ?? {};

  // Respond immediately — uniform response time prevents user-existence enumeration
  // regardless of whether the email is registered or not.
  res.json(RESPONSE);

  if (typeof email !== 'string' || !isValidEmail(email)) return;

  // Token work happens asynchronously after the response is already sent.
  try {
    const rawToken = generateToken();
    const emailAddress = email.trim().toLowerCase();
    const sent = await accountTransaction(async client => {
      const { rows: [user] } = await client.query(
        "SELECT user_id FROM users WHERE email = $1 AND password_hash IS NOT NULL AND account_status IN ('active', 'pending_deletion') FOR UPDATE",
        [emailAddress],
      );
      if (!user) return false;
      await client.query("DELETE FROM auth_tokens WHERE user_id = $1 AND type = 'password_reset'", [user.user_id]);
      await client.query(
        `INSERT INTO auth_tokens (user_id, type, token_hash, expires_at)
         VALUES ($1, 'password_reset', $2, NOW() + interval '1 hour')`, [user.user_id, hashToken(rawToken)],
      );
      return true;
    });
    if (sent) await sendPasswordResetEmail(emailAddress, rawToken);
  } catch (err) {
    console.error('[auth/forgotPassword] request failed', err.code ?? err.name);
  }
}

export async function resetPassword(req, res) {
  try {
    const { token: rawToken, password } = req.body ?? {};

    if (typeof rawToken !== 'string' || !/^[a-f0-9]{64}$/.test(rawToken) || typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72) {
      return res.status(400).json({ error: 'Token and a password of at least 8 characters are required.' });
    }

    const tokenHash = hashToken(rawToken);
    // Join users to get email for the post-reset notification.
    const { rows } = await query(
      `SELECT at.id, at.user_id, at.used_at, at.expires_at, u.email
       FROM auth_tokens at
       JOIN users u ON u.user_id = at.user_id
       WHERE at.token_hash = $1 AND at.type = 'password_reset'`,
      [tokenHash],
    );

    if (!rows.length || rows[0].used_at || new Date(rows[0].expires_at) < new Date()) {
      return res.status(400).json({ error: 'This reset link is invalid or has expired.' });
    }

    const { id: tokenId, user_id: userId, email } = rows[0];
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    const changed = await accountTransaction(async client => {
      const { rowCount } = await client.query("SELECT user_id FROM users WHERE user_id = $1 AND password_hash IS NOT NULL AND account_status IN ('active', 'pending_deletion') FOR UPDATE", [userId]);
      if (!rowCount) return false;
      const consumed = await client.query('UPDATE auth_tokens SET used_at = NOW() WHERE id = $1 AND used_at IS NULL AND expires_at > NOW()', [tokenId]);
      if (!consumed.rowCount) return false;
      await client.query('UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE user_id = $2', [passwordHash, userId]);
      await client.query("DELETE FROM auth_tokens WHERE user_id = $1 AND type = 'password_reset'", [userId]);
      await client.query('DELETE FROM account_sessions WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM pending_account_emails WHERE user_id = $1', [userId]);
      await securityEvent(client, userId, 'password_reset', accountDevice(req));
      return true;
    });
    if (!changed) return res.status(400).json({ error: 'This reset link is invalid or has expired.' });
    disconnectUserSockets(userId);

    // Notify the account owner that their password changed (non-blocking).
    sendPasswordChangedEmail(email)
      .catch(e => console.error('[auth/resetPassword] notification email failed:', e.message));

    return res.json({ message: 'Password updated. Please log in with your new password.' });
  } catch (err) {
    console.error('[auth/resetPassword]', err);
    return res.status(500).json({ error: 'Password reset failed — please try again.' });
  }
}

// ── Account deletion ──────────────────────────────────────────────────────────

const ACCOUNT_PURGE_GRACE_DAYS = 30;
// Hives this user owns with no other active member — these get soft-deleted
// alongside the account, the same way leaveHive archives a sole owner's Hive.
async function _soloOwnedHives(userId, db = { query }) {
  const { rows } = await db.query(
    `SELECT h.hive_id, h.hive_name
       FROM hive_members hm
       JOIN hives h ON h.hive_id = hm.hive_id AND h.hive_status = 'active'
      WHERE hm.user_id = $1 AND hm.role = 'owner' AND hm.membership_status = 'active'
        AND NOT EXISTS(SELECT 1 FROM hive_monetization m WHERE m.hive_id=h.hive_id)
        AND NOT EXISTS (
          SELECT 1 FROM hive_members hm2
           WHERE hm2.hive_id = h.hive_id AND hm2.user_id != $1 AND hm2.membership_status = 'active'
        )`,
    [userId],
  );
  return rows;
}

// Hives this user owns WITH other active members — account deletion refuses
// to silently empty-out a community of other people as a side effect of one
// person leaving. They must transfer ownership or delete the Hive themselves
// (deleteHive) first.
async function _ownershipBlockers(userId, db = { query }) {
  const { rows } = await db.query(
    `SELECT h.hive_id, h.hive_name,
            COUNT(*) FILTER (WHERE hm2.user_id != $1)::int AS other_members
       FROM hive_members hm
       JOIN hives h ON h.hive_id = hm.hive_id AND h.hive_status = 'active'
       JOIN hive_members hm2 ON hm2.hive_id = hm.hive_id AND hm2.membership_status = 'active'
      WHERE hm.user_id = $1 AND hm.role = 'owner' AND hm.membership_status = 'active'
      GROUP BY h.hive_id, h.hive_name
     HAVING COUNT(*) FILTER (WHERE hm2.user_id != $1) > 0`,
    [userId],
  );
  return rows;
}

export async function getDeletionCheck(req, res) {
  try {
    const userId = req.userId;
    const { rows: [user] } = await query(
      `SELECT password_hash FROM users WHERE user_id = $1`,
      [userId],
    );
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const [blockers, soloOwnedHives] = await Promise.all([
      _ownershipBlockers(userId),
      _soloOwnedHives(userId),
    ]);

    const reauthRequired = recentlyAuthenticated(req.accountSession) ? null : (user.password_hash ? 'password' : 'google');

    const paidBlockers = await financialBlockers(userId);
    const { rows: recurring } = await query(`SELECT 1 FROM billing_subscriptions WHERE user_id=$1 AND status NOT IN ('canceled','expired','incomplete_expired','refunded') AND NOT cancel_at_period_end`, [userId]);
    res.json({ blockers, soloOwnedHives, reauthRequired, paidBlockers, billingMessage: paidBlockers.length ? BILLING_DELETE_MESSAGE : recurring.length ? 'Cancel your subscriptions in Billing & Subscriptions before deleting your account.' : null, canDelete: blockers.length === 0 && paidBlockers.length === 0 && recurring.length === 0 });
  } catch (err) {
    console.error('[auth/getDeletionCheck]', err);
    res.status(500).json({ error: 'Failed to check deletion eligibility.' });
  }
}

export async function deleteAccount(req, res) {
  try {
    const userId = req.userId;
    const { password, confirm } = req.body ?? {};
    if (confirm !== true) return res.status(400).json({ error: 'Confirm that you want to delete your account.' });

    const { rows: [user] } = await query(
      `SELECT email, password_hash, account_status FROM users WHERE user_id = $1`,
      [userId],
    );
    if (!user) return res.status(404).json({ error: 'User not found.' });
    if (user.account_status === 'pending_deletion') {
      return res.status(400).json({ error: 'Your account is already scheduled for deletion.' });
    }

    if (!recentlyAuthenticated(req.accountSession)) {
      if (user.password_hash) {
        if (!password) {
          return res.status(403).json({ error: 'Confirm your password to continue.', reauth: 'password' });
        }
        const match = await bcrypt.compare(password, user.password_hash);
        if (!match) return res.status(403).json({ error: 'Incorrect password.', reauth: 'password' });
      } else {
        return res.status(403).json({ error: 'Please sign in again with Google to continue.', reauth: 'google' });
      }
    }

    if ((await financialBlockers(userId)).length) return res.status(409).json({ error: BILLING_DELETE_MESSAGE });
    const blockers = await _ownershipBlockers(userId);
    if (blockers.length) {
      return res.status(400).json({
        error: 'Transfer ownership or delete these Hives before deleting your account.',
        blockers,
      });
    }

    let soloHives;
    const scheduledFor = new Date(Date.now() + ACCOUNT_PURGE_GRACE_DAYS * 24 * 60 * 60 * 1000);

    const client = await getClient();
    try {
      await client.query('BEGIN');
      const locked = await client.query("SELECT user_id FROM users WHERE user_id=$1 AND token_version=$2 AND account_status='active' FOR UPDATE", [userId, req.accountSession.tokenVersion]);
      if (!locked.rowCount) throw Object.assign(new Error('Please sign in again.'), { status: 401 });
      if (req.accountSession.sid) {
        const session = await client.query('SELECT session_id FROM account_sessions WHERE user_id=$1 AND session_id=$2 AND expires_at > NOW() FOR UPDATE', [userId, req.accountSession.sid]);
        if (!session.rowCount) throw Object.assign(new Error('Please sign in again.'), { status: 401 });
      }
      await client.query(`SELECT h.hive_id FROM hives h JOIN hive_members hm USING (hive_id)
       WHERE hm.user_id = $1 AND hm.role = 'owner' AND hm.membership_status = 'active' AND h.hive_status = 'active'
       ORDER BY h.hive_id FOR UPDATE OF h`, [userId]);
      if ((await _ownershipBlockers(userId, client)).length) {
        throw Object.assign(new Error('Transfer ownership or delete your shared Hives before deleting your account.'), { status: 409 });
      }
      soloHives = await _soloOwnedHives(userId, client);
      await assertNoFinancialBlockers(userId, client);
      const recurring = await client.query(`SELECT 1 FROM billing_subscriptions WHERE user_id=$1
        AND status NOT IN ('canceled','expired','incomplete_expired','refunded') AND NOT cancel_at_period_end`, [userId]);
      if (recurring.rowCount) {
        throw Object.assign(new Error('Cancel your subscriptions in Billing & Subscriptions before deleting your account.'), { status: 409 });
      }
      for (const h of soloHives) {
        await client.query(
          `UPDATE hives
              SET hive_status = 'deleted', deleted_at = NOW(), deleted_by = $2,
                  purge_after = NOW() + INTERVAL '${ACCOUNT_PURGE_GRACE_DAYS} days', updated_at = NOW()
            WHERE hive_id = $1`,
          [h.hive_id, userId],
        );
      }
      await client.query(
        `UPDATE users
            SET account_status = 'pending_deletion', deletion_requested_at = NOW(),
                deletion_scheduled_for = NOW() + INTERVAL '${ACCOUNT_PURGE_GRACE_DAYS} days',
                token_version = token_version + 1
          WHERE user_id = $1`,
        [userId],
      );
      await client.query('DELETE FROM account_sessions WHERE user_id = $1', [userId]);
      await client.query('DELETE FROM pending_account_emails WHERE user_id = $1', [userId]);
      await securityEvent(client, userId, 'account_deletion_requested', accountDevice(req));
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
    }

    disconnectUserSockets(userId);
    res.clearCookie('token', COOKIE_OPTS);

    sendAccountDeletionEmail(user.email, scheduledFor)
      .catch(e => console.error('[auth/deleteAccount] email failed:', e.message));

    res.json({ deleted: true, scheduledFor, soloHivesDeleted: soloHives.length });
  } catch (err) {
    console.error('[auth/deleteAccount]', err);
    if (err.status) return res.status(err.status).json({ error: err.message });
    res.status(500).json({ error: 'Failed to delete account.' });
  }
}

// ── Consent (18+ age floor closure, POLICY_VERSION v2) ───────────────────────
// Closes requireConsent's gate for an account missing date_of_birth (every
// pre-existing account, plus every Google signup — OAuth never asked for a
// birth date) or still on an older terms_policy_version.
export async function submitConsent(req, res) {
  try {
    const { dateOfBirth, acceptedTerms, newsOptIn } = req.body ?? {};
    if (!dateOfBirth) {
      return res.status(400).json({ error: 'Date of birth is required.' });
    }
    if (!acceptedTerms) {
      return res.status(400).json({ error: 'You must accept the Terms of Service and Privacy Policy.' });
    }
    const age = ageFromDob(dateOfBirth);
    if (isNaN(age) || age < MIN_AGE) {
      return res.status(400).json({ error: `You must be at least ${MIN_AGE} years old to use TrueHive.` });
    }

    await query(
      `UPDATE users SET date_of_birth = $2, terms_accepted_at = NOW(), terms_policy_version = $3
        WHERE user_id = $1`,
      [req.userId, dateOfBirth, POLICY_VERSION],
    );

    // Same opt-in-only rule as register — only ever flips email_news TRUE
    // here (never clears it), so resubmitting this form with the box
    // unticked can't silently undo an opt-in made elsewhere (Settings).
    if (newsOptIn === true) {
      await query(
        `UPDATE users SET email_news = TRUE, email_news_opted_in_at = NOW() WHERE user_id = $1`,
        [req.userId],
      );
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('[auth/submitConsent]', err);
    res.status(500).json({ error: 'Failed to save your details.' });
  }
}

// ── Email preferences (S1) ───────────────────────────────────────────────────
// Joining/digest/news flags, read and written from Account & Settings.
// Turning news on stamps email_news_opted_in_at; turning it off clears the
// flag but deliberately leaves that timestamp in place as a log of when the
// opt-in happened, and logs the opt-out loudly for the same reason.
export async function getEmailPrefs(req, res) {
  try {
    const { rows: [row] } = await query(
      `SELECT email_joins, email_digest, email_news FROM users WHERE user_id = $1`,
      [req.userId],
    );
    if (!row) return res.status(404).json({ error: 'User not found.' });
    res.json({
      prefs: {
        emailJoins:  row.email_joins,
        emailDigest: row.email_digest,
        emailNews:   row.email_news,
      },
    });
  } catch (err) {
    console.error('[auth/getEmailPrefs]', err);
    res.status(500).json({ error: 'Failed to load your email preferences.' });
  }
}

const EMAIL_PREF_FIELDS = { emailJoins: 'email_joins', emailDigest: 'email_digest', emailNews: 'email_news' };

export async function updateEmailPrefs(req, res) {
  try {
    const updates = {};
    for (const [bodyKey, column] of Object.entries(EMAIL_PREF_FIELDS)) {
      if (typeof req.body?.[bodyKey] === 'boolean') updates[column] = req.body[bodyKey];
    }
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'No valid fields to update.' });
    }

    if ('email_news' in updates) {
      const { rows: [before] } = await query(`SELECT email_news FROM users WHERE user_id = $1`, [req.userId]);
      if (before?.email_news && !updates.email_news) {
        console.log(`[account/updateEmailPrefs] user ${req.userId} opted out of TrueHive news (opted_in_at timestamp preserved).`);
      }
    }

    const setClauses = [];
    const vals = [];
    let i = 1;
    for (const [column, value] of Object.entries(updates)) {
      setClauses.push(`${column} = $${i}`);
      vals.push(value);
      i++;
      if (column === 'email_news' && value === true) {
        setClauses.push(`email_news_opted_in_at = NOW()`);
      }
    }
    vals.push(req.userId);

    const { rows: [row] } = await query(
      `UPDATE users SET ${setClauses.join(', ')} WHERE user_id = $${i}
       RETURNING email_joins, email_digest, email_news`,
      vals,
    );

    res.json({
      prefs: {
        emailJoins:  row.email_joins,
        emailDigest: row.email_digest,
        emailNews:   row.email_news,
      },
    });
  } catch (err) {
    console.error('[auth/updateEmailPrefs]', err);
    res.status(500).json({ error: 'Failed to save your email preferences.' });
  }
}
