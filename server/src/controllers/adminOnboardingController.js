// Prompt 111 §10.2 — the founder dashboard's Onboarding section. Mounted
// under /api/admin, so requireSiteAdmin (404 for anyone else) already gates
// every handler here. The numbers and the unmet-demand table are deferred
// in Prompt 111; Prompt 112 §2 adds them (lib/onboardingStats.js).
import { getSetting, setSetting } from '../lib/siteWaitlist.js';
import { computeOnboardingStats } from '../lib/onboardingStats.js';

export const ONBOARDING_MODES = ['off', 'testers', 'everyone'];

async function currentState() {
  const mode = (await getSetting('app_onboarding_v2')) ?? 'testers';
  return {
    mode: ONBOARDING_MODES.includes(mode) ? mode : 'testers',
    // APP_ONBOARDING_V2=true in env overrides the switch for everyone; the
    // dashboard says so instead of pretending the switch is in charge.
    envOverride: process.env.APP_ONBOARDING_V2 === 'true',
  };
}

// GET /api/admin/onboarding
export async function getOnboardingAdmin(req, res) {
  try {
    res.json({ ...(await currentState()), stats: await computeOnboardingStats() });
  } catch (err) {
    console.error('[admin/onboarding]', err);
    res.status(500).json({ error: 'Failed to load onboarding settings.' });
  }
}

// PUT /api/admin/onboarding/settings — { mode: 'off' | 'testers' | 'everyone' }
export async function putOnboardingSettings(req, res) {
  try {
    const mode = req.body?.mode;
    if (!ONBOARDING_MODES.includes(mode)) {
      return res.status(400).json({ error: 'Choose off, testers or everyone.' });
    }
    await setSetting('app_onboarding_v2', mode);
    console.log(`[admin/onboarding] app_onboarding_v2 set to "${mode}" by ${req.userId}`);
    res.json(await currentState());
  } catch (err) {
    console.error('[admin/onboarding/settings]', err);
    res.status(500).json({ error: 'Failed to save onboarding settings.' });
  }
}
