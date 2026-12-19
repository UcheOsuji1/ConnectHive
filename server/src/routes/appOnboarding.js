import { Router } from 'express';
import { getJourney, putState, putAnswer, getPrefill, resetJourney } from '../controllers/appOnboardingController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth);

router.get('/',                   getJourney);
router.delete('/',                resetJourney);
router.put('/state',              putState);
router.put('/answers/:questionId', putAnswer);
router.get('/prefill',            getPrefill);

export default router;
