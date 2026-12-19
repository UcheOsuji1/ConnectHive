import { Router } from 'express';
import { getAdminReports, resolveAdminReport, unsuspendUser, getSuspendedUsers, getHivesWithoutArea, setHiveMetro } from '../controllers/adminController.js';
import { getNewsletterStatus, testNewsletter, sendNewsletter } from '../controllers/newsletterController.js';
import { getSignupFunnel } from '../controllers/funnelController.js';
import { getWaitlistQueue, updateWaitlistSettings, letInNextBatch, letInOne, updateOpenMetros } from '../controllers/adminWaitlistController.js';
import { getDashboard, getPeople, getPeopleCsv, getPerson, setExcluded } from '../controllers/adminDashboardController.js';
import { getOnboardingAdmin, putOnboardingSettings } from '../controllers/adminOnboardingController.js';
import { requireAuth } from '../middleware/auth.js';
import { requireSiteAdmin } from '../lib/siteAdmin.js';
import { isUuid } from '../lib/isUuid.js';

const router = Router();

// Every route here is gated by requireSiteAdmin, which 404s for anyone not
// on SITE_ADMIN_EMAILS — the admin area must not confirm its own existence
// to someone who isn't on the list.
router.use(requireAuth, requireSiteAdmin);

for (const param of ['id', 'targetId']) {
  router.param(param, (req, res, next, value) => {
    if (!isUuid(value)) return res.status(404).json({ error: 'Not found.' });
    next();
  });
}

router.get('/reports',                              getAdminReports);
router.post('/reports/:targetType/:targetId/resolve', resolveAdminReport);
router.post('/users/:id/unsuspend',                  unsuspendUser);
router.get('/suspended',                             getSuspendedUsers);
router.get('/hives-without-area',                    getHivesWithoutArea);
router.post('/hives/:id/metro',                      setHiveMetro);

router.get('/newsletter/status',  getNewsletterStatus);
router.post('/newsletter/test',   testNewsletter);
router.post('/newsletter/send',   sendNewsletter);

router.get('/funnel', getSignupFunnel);

router.get('/dashboard',       getDashboard);
router.get('/onboarding',      getOnboardingAdmin);
router.put('/onboarding/settings', putOnboardingSettings);
router.get('/people',          getPeople);
router.get('/people.csv',      getPeopleCsv);
router.put('/people/exclude',  setExcluded);
router.get('/people/:id',      getPerson);

router.get('/waitlist',                 getWaitlistQueue);
router.put('/waitlist/settings',        updateWaitlistSettings);
router.post('/waitlist/let-in-next',    letInNextBatch);
router.post('/waitlist/:id/let-in',     letInOne);
router.put('/waitlist/open-metros',     updateOpenMetros);

export default router;
