import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { joinEarlyAccess } from '../controllers/earlyAccessController.js';

const router = Router();

// Generous enough for a family sharing one Wi-Fi, tight enough that a script
// can't pour thousands of addresses into the list.
const earlyAccessLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many tries from this connection. Please try again in an hour.' },
});

router.post('/', earlyAccessLimiter, joinEarlyAccess);

export default router;
