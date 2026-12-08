import * as mobile from '../controllers/mobileAuthController.js';
import { enabled } from '../lib/mobileSessions.js';
import { Router }    from 'express';
import rateLimit     from 'express-rate-limit';
import {
  register,
  login,
  logout,
  getMe,
  googleRedirect,
  googleCallback,
  resendVerification,
  verifyEmail,
  forgotPassword,
  resetPassword,
  submitConsent,
} from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// ── Rate limiters ─────────────────────────────────────────────────────────────

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,  // 1 hour
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many registration attempts — try again in an hour.' },
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,  // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts — try again in 15 minutes.' },
});

const forgotLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,  // 1 hour
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many password reset requests — try again in an hour.' },
});

const resetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,  // 1 hour
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many password reset attempts — try again in an hour.' },
});

// ── Routes ────────────────────────────────────────────────────────────────────

// Default off; disabled requests must not touch the new session table.
router.use('/mobile', (req,res,next) => enabled() ? next() : res.status(404).json({ error: 'Not found' }));
const refreshLimiter = rateLimit({ windowMs: 60_000, max: 60, standardHeaders: true, legacyHeaders: false });
router.post('/mobile/login', loginLimiter, mobile.login);
router.post('/mobile/register', registerLimiter, mobile.register);
router.post('/mobile/refresh', refreshLimiter, mobile.refresh);
router.post('/mobile/logout', refreshLimiter, mobile.logout);
const socialLimiter = rateLimit({ windowMs: 60_000, max: 20, standardHeaders: true, legacyHeaders: false });
router.post('/mobile/social/challenge', socialLimiter, mobile.socialChallenge);
router.post('/mobile/social/sign-in', socialLimiter, mobile.socialSignIn);
router.post('/mobile/social/link', socialLimiter, mobile.socialLink);

router.post('/register', registerLimiter, register);
router.post('/login',    loginLimiter,    login);
router.post('/logout',                   logout);
router.get('/me',        requireAuth,     getMe);

// Google OAuth (redirect-based, server-side callback)
router.get('/google',          googleRedirect);
router.get('/google/callback', googleCallback);

// Email verification
router.post('/verify-email',          verifyEmail);
const mobileResendLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false });
router.post('/resend-verification', (req,res,next) => req.headers.authorization ? mobileResendLimiter(req,res,next) : next(), requireAuth, resendVerification);

// Password reset
router.post('/forgot-password', forgotLimiter, forgotPassword);
router.post('/reset-password', resetLimiter,   resetPassword);

// Consent (18+ age floor closure) — the requireConsent gate's one exemption
// besides this whole /api/auth router.
router.post('/consent', requireAuth, submitConsent);

export default router;
