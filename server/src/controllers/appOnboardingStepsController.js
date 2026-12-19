// Prompt 111 screen endpoints from 07 onward (essentials, identity,
// recommendations, saves, drafts, alerts, completion, homepage module).
// Everything here is scoped to req.userId; nothing accepts a user id.
import { query } from '../db/index.js';
import { PRO_INDUSTRIES, normalizeDeepDive } from '../lib/collabVocabulary.js';
import { MIN_AGE, ageFromDob } from '../lib/policy.js';
import { getOpenMetros } from '../lib/siteWaitlist.js';
import { resolveLocationMetro } from '../lib/metros.js';
import { geocode } from '../services/geocode.js';
import { profileFinishedSql } from '../lib/profileFinished.js';
import { computeIdentity, IDENTITY_IDS } from '../lib/appOnboardingIdentity.js';
import {
  ALL_INTERESTS, MEET_PREFS, SOCIAL_MEET_PREF,
  suggestInterests, connectionPurposesFor, mergeInterests,
} from '../lib/appOnboardingEssentials.js';

async function loadResponseMap(userId) {
  const { rows } = await query(
    'SELECT question_id, answer, skipped FROM app_onboarding_responses WHERE user_id = $1', [userId],
  );
  return Object.fromEntries(rows.map(r => [r.question_id, { answer: r.answer, skipped: r.skipped }]));
}

export async function loadJourneyRow(userId) {
  const { rows: [row] } = await query('SELECT * FROM app_onboarding_journeys WHERE user_id = $1', [userId]);
  return row ?? null;
}

function badRequest(res, field, error) {
  return res.status(400).json({ error, field });
}

// GET /api/app-onboarding/essentials — screen 07 prefill.
export async function getEssentials(req, res) {
  try {
    const userId = req.userId;
    const journey = await loadJourneyRow(userId);
    if (!journey) return res.status(404).json({ error: 'Onboarding journey not found.' });
    const purposes = journey.purposes ?? [];

    const [{ rows: [profile] }, { rows: [wait] }, openMetros] = await Promise.all([
      query('SELECT full_name, location, interests, deep_dive_answers FROM profiles WHERE user_id = $1', [userId]),
      query(
        `SELECT sw.place_label, sw.metro_key, sw.meet_pref, m.name AS metro_name
           FROM site_waitlist sw LEFT JOIN metros m ON m.metro_key = sw.metro_key
          WHERE sw.user_id = $1`,
        [userId],
      ),
      getOpenMetros(),
    ]);

    const suggested = suggestInterests(purposes);
    const existing = Array.isArray(profile?.interests) ? profile.interests : [];
    const area = wait && (wait.place_label || wait.metro_key)
      ? {
          placeLabel: wait.place_label ?? null,
          metroKey: wait.metro_key ?? null,
          metroName: wait.metro_name ?? null,
          inLaunchArea: Boolean(wait.metro_key && openMetros.includes(wait.metro_key)),
        }
      : null;

    res.json({
      fullName: profile?.full_name ?? '',
      area,
      meetPref: wait?.meet_pref ?? null,
      purposes,
      primaryPurpose: journey.primary_purpose ?? null,
      needsIndustry: purposes.includes('career'),
      suggestedInterests: suggested,
      selectedInterests: existing.filter(i => ALL_INTERESTS.has(i)).slice(0, 5),
      industry: profile?.deep_dive_answers?.professional?.industries?.[0] ?? null,
      industries: PRO_INDUSTRIES.map(({ key, label }) => ({ key, label })),
      onlineOnly: profile?.location === 'Online',
      openMetroKeys: openMetros,
    });
  } catch (err) {
    console.error('[appOnboarding/getEssentials]', err);
    res.status(500).json({ error: 'Failed to load your details.' });
  }
}

// POST /api/app-onboarding/essentials — validates, then merges only the
// onboarding fields into the profile (photo, bio, skills, links etc. are
// never touched). In a preview journey it validates and writes nothing.
export async function postEssentials(req, res) {
  try {
    const userId = req.userId;
    const journey = await loadJourneyRow(userId);
    if (!journey) return res.status(404).json({ error: 'Onboarding journey not found.' });
    const purposes = journey.purposes ?? [];
    const { fullName, place, onlineOnly, meetPref, interests, industry } = req.body ?? {};

    const name = typeof fullName === 'string' ? fullName.trim() : '';
    if (name.length < 1 || name.length > 80) return badRequest(res, 'fullName', 'Add your name (up to 80 characters).');

    if (!MEET_PREFS.includes(meetPref)) return badRequest(res, 'meetPref', 'Choose how you want to meet people.');

    if (!Array.isArray(interests) || interests.length < 3 || interests.length > 5 ||
        new Set(interests).size !== interests.length || interests.some(i => !ALL_INTERESTS.has(i))) {
      return badRequest(res, 'interests', 'Pick 3 to 5 interests from the list.');
    }

    const needsIndustry = purposes.includes('career');
    if (needsIndustry && !PRO_INDUSTRIES.some(i => i.key === industry)) {
      return badRequest(res, 'industry', 'Choose your industry.');
    }

    const online = onlineOnly === true;
    let placeLabel = null;
    if (!online) {
      if (!place || typeof place.placeLabel !== 'string' || !place.placeLabel.trim()) {
        return badRequest(res, 'place', 'Choose your area.');
      }
      placeLabel = place.placeLabel.trim().slice(0, 200);
      let resolved;
      try {
        resolved = await resolveLocationMetro(placeLabel, place.metroKey ?? null);
      } catch (e) {
        if (e.status === 400) return badRequest(res, 'place', e.message);
        throw e;
      }
      const openMetros = await getOpenMetros();
      if (!resolved || !openMetros.includes(resolved)) {
        return badRequest(res, 'place', 'TrueHive is in beta in Los Angeles, Orange County and Long Beach. Pick a place there, or choose online only.');
      }
    }

    const { rows: [user] } = await query('SELECT date_of_birth FROM users WHERE user_id = $1', [userId]);
    if (!user?.date_of_birth) return res.status(409).json({ code: 'needs_birthday', error: 'Add your birthday to continue.' });
    const age = ageFromDob(user.date_of_birth);
    if (!Number.isFinite(age) || age < MIN_AGE) {
      return res.status(400).json({ error: `You must be at least ${MIN_AGE} years old to use TrueHive.` });
    }

    if (journey.is_preview) return res.json({ ok: true, preview: true });

    const { rows: [existing] } = await query(
      `SELECT location, latitude, longitude, interests, social_preferences, deep_dive_answers
         FROM profiles WHERE user_id = $1`,
      [userId],
    );

    const location = online ? (existing?.location || 'Online') : placeLabel;
    let latitude = existing?.latitude ?? null;
    let longitude = existing?.longitude ?? null;
    if (location !== (existing?.location ?? null)) {
      const geo = location === 'Online' ? null : await geocode(location);
      latitude = geo?.latitude ?? null;
      longitude = geo?.longitude ?? null;
    }

    const mergedInterests = mergeInterests(interests, existing?.interests, suggestInterests(purposes));
    const socialPrefs = { ...(existing?.social_preferences ?? {}), meetPref: SOCIAL_MEET_PREF[meetPref] };

    let deepDive = existing?.deep_dive_answers ?? {};
    if (needsIndustry) {
      const savedAt = new Date().toISOString();
      const current = deepDive.professional;
      const professional = current
        ? { ...current, industries: [industry], saved_at: savedAt }
        : { ...normalizeDeepDive('professional', { chips: { industry: [industry] } }), saved_at: savedAt };
      deepDive = { ...deepDive, professional };
    }

    await query(
      `INSERT INTO profiles (user_id, full_name, age, location, latitude, longitude,
                             interests, connection_purposes, social_preferences, deep_dive_answers)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET
         full_name           = EXCLUDED.full_name,
         age                 = EXCLUDED.age,
         location            = EXCLUDED.location,
         latitude            = EXCLUDED.latitude,
         longitude           = EXCLUDED.longitude,
         interests           = EXCLUDED.interests,
         connection_purposes = EXCLUDED.connection_purposes,
         social_preferences  = EXCLUDED.social_preferences,
         deep_dive_answers   = EXCLUDED.deep_dive_answers,
         updated_at          = NOW()`,
      [userId, name, age, location, latitude, longitude,
       JSON.stringify(mergedInterests), JSON.stringify(connectionPurposesFor(purposes)),
       JSON.stringify(socialPrefs), JSON.stringify(deepDive)],
    );

    await query(
      'UPDATE site_waitlist SET meet_pref = $2 WHERE user_id = $1 AND meet_pref IS NULL',
      [userId, meetPref],
    );

    const { rows: [fin] } = await query(
      `SELECT ${profileFinishedSql('p')} AS finished FROM profiles p WHERE p.user_id = $1`,
      [userId],
    );
    res.json({ ok: true, profileFinished: Boolean(fin?.finished) });
  } catch (err) {
    console.error('[appOnboarding/postEssentials]', err);
    res.status(500).json({ error: 'Failed to save your details.' });
  }
}

// POST /api/app-onboarding/identity — computes and stores the identity.
// Once the person has changed it themselves, it is never rescored.
export async function postIdentity(req, res) {
  try {
    const userId = req.userId;
    const journey = await loadJourneyRow(userId);
    if (!journey) return res.status(404).json({ error: 'Onboarding journey not found.' });
    const [responses, { rows: [profile] }] = await Promise.all([
      loadResponseMap(userId),
      query('SELECT interests FROM profiles WHERE user_id = $1', [userId]),
    ]);
    const topInterests = (profile?.interests ?? []).filter(i => typeof i === 'string').slice(0, 3);
    if (journey.identity_overridden && journey.identity_primary) {
      return res.json({ primary: journey.identity_primary, secondary: journey.identity_secondary, overridden: true, interests: topInterests });
    }
    const l1 = responses.L1;
    const { primary, secondary } = computeIdentity({
      purposes: journey.purposes ?? [],
      responses,
      interests: profile?.interests ?? [],
      lifeChapter: l1 && !l1.skipped && Array.isArray(l1.answer) ? l1.answer : [],
      hasDraft: journey.hive_draft != null,
    });
    await query(
      `UPDATE app_onboarding_journeys SET identity_primary = $2, identity_secondary = $3, last_seen_at = NOW()
        WHERE user_id = $1`,
      [userId, primary, secondary],
    );
    res.json({ primary, secondary, overridden: false, interests: topInterests });
  } catch (err) {
    console.error('[appOnboarding/postIdentity]', err);
    res.status(500).json({ error: 'Failed to work out your identity.' });
  }
}

// PUT /api/app-onboarding/identity — { primary, secondary|null }, the
// person's own choice from "Not quite you? Change it".
export async function putIdentity(req, res) {
  try {
    const userId = req.userId;
    const { primary, secondary = null } = req.body ?? {};
    if (!IDENTITY_IDS.has(primary)) return res.status(400).json({ error: 'Unknown identity.' });
    if (secondary !== null && (!IDENTITY_IDS.has(secondary) || secondary === primary)) {
      return res.status(400).json({ error: 'Choose a different second identity.' });
    }
    const { rows } = await query(
      `UPDATE app_onboarding_journeys
          SET identity_primary = $2, identity_secondary = $3, identity_overridden = TRUE, last_seen_at = NOW()
        WHERE user_id = $1 RETURNING user_id`,
      [userId, primary, secondary],
    );
    if (!rows.length) return res.status(404).json({ error: 'Onboarding journey not found.' });
    res.json({ primary, secondary, overridden: true });
  } catch (err) {
    console.error('[appOnboarding/putIdentity]', err);
    res.status(500).json({ error: 'Failed to save your identity.' });
  }
}
