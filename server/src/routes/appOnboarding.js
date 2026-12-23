import { Router } from 'express';
import { getJourney, putState, putAnswer, getPrefill, resetJourney } from '../controllers/appOnboardingController.js';
import {
  getEssentials, postEssentials, postIdentity, putIdentity,
  getRecommendations, putSavedHives, postDraft, putAlerts, getSummary,
  postComplete, getHome, postHomeDismiss, getIdentity, listAlerts, deleteAlert, getCard,
} from '../controllers/appOnboardingStepsController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth);

router.get('/',                   getJourney);
router.delete('/',                resetJourney);
router.put('/state',              putState);
router.put('/answers/:questionId', putAnswer);
router.get('/prefill',            getPrefill);
router.get('/essentials',         getEssentials);
router.post('/essentials',        postEssentials);
router.get('/identity',           getIdentity);
router.post('/identity',          postIdentity);
router.put('/identity',           putIdentity);
router.get('/card',               getCard);
router.get('/recommendations',    getRecommendations);
router.put('/saved-hives',        putSavedHives);
router.post('/draft',             postDraft);
router.get('/alerts',             listAlerts);
router.delete('/alerts/:alertId', deleteAlert);
router.put('/alerts',             putAlerts);
router.get('/summary',            getSummary);
router.post('/complete',          postComplete);
router.get('/home',               getHome);
router.post('/home/dismiss',      postHomeDismiss);

export default router;
