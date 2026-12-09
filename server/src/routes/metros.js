import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { getMetros, getMetroPlaces } from '../controllers/metrosController.js';

const router = Router();

// Prompt 105 — place names and metro centres are public data (nothing about
// any user), so these are mounted ahead of requireConsent/requireAccess in
// index.js, same reasoning as /api/email. No requireAuth here either: a
// signed-out visitor, a waiting user and a site admin all get the same
// suggestions.
const placesLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests — try again in a minute.' },
});

router.get('/',       getMetros);
router.get('/places', placesLimiter, getMetroPlaces);

export default router;
