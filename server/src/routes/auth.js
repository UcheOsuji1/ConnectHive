import { Router }    from 'express';
import rateLimit     from 'express-rate-limit';
import {
  register,
  login,
  completeMfaLogin,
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
import { requireTrustedOrigin } from '../middleware/accountOrigin.js';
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
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts — try again in 15 minutes.' },
});

const mfaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many verification attempts. Try again in 15 minutes.' },
});

const resendVerificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 4,
  keyGenerator: req => req.userId,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many verification emails. Try again in 15 minutes.' },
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

router.post('/register', registerLimiter, register);
router.post('/login',    loginLimiter,    login);
router.post('/mfa', requireTrustedOrigin, mfaLimiter, completeMfaLogin);
router.post('/logout',                   logout);
router.get('/me',        requireAuth,     getMe);

// Google OAuth (redirect-based, server-side callback)
router.get('/google',          googleRedirect);
router.get('/google/callback', googleCallback);

// Email verification
router.post('/verify-email',          verifyEmail);
router.post('/resend-verification',   requireAuth, resendVerificationLimiter, resendVerification);

// Password reset
router.post('/forgot-password', forgotLimiter, forgotPassword);
router.post('/reset-password', resetLimiter,   resetPassword);

// Consent (18+ age floor closure) — the requireConsent gate's one exemption
// besides this whole /api/auth router.
router.post('/consent', requireAuth, submitConsent);

export default router;
