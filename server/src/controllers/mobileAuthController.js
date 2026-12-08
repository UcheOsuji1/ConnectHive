import { createSocialChallenge, verifySocialCredential } from '../lib/mobileSocialProviders.js';
import { authorizeSocialAccount } from '../lib/mobileSocialAccounts.js';
import { registerAccount, authenticateAccount, AccountError } from '../lib/authAccounts.js';
import { createSession, rotateSession, revokeSession, mobileIdentity, SessionError } from '../lib/mobileSessions.js';

export function handler(action) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    // Never use ambient browser cookies on mobile session endpoints.
    if (req.cookies?.token) return res.status(400).json({ error: 'Use the native authentication client.' });
    try { return await action(req, res); }
    catch (error) {
      if (error instanceof AccountError || error instanceof SessionError) return res.status(error.status).json({ error: error.message, code: error.code });
      // No raw DB, credential, token, or request-body logging.
      return res.status(503).json({ error: 'Authentication is temporarily unavailable. Please try again.' });
    }
  };
}
function input(req) {
  const body = req.body ?? {};
  if (typeof body.email !== 'string' || body.email.length > 320 || typeof body.password !== 'string' || body.password.length > 1024) throw new AccountError(400, 'Enter your email and password.');
  return body;
}
export const login = handler(async (req, res) => {
  const user = await authenticateAccount(input(req));
  return res.json(await createSession(user));
});
export const register = handler(async (req, res) => {
  const body = input(req);
  if (body.acceptedTerms !== true || typeof body.dateOfBirth !== 'string') throw new AccountError(400, 'Date of birth and acceptance of the Terms and Privacy Policy are required.');
  const user = await registerAccount(body);
  return res.status(201).json(await createSession(user));
});
export const refresh = handler(async (req, res) => res.json(await rotateSession(req.body?.refreshToken, req.body?.rotationId)));
export const logout = handler(async (req, res) => { await revokeSession(req.body?.refreshToken); return res.json({ ok: true }); });

export const socialChallenge = handler(async (req, res) => {
  const actor = req.headers.authorization ? await mobileIdentity(req) : null;
  return res.json(createSocialChallenge(req.body?.provider, actor?.userId ?? null));
});
export const socialSignIn = handler(async (req, res) => {
  const identity = await verifySocialCredential(req.body);
  const user = await authorizeSocialAccount(identity, req.body);
  return res.json(await createSession(user));
});
export const socialLink = handler(async (req, res) => {
  const actor = await mobileIdentity(req);
  if (!actor) throw new SessionError();
  const identity = await verifySocialCredential(req.body, actor.userId);
  await authorizeSocialAccount(identity, req.body, actor);
  return res.json({ ok: true });
});
