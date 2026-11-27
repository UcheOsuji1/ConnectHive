import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { getMyInvites, updateLeaderboardVisibility } from '../controllers/invitesController.js';

const router = Router();

router.use(requireAuth);

router.get('/me',             getMyInvites);
router.put('/me/leaderboard', updateLeaderboardVisibility);

export default router;
