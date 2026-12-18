import { Router } from 'express';
import { getJourney, putState, putAnswer, completeHandoff, getPrefill } from '../controllers/appOnboardingController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth);

router.get('/',                   getJourney);
router.put('/state',              putState);
router.put('/answers/:questionId', putAnswer);
router.post('/complete-handoff',  completeHandoff);
router.get('/prefill',            getPrefill);

export default router;
