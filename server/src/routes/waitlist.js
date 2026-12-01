import { Router } from 'express';
import { getMyWaitlist, updateAnswers, putLocation, getYoureIn, markYoureInSeen } from '../controllers/waitlistController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth);

router.get('/',             getMyWaitlist);
router.put('/answers',      updateAnswers);
router.put('/location',     putLocation);
router.get('/youre-in',     getYoureIn);
router.post('/youre-in/seen', markYoureInSeen);

export default router;
