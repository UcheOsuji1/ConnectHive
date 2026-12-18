import { query } from '../db/index.js';
import { PURPOSES, QUESTIONS, isKnownScreen, validatePurposes, validateAnswer, questionsForPurposes } from '../lib/appOnboarding.js';

const PURPOSE_KEY_BY_ID = new Map(PURPOSES.filter(p => p.purposeKey).map(p => [p.id, p.purposeKey]));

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
export async function getJourney(req, res) {
  try {
    const userId = req.userId;
    const inserted = await query(
      `INSERT INTO app_onboarding_journeys (user_id) VALUES ($1)
       ON CONFLICT (user_id) DO NOTHING
       RETURNING journey_id, version, status, current_screen, purposes`,
      [userId],
    );

    let row = inserted.rows[0];
    let resumed = false;
    if (!row) {
      const existing = await query(
        `UPDATE app_onboarding_journeys SET last_seen_at = NOW() WHERE user_id = $1
         RETURNING journey_id, version, status, current_screen, purposes`,
        [userId],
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
      responses: await loadResponses(userId),
      resumed,
    });
  } catch (err) {
    console.error('[appOnboarding/getJourney]', err);
    res.status(500).json({ error: 'Failed to load your onboarding journey.' });
  }
}

// PUT /api/app-onboarding/state — advances the current screen and/or the
// purpose selection. Changing purposes prunes any stored responses for
// questions that no longer apply to the new selection (none exist besides
// the universal L1 yet, but the helper is written now so part 111's
// purpose-scoped questions don't need new pruning logic).
export async function putState(req, res) {
  try {
    const userId = req.userId;
    const { currentScreen, purposes } = req.body ?? {};

    if (currentScreen !== undefined && !isKnownScreen(currentScreen)) {
      return res.status(400).json({ error: `Unknown screen "${currentScreen}".` });
    }
    if (purposes !== undefined) {
      const err = validatePurposes(purposes);
      if (err) return res.status(400).json({ error: err });
    }

    const { rows } = await query('SELECT 1 FROM app_onboarding_journeys WHERE user_id = $1', [userId]);
    if (!rows.length) return res.status(404).json({ error: 'Onboarding journey not found.' });

    if (purposes !== undefined) {
      const keepQuestions = new Set(questionsForPurposes(purposes));
      await query(
        `DELETE FROM app_onboarding_responses WHERE user_id = $1 AND NOT (question_id = ANY($2::text[]))`,
        [userId, [...keepQuestions]],
      );
    }

    const { rows: [row] } = await query(
      `UPDATE app_onboarding_journeys SET
         current_screen = COALESCE($2, current_screen),
         purposes        = COALESCE($3::jsonb, purposes),
         last_seen_at    = NOW()
       WHERE user_id = $1
       RETURNING journey_id, version, status, current_screen, purposes`,
      [userId, currentScreen ?? null, purposes !== undefined ? JSON.stringify(purposes) : null],
    );

    res.json({
      journeyId: row.journey_id,
      version: row.version,
      status: row.status,
      currentScreen: row.current_screen,
      purposes: row.purposes,
    });
  } catch (err) {
    console.error('[appOnboarding/putState]', err);
    res.status(500).json({ error: 'Failed to save your progress.' });
  }
}

// PUT /api/app-onboarding/answers/:questionId — { answer } or { skipped: true }.
export async function putAnswer(req, res) {
  try {
    const userId = req.userId;
    const { questionId } = req.params;
    const { answer, skipped } = req.body ?? {};

    if (!QUESTIONS[questionId]) return res.status(400).json({ error: `Unknown question "${questionId}".` });

    if (skipped === true) {
      await query(
        `INSERT INTO app_onboarding_responses (user_id, question_id, answer, skipped)
         VALUES ($1, $2, NULL, TRUE)
         ON CONFLICT (user_id, question_id) DO UPDATE SET answer = NULL, skipped = TRUE, answered_at = NOW()`,
        [userId, questionId],
      );
      return res.json({ questionId, answer: null, skipped: true });
    }

    const err = validateAnswer(questionId, answer);
    if (err) return res.status(400).json({ error: err });

    await query(
      `INSERT INTO app_onboarding_responses (user_id, question_id, answer, skipped)
       VALUES ($1, $2, $3::jsonb, FALSE)
       ON CONFLICT (user_id, question_id) DO UPDATE SET answer = $3::jsonb, skipped = FALSE, answered_at = NOW()`,
      [userId, questionId, JSON.stringify(answer ?? null)],
    );
    res.json({ questionId, answer, skipped: false });
  } catch (err) {
    console.error('[appOnboarding/putAnswer]', err);
    res.status(500).json({ error: 'Failed to save your answer.' });
  }
}

// POST /api/app-onboarding/complete-handoff — this prompt only hands off to
// /profile-setup; it does not mark the journey completed (part 112 does
// that once it actually writes the profile).
export async function completeHandoff(req, res) {
  try {
    const { rows } = await query(
      `UPDATE app_onboarding_journeys SET current_screen = 'handoff', last_seen_at = NOW()
       WHERE user_id = $1 RETURNING user_id`,
      [req.userId],
    );
    if (!rows.length) return res.status(404).json({ error: 'Onboarding journey not found.' });
    res.json({ next: '/profile-setup?from=onboarding' });
  } catch (err) {
    console.error('[appOnboarding/completeHandoff]', err);
    res.status(500).json({ error: 'Failed to hand off to profile setup.' });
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
