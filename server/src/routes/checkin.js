import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { getCheckinStatus, submitCheckin, dismissCheckin } from '../controllers/userCheckinController.js';

const router = Router();
router.use(requireAuth);

router.get('/',        getCheckinStatus);
router.post('/',       submitCheckin);
router.post('/dismiss', dismissCheckin);

export default router;
