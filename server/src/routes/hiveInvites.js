import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../middleware/auth.js';
import { getHiveInvitePreview, acceptHiveInvite } from '../controllers/hiveInvitesController.js';

const router = Router();

// Same shape as hives.js's quickFindLimiter — a short code space plus an
// unthrottled public endpoint is a guessing game.
const previewLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests — slow down and try again shortly.' },
});

router.get('/:code', previewLimiter, getHiveInvitePreview);
router.post('/:code/accept', requireAuth, acceptHiveInvite);

export default router;
