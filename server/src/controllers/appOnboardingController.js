import { query } from '../db/index.js';
import { PURPOSES, QUESTIONS, isKnownScreen, validatePurposes, validateAnswer, questionsForRoute } from '../lib/appOnboarding.js';
import { buildRoute, resolvePrimaryPurpose } from '../lib/appOnboardingRoute.js';
import { isPrivilegedTester } from '../lib/appOnboardingAccess.js';

const PURPOSE_KEY_BY_ID = new Map(PURPOSES.filter(p => p.purposeKey).map(p => [p.id, p.purposeKey]));

async function loadUserForAccess(userId) {
  const { rows } = await query('SELECT email, exclude_from_stats AS "excludeFromStats" FROM users WHERE user_id = $1', [userId]);
  return rows[0] ?? null;
}

async function loadResponses(userId) {
  const { rows } = await query(
    'SELECT question_id, answer, skipped FROM app_onboarding_responses WHERE user_id = $1',
    [userId],
  );
  const responses = {};
  for (const r of rows) responses[r.question_id] = { answer: r.answer, skipped: r.skipped };
  return responses;
}

// GET /api/app-onboarding — creates the journey row lazily, bumps
// last_seen_at, and reports whether this is a resume (the row already
// existed and had moved past the welcome screen).
//
// ?preview=1 (Prompt 111 §0.4): only takes effect for a privileged tester
// (site admin, a +alias of one, or an exclude_from_stats test account) —
// silently ignored for anyone else, so the query param itself never leaks
// who's privileged. Preview marks the journey `is_preview`, which screens
// 07/10/12 (Phases 4/7/9) read to skip real profile/billing/completion
// writes, and which RequireAuth's `onboarding.needed` redirect does not
// consult — preview is reached explicitly via the URL, not forced on
// someone whose profile is already finished.
export async function getJourney(req, res) {
  try {
    const userId = req.userId;
    let wantsPreview = req.query?.preview === '1';
    if (wantsPreview) {
      const user = await loadUserForAccess(userId);
      wantsPreview = Boolean(user && isPrivilegedTester(user));
    }

    const inserted = await query(
      `INSERT INTO app_onboarding_journeys (user_id, is_preview) VALUES ($1, $2)
       ON CONFLICT (user_id) DO NOTHING
       RETURNING journey_id, version, status, current_screen, purposes, route, step_index, primary_purpose, is_preview, stories_shown, story_by_step,
                 identity_primary, identity_secondary, saved_hive_ids, hive_draft, plan_choice, alert_opt_in`,
      [userId, wantsPreview],
    );

    let row = inserted.rows[0];
    let resumed = false;
    if (!row) {
      const existing = await query(
        `UPDATE app_onboarding_journeys SET last_seen_at = NOW(),
                is_preview = is_preview OR $2::boolean
         WHERE user_id = $1
         RETURNING journey_id, version, status, current_screen, purposes, route, step_index, primary_purpose, is_preview, stories_shown, story_by_step,
                 identity_primary, identity_secondary, saved_hive_ids, hive_draft, plan_choice, alert_opt_in`,
        [userId, wantsPreview],
      );
      row = existing.rows[0];
      resumed = row.current_screen !== 'welcome';
    }

    res.json({
      journeyId: row.journey_id,
      version: row.version,
      status: row.status,
      currentScreen: row.current_screen,
      purposes: row.purposes,
      route: row.route,
      stepIndex: row.step_index,
      primaryPurpose: row.primary_purpose,
      isPreview: row.is_preview,
      storiesShown: row.stories_shown,
      storyByStep: row.story_by_step ?? {},
      identity: row.identity_primary ? { primary: row.identity_primary, secondary: row.identity_secondary } : null,
      savedHiveIds: row.saved_hive_ids ?? [],
      hiveDraft: row.hive_draft ?? null,
      planChoice: row.plan_choice ?? null,
      alertOptIn: row.alert_opt_in ?? false,
      responses: await loadResponses(userId),
      resumed,
    });
  } catch (err) {
    console.error('[appOnboarding/getJourney]', err);
    res.status(500).json({ error: 'Failed to load your onboarding journey.' });
  }
}

// DELETE /api/app-onboarding — own journey only, testers/admins only
// (Prompt 111 §0.4). Regular users get 403, not 404: this endpoint existing
// isn't sensitive the way a disabled tool or a pair-chat is, it's just not
// for them. Deletes both tables; responses cascade via the FK, but the
// explicit DELETE keeps this endpoint correct even if that FK is ever
// changed to SET NULL instead of CASCADE.
export async function resetJourney(req, res) {
  try {
    const userId = req.userId;
    const user = await loadUserForAccess(userId);
    if (!user || !isPrivilegedTester(user)) {
      return res.status(403).json({ error: 'Not available on this account.' });
    }
    await query('DELETE FROM app_onboarding_responses WHERE user_id = $1', [userId]);
    await query('DELETE FROM app_onboarding_journeys WHERE user_id = $1', [userId]);
    res.json({ ok: true });
  } catch (err) {
    console.error('[appOnboarding/resetJourney]', err);
    res.status(500).json({ error: 'Failed to reset your onboarding journey.' });
  }
}

function isValidStoryByStep(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const entries = Object.entries(v);
  return entries.length <= 20 && entries.every(([k, id]) => /^\d{1,2}$/.test(k) && typeof id === 'string' && id.length > 0 && id.length <= 60);
}

// PUT /api/app-onboarding/state — advances the current screen, the purpose
// selection, and/or the route position. The server always recomputes
// `route` itself from `purposes` (+ the stored U2 answer, if any) via
// buildRoute() — it never trusts a client-supplied route blob, the same way
// it never trusts a client-supplied screen/question/option id elsewhere in
// this file. Changing purposes prunes any stored responses for questions
// that no longer apply to the new route (questionsForRoute), so Back-ing up
// to 02 and picking a different set can't leave stale answers behind.
export async function putState(req, res) {
  try {
    const userId = req.userId;
    const { currentScreen, purposes, stepIndex, storiesShown, storyByStep, planChoice } = req.body ?? {};

    if (currentScreen !== undefined && !isKnownScreen(currentScreen)) {
      return res.status(400).json({ error: `Unknown screen "${currentScreen}".` });
    }
    if (purposes !== undefined) {
      const err = validatePurposes(purposes);
      if (err) return res.status(400).json({ error: err });
    }
    if (stepIndex !== undefined && (!Number.isInteger(stepIndex) || stepIndex < 0)) {
      return res.status(400).json({ error: 'stepIndex must be a non-negative integer.' });
    }
    if (storiesShown !== undefined &&
        (!Array.isArray(storiesShown) || storiesShown.length > 20 || storiesShown.some(id => typeof id !== 'string'))) {
      return res.status(400).json({ error: 'storiesShown must be an array of story ids.' });
    }
    // Prompt 116: { "<stepIndex>": "<storyId>" }, at most one entry per step.
    if (storyByStep !== undefined && !isValidStoryByStep(storyByStep)) {
      return res.status(400).json({ error: 'storyByStep must map step indexes to story ids.' });
    }
    // Screen 10 (Prompt 111 §7.3). Recorded only; billing itself is untouched.
    if (planChoice !== undefined && !['free', 'plus_checkout'].includes(planChoice)) {
      return res.status(400).json({ error: 'planChoice must be free or plus_checkout.' });
    }

    const { rows } = await query(
      'SELECT purposes, route, primary_purpose FROM app_onboarding_journeys WHERE user_id = $1',
      [userId],
    );
    if (!rows.length) return res.status(404).json({ error: 'Onboarding journey not found.' });
    const existing = rows[0];

    let route = existing.route;
    // A changed purpose set rebuilds the route, so step indexes no longer
    // point at the same steps: every frozen story choice is dropped.
    const purposesChanged = purposes !== undefined &&
      JSON.stringify([...purposes].sort()) !== JSON.stringify([...(existing.purposes ?? [])].sort());
    const nextStoryByStep = storyByStep !== undefined ? storyByStep : (purposesChanged ? {} : undefined);
    let primaryPurpose = existing.primary_purpose;
    const effectivePurposes = purposes !== undefined ? purposes : existing.purposes;

    if (purposes !== undefined || !Array.isArray(route) || route.length === 0) {
      const { rows: u2rows } = await query(
        `SELECT answer FROM app_onboarding_responses WHERE user_id = $1 AND question_id = 'U2' AND NOT skipped`,
        [userId],
      );
      primaryPurpose = resolvePrimaryPurpose(effectivePurposes, u2rows[0]?.answer ?? null);
      route = buildRoute({ purposes: effectivePurposes, primaryPurpose });

      const keepQuestions = questionsForRoute(route);
      await query(
        `DELETE FROM app_onboarding_responses WHERE user_id = $1 AND NOT (question_id = ANY($2::text[]))`,
        [userId, [...keepQuestions]],
      );
    }

    if (stepIndex !== undefined && stepIndex >= route.length) {
      return res.status(400).json({ error: `stepIndex ${stepIndex} is outside the current route (length ${route.length}).` });
    }

    const { rows: [row] } = await query(
      `UPDATE app_onboarding_journeys SET
         current_screen   = COALESCE($2, current_screen),
         purposes         = COALESCE($3::jsonb, purposes),
         route            = $4::jsonb,
         step_index       = COALESCE($5, step_index),
         primary_purpose  = $6,
         stories_shown    = COALESCE($7::jsonb, stories_shown),
         plan_choice      = COALESCE($8, plan_choice),
         story_by_step    = COALESCE($9::jsonb, story_by_step),
         last_seen_at     = NOW()
       WHERE user_id = $1
       RETURNING journey_id, version, status, current_screen, purposes, route, step_index, primary_purpose, stories_shown, story_by_step, plan_choice`,
      [userId, currentScreen ?? null, purposes !== undefined ? JSON.stringify(purposes) : null,
       JSON.stringify(route), stepIndex ?? null, primaryPurpose,
       storiesShown !== undefined ? JSON.stringify(storiesShown) : null, planChoice ?? null,
       nextStoryByStep !== undefined ? JSON.stringify(nextStoryByStep) : null],
    );

    res.json({
      journeyId: row.journey_id,
      version: row.version,
      status: row.status,
      currentScreen: row.current_screen,
      purposes: row.purposes,
      route: row.route,
      stepIndex: row.step_index,
      primaryPurpose: row.primary_purpose,
      storiesShown: row.stories_shown,
      storyByStep: row.story_by_step ?? {},
      planChoice: row.plan_choice ?? null,
    });
  } catch (err) {
    console.error('[appOnboarding/putState]', err);
    res.status(500).json({ error: 'Failed to save your progress.' });
  }
}

// PUT /api/app-onboarding/answers/:questionId — { answer } or { skipped: true }.
// Rejects a question that isn't in the caller's own current route (L1 is
// always allowed — it's universal) so a stale client can't write an answer
// for a question the route no longer includes.
export async function putAnswer(req, res) {
  try {
    const userId = req.userId;
    const { questionId } = req.params;
    const { answer, skipped } = req.body ?? {};

    if (!QUESTIONS[questionId]) return res.status(400).json({ error: `Unknown question "${questionId}".` });

    const { rows: journeyRows } = await query(
      'SELECT purposes, route FROM app_onboarding_journeys WHERE user_id = $1',
      [userId],
    );
    if (!journeyRows.length) return res.status(404).json({ error: 'Onboarding journey not found.' });
    const { purposes, route } = journeyRows[0];
    if (questionId !== 'L1' && !questionsForRoute(route).has(questionId)) {
      return res.status(400).json({ error: `"${questionId}" is not in your current route.` });
    }

    if (skipped === true) {
      await query(
        `INSERT INTO app_onboarding_responses (user_id, question_id, answer, skipped)
         VALUES ($1, $2, NULL, TRUE)
         ON CONFLICT (user_id, question_id) DO UPDATE SET answer = NULL, skipped = TRUE, answered_at = NOW()`,
        [userId, questionId],
      );
    } else {
      const err = validateAnswer(questionId, answer, { purposes });
      if (err) return res.status(400).json({ error: err });

      await query(
        `INSERT INTO app_onboarding_responses (user_id, question_id, answer, skipped)
         VALUES ($1, $2, $3::jsonb, FALSE)
         ON CONFLICT (user_id, question_id) DO UPDATE SET answer = $3::jsonb, skipped = FALSE, answered_at = NOW()`,
        [userId, questionId, JSON.stringify(answer ?? null)],
      );
    }

    // U2 decides the primary purpose for 3+ selections — re-resolve and
    // rebuild the route immediately so the very next screen/step the client
    // asks for already reflects it, rather than waiting for a separate
    // PUT /state the client might not send until it finishes navigating.
    if (questionId === 'U2') {
      const primaryPurpose = resolvePrimaryPurpose(purposes, skipped ? null : answer);
      const newRoute = buildRoute({ purposes, primaryPurpose });
      const keepQuestions = questionsForRoute(newRoute);
      await query(
        `DELETE FROM app_onboarding_responses WHERE user_id = $1 AND NOT (question_id = ANY($2::text[]))`,
        [userId, [...keepQuestions]],
      );
      await query(
        `UPDATE app_onboarding_journeys SET route = $2::jsonb, primary_purpose = $3 WHERE user_id = $1`,
        [userId, JSON.stringify(newRoute), primaryPurpose],
      );
    }

    res.json({ questionId, answer: skipped === true ? null : answer, skipped: skipped === true });
  } catch (err) {
    console.error('[appOnboarding/putAnswer]', err);
    res.status(500).json({ error: 'Failed to save your answer.' });
  }
}

// GET /api/app-onboarding/prefill — the connection_purposes keys for
// ProfileSetupPage to preselect. Never another user's data: scoped to
// req.userId exactly like every other handler here.
export async function getPrefill(req, res) {
  try {
    const { rows } = await query('SELECT purposes FROM app_onboarding_journeys WHERE user_id = $1', [req.userId]);
    const purposes = rows[0]?.purposes ?? [];
    const mapped = purposes.map(p => PURPOSE_KEY_BY_ID.get(p)).filter(Boolean);
    res.json({ purposes: mapped });
  } catch (err) {
    console.error('[appOnboarding/getPrefill]', err);
    res.status(500).json({ error: 'Failed to load onboarding prefill.' });
  }
}
