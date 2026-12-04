import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { getDeletionCheck, deleteAccount, getEmailPrefs, updateEmailPrefs } from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';
import { requireTrustedOrigin } from '../middleware/accountOrigin.js';
import * as mfa from '../controllers/accountMfaController.js';
import * as security from '../controllers/accountSecurityController.js';

const router = Router();

const securityThrottle = rateLimit({
  windowMs: 15 * 60 * 1000, max: 12, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => req.userId + ':' + req.route.path,
  message: { error: 'Too many security changes. Try again in 15 minutes.' },
});

function securityHandler(handler) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await handler(req, res);
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error('[account security] request failed', error.code ?? error.name);
      res.status(500).json({ error: 'Could not complete this security request. Please try again.' });
    }
  };
}

router.get('/security', requireAuth, securityHandler(security.overview));
router.get('/security/activity', requireAuth, securityHandler(security.securityActivity));
router.get('/sessions', requireAuth, securityHandler(security.listSessions));
router.delete('/sessions/:sessionId', requireTrustedOrigin, requireAuth, securityThrottle, securityHandler(security.revokeSession));
router.post('/sessions/revoke-others', requireTrustedOrigin, requireAuth, securityThrottle, securityHandler(security.revokeOtherSessions));
router.post('/mfa/setup', requireTrustedOrigin, requireAuth, securityThrottle, securityHandler(mfa.setupMfa));
router.post('/mfa/verify', requireTrustedOrigin, requireAuth, securityThrottle, securityHandler(mfa.verifyMfaSetup));
router.post('/mfa/enable', requireTrustedOrigin, requireAuth, securityThrottle, securityHandler(mfa.enableMfa));
router.post('/mfa/disable', requireTrustedOrigin, requireAuth, securityThrottle, securityHandler(mfa.disableMfa));
router.post('/mfa/recovery/regenerate', requireTrustedOrigin, requireAuth, securityThrottle, securityHandler(mfa.regenerateRecoveryCodes));
router.post('/password/change', requireTrustedOrigin, requireAuth, securityThrottle, securityHandler(security.changePassword));
router.post('/email/change', requireTrustedOrigin, requireAuth, securityThrottle, securityHandler(security.requestEmailChange));
router.post('/email/verify', requireTrustedOrigin, requireAuth, securityThrottle, securityHandler(security.verifyEmailChange));
router.post('/email/cancel', requireTrustedOrigin, requireAuth, securityThrottle, securityHandler(security.cancelEmailChange));

// Re-auth (password attempts) lives behind this limiter — same shape as login's.
const deleteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts — try again in 15 minutes.' },
});

router.get('/deletion-check', requireAuth, getDeletionCheck);
router.post('/delete',        requireTrustedOrigin, requireAuth, deleteLimiter, deleteAccount);

router.get('/email-prefs',   requireAuth, getEmailPrefs);
router.patch('/email-prefs', requireAuth, updateEmailPrefs);

export default router;
