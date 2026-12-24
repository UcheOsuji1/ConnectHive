// Prompt 111 screen endpoints from 07 onward (essentials, identity,
// recommendations, saves, drafts, alerts, completion, homepage module).
// Everything here is scoped to req.userId; nothing accepts a user id.
import { query } from '../db/index.js';
import { PRO_INDUSTRIES, normalizeDeepDive } from '../lib/collabVocabulary.js';
import { MIN_AGE, ageFromDob } from '../lib/policy.js';
import { getOpenMetros, getOrCreateReferralCode } from '../lib/siteWaitlist.js';
import QRCode from 'qrcode';
import { buildCard } from '../lib/identityCard.js';
import { resolveLocationMetro, resolveMetro, metroByKey } from '../lib/metros.js';
import { PLAN_LIMITS } from '../lib/billingPolicy.js';
import { genderVisibleClause } from '../lib/genderPolicy.js';
import { rankHivesForUser, presentRankedHives, loadSuggestionCandidates, filterCandidates } from '../lib/hiveRanking.js';
import { CATEGORY_KEY_FOR_NAME } from './hivesController.js';
import {
  HIVE_CATEGORY_BY_PURPOSE, HIVE_CATEGORY_LABELS, hiveCategoryKeysFor, areaShortFor, areaNamesFor,
  buildHiveDraft, toDisplayHive,
} from '../lib/appOnboardingDiscover.js';
import { geocode } from '../services/geocode.js';
import { profileFinishedSql } from '../lib/profileFinished.js';
import { computeIdentity, IDENTITY_IDS } from '../lib/appOnboardingIdentity.js';
import { appOnboardingV2For } from '../lib/appOnboardingAccess.js';
import { PURPOSES } from '../lib/appOnboarding.js';
import { excludeSystemClause } from '../lib/systemUser.js';
import { blockersFrom, homeTip, loadBlockerSignals, blockerFit } from '../lib/blockers.js';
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
      query('SELECT full_name, location, deep_dive_answers FROM profiles WHERE user_id = $1', [userId]),
      query(
        `SELECT sw.place_label, sw.metro_key, sw.meet_pref, m.name AS metro_name
           FROM site_waitlist sw LEFT JOIN metros m ON m.metro_key = sw.metro_key
          WHERE sw.user_id = $1`,
        [userId],
      ),
      getOpenMetros(),
    ]);

    const suggested = suggestInterests(purposes);
    // Prompt 114: only what this journey picked on screen 07. Interests already
    // on the profile are kept by POST but never pre-selected here.
    const picked = Array.isArray(journey.essentials_interests) ? journey.essentials_interests : [];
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
      selectedInterests: picked.filter(i => ALL_INTERESTS.has(i)).slice(0, 5),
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

    // Remembered on the journey (preview included) so Back to screen 07 shows
    // this journey's picks.
    await query('UPDATE app_onboarding_journeys SET essentials_interests = $2::jsonb WHERE journey_id = $1',
      [journey.journey_id, JSON.stringify(interests)]);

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

    // Prompt 114: nothing is pre-selected any more, so "offered but not
    // picked" no longer means "un-ticked". Only chips this journey showed as
    // selected (its previous screen-07 picks, read before the update above)
    // count as removed; interests from before the journey are always kept.
    const shownSelected = Array.isArray(journey.essentials_interests) ? journey.essentials_interests : [];
    const mergedInterests = mergeInterests(interests, existing?.interests, shownSelected);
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

// GET /api/app-onboarding/identity — the own-profile Universe panel
// (Prompt 112 §1). Read-only: never creates a journey. Purposes come from the
// journey; with none there, from profiles.connection_purposes mapped back to
// purpose ids. identity is null when nothing was ever revealed.
const PURPOSE_ID_BY_KEY = Object.fromEntries(PURPOSES.filter(p => p.purposeKey).map(p => [p.purposeKey, p.id]));
export async function getIdentity(req, res) {
  try {
    const userId = req.userId;
    const journey = await loadJourneyRow(userId);
    let purposes = Array.isArray(journey?.purposes) ? journey.purposes.filter(p => p !== 'explore') : [];
    if (!purposes.length) {
      const { rows: [profile] } = await query('SELECT connection_purposes FROM profiles WHERE user_id = $1', [userId]);
      const keys = Array.isArray(profile?.connection_purposes) ? profile.connection_purposes : [];
      purposes = keys.map(k => PURPOSE_ID_BY_KEY[k]).filter(Boolean);
    }
    res.json({
      identity: journey?.identity_primary
        ? { primary: journey.identity_primary, secondary: journey.identity_secondary ?? null }
        : null,
      purposes,
    });
  } catch (err) {
    console.error('[appOnboarding/getIdentity]', err);
    res.status(500).json({ error: 'Failed to load your Universe.' });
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

// GET /api/app-onboarding/card[?context=onboarding] — Prompt 119. The
// signed-in person's own TrueHive card: front lines, paragraph, six sides,
// art and an invite QR. Read-only apart from lazily creating the person's
// referral code (the invite page does the same). `context=onboarding` is
// the only way the life-chapter answer (and, Prompt 120, the B1 answer)
// reaches the paragraph: both are private. Never takes a user id.
export async function getCard(req, res) {
  try {
    const userId = req.userId;
    const journey = await loadJourneyRow(userId);
    if (!journey?.identity_primary) return res.json({ card: null });
    const [responses, { rows: [profile] }] = await Promise.all([
      loadResponseMap(userId),
      query('SELECT full_name, location, interests, social_preferences FROM profiles WHERE user_id = $1', [userId]),
    ]);
    const journeyInterests = Array.isArray(journey.essentials_interests) ? journey.essentials_interests : [];
    const interests = (journeyInterests.length ? journeyInterests : chosenInterests(profile)).filter(i => typeof i === 'string');
    const area = await loadUserArea(userId, profile ?? {});
    const l1 = responses.L1;
    const { scores } = computeIdentity({
      purposes: journey.purposes ?? [],
      responses,
      interests: profile?.interests ?? [],
      lifeChapter: l1 && !l1.skipped && Array.isArray(l1.answer) ? l1.answer : [],
      hasDraft: journey.hive_draft != null,
    });
    const card = buildCard({
      identity: { primary: journey.identity_primary, secondary: journey.identity_secondary ?? null },
      purposes: journey.purposes ?? [],
      primaryPurpose: journey.primary_purpose ?? null,
      responses,
      interests,
      meetPref: profile?.social_preferences?.meetPref ?? null,
      areaShort: area.onlineOnly ? null : area.short,
      firstName: String(profile?.full_name ?? '').trim().split(/\s+/)[0] || '',
      scores,
      includeLifeChapter: req.query?.context === 'onboarding',
      // Prompt 120: B1 is private too; same single door as L1.
      includeBlocker: req.query?.context === 'onboarding',
    });
    if (!card) return res.json({ card: null });

    // The QR on the front points at the person's own invite link. A failure
    // here only costs the QR, never the card.
    try {
      const code = await getOrCreateReferralCode(query, userId);
      const link = `${(process.env.CLIENT_URL || '').replace(/\/$/, '')}/join/${code}`;
      const qr = QRCode.create(link, { errorCorrectionLevel: 'M' });
      card.inviteLink = link;
      card.qr = { size: qr.modules.size, bits: Array.from(qr.modules.data, b => (b ? '1' : '0')).join('') };
    } catch (err) {
      console.error('[appOnboarding/getCard] invite QR unavailable', err?.message ?? err);
      card.inviteLink = null;
      card.qr = null;
    }
    res.json({ card });
  } catch (err) {
    console.error('[appOnboarding/getCard]', err);
    res.status(500).json({ error: 'Failed to load your card.' });
  }
}

// ── Phase 6: screen 09 ──────────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_SAVED_HIVES = 10;

// The person's area after screen 07: the profile is the source of truth
// (07 just wrote it); the waitlist metro is the fallback.
export async function loadUserArea(userId, profile) {
  const onlineOnly = profile?.location === 'Online';
  const { rows: [wait] } = await query('SELECT metro_key FROM site_waitlist WHERE user_id = $1', [userId]);
  let metroKey = null;
  if (!onlineOnly) metroKey = (await resolveMetro(profile?.location)) ?? wait?.metro_key ?? null;
  const metro = metroKey ? await metroByKey(metroKey) : null;
  const placeLabel = onlineOnly ? null : (profile?.location ?? null);
  return {
    onlineOnly, metroKey, placeLabel,
    short: areaShortFor({ placeLabel, metroKey, metroName: metro?.name ?? null }),
  };
}

function chosenInterests(profile) {
  return (Array.isArray(profile?.interests) ? profile.interests : []).filter(i => typeof i === 'string');
}

// GET /api/app-onboarding/recommendations[?scope=widen|online]
// Top 3, deterministic, display fields only (no score of any kind).
export async function getRecommendations(req, res) {
  try {
    const userId = req.userId;
    const journey = await loadJourneyRow(userId);
    if (!journey) return res.status(404).json({ error: 'Onboarding journey not found.' });
    const { rows: [profile] } = await query('SELECT * FROM profiles WHERE user_id = $1', [userId]);
    if (!profile || !chosenInterests(profile).length) {
      return res.status(409).json({ error: 'Finish your details first.', code: 'profile_required' });
    }
    const scope = ['widen', 'online'].includes(req.query?.scope) ? req.query.scope : null;
    const purposes = journey.purposes ?? [];
    const categoryKeys = hiveCategoryKeysFor(purposes);
    const [area, openMetroKeys, candidates] = await Promise.all([
      loadUserArea(userId, profile), getOpenMetros(), loadSuggestionCandidates(userId),
    ]);

    const scopeOpts = scope === 'widen' ? { radius: 'none', areaMetroKeys: openMetroKeys }
      : scope === 'online' || area.onlineOnly ? { onlineOnly: true }
      : { radius: 'saved' };
    const ranking = await rankHivesForUser(userId, { ...scopeOpts, categoryKeys, limit: null, profile, candidates });

    // Prompt 120: what usually gets in the way (B1, private) nudges the
    // order and adds one plain reason. Nothing about the answer itself
    // leaves this function.
    const blockers = blockersFrom(await loadResponseMap(userId));
    const signals = await loadBlockerSignals(ranking.ranked.map(e => e.hive.hive_id), blockers);
    const scored = ranking.ranked.map(e => ({ entry: e, ...blockerFit(e, blockers, signals, profile) }));
    const topScored = scored
      .sort((a, b) => ((b.entry.total + b.bonus) - (a.entry.total + a.bonus))
        || String(a.entry.hive.hive_id).localeCompare(String(b.entry.hive.hive_id)))
      .slice(0, 3);
    const top = topScored.map(s => s.entry);
    const blockerReason = new Map(topScored.filter(s => s.reason).map(s => [s.entry.hive.hive_id, s.reason]));
    const presented = await presentRankedHives(userId, profile, top, ranking.collabAnswers);
    const hives = presented
      .map(h => (blockerReason.has(h.hive_id) ? { ...h, reasons: [blockerReason.get(h.hive_id), ...(h.reasons ?? [])] } : h))
      .map(toDisplayHive);
    const mode = hives.length >= 3 ? 'matches' : hives.length ? 'partial' : 'none';

    // Fallback, always from real counts; a 0 count drops the option.
    const fallback = {};
    if (!scope) {
      const widenCount = filterCandidates(candidates, profile, { radius: 'none', areaMetroKeys: openMetroKeys, categoryKeys }).length;
      if (widenCount > 0 && !area.onlineOnly) {
        const { rows: metros } = await query('SELECT metro_key, name FROM metros WHERE metro_key = ANY($1) ORDER BY rank NULLS LAST', [openMetroKeys]);
        fallback.widen = { count: widenCount, areaNames: areaNamesFor(metros) };
      }
      const onlineCount = filterCandidates(candidates, profile, { onlineOnly: true, categoryKeys }).length;
      if (onlineCount > 0 && !area.onlineOnly) fallback.online = { count: onlineCount };
      const near = filterCandidates(candidates, profile, area.onlineOnly ? { onlineOnly: true } : { radius: 'saved' });
      const counts = {};
      for (const h of near) {
        const k = CATEGORY_KEY_FOR_NAME[h.category_name];
        if (k && !categoryKeys.includes(k)) counts[k] = (counts[k] ?? 0) + 1;
      }
      const relatedKey = Object.values(HIVE_CATEGORY_BY_PURPOSE)
        .filter(k => counts[k] > 0)
        .sort((a, b) => counts[b] - counts[a])[0];
      if (relatedKey) fallback.related = { categoryKey: relatedKey, label: HIVE_CATEGORY_LABELS[relatedKey], count: counts[relatedKey] };
      fallback.draft = journey.hive_draft ?? buildHiveDraft({
        purposes, primaryPurpose: journey.primary_purpose, interests: chosenInterests(profile),
        areaShort: area.short, onlineOnly: area.onlineOnly,
      });
      await query(
        'UPDATE app_onboarding_journeys SET rec_count = $2, last_seen_at = NOW() WHERE user_id = $1',
        [userId, hives.length],
      );
    }

    res.json({
      hives, mode, scope, fallback,
      areaShort: area.short, onlineOnly: area.onlineOnly,
      savedHiveIds: journey.saved_hive_ids ?? [],
      draftSaved: journey.hive_draft != null,
      alertOptIn: journey.alert_opt_in,
      freeHiveLimit: PLAN_LIMITS.free.ownedHives,
    });
  } catch (err) {
    console.error('[appOnboarding/getRecommendations]', err);
    res.status(500).json({ error: 'Failed to load Hives for you.' });
  }
}

// PUT /api/app-onboarding/saved-hives — { hiveIds }, max 10. Private: not a
// follow and not a join request.
export async function putSavedHives(req, res) {
  try {
    const userId = req.userId;
    const ids = req.body?.hiveIds;
    if (!Array.isArray(ids) || ids.length > MAX_SAVED_HIVES || !ids.every(id => typeof id === 'string' && UUID_RE.test(id))) {
      return res.status(400).json({ error: `Save up to ${MAX_SAVED_HIVES} Hives.` });
    }
    const unique = [...new Set(ids)];
    if (unique.length) {
      const { rows } = await query(
        `SELECT h.hive_id FROM hives h
          WHERE h.hive_id = ANY($2::uuid[]) AND h.discoverable = TRUE AND h.hive_status = 'active'
            AND NOT EXISTS (SELECT 1 FROM hive_monetization pm WHERE pm.hive_id = h.hive_id AND pm.state <> 'active')
            AND ${genderVisibleClause('h', '$1')}`,
        [userId, unique],
      );
      if (rows.length !== unique.length) return res.status(400).json({ error: 'One of those Hives isn’t available.' });
    }
    const { rows } = await query(
      `UPDATE app_onboarding_journeys SET saved_hive_ids = $2::jsonb, last_seen_at = NOW()
        WHERE user_id = $1 RETURNING saved_hive_ids`,
      [userId, JSON.stringify(unique)],
    );
    if (!rows.length) return res.status(404).json({ error: 'Onboarding journey not found.' });
    res.json({ savedHiveIds: rows[0].saved_hive_ids });
  } catch (err) {
    console.error('[appOnboarding/putSavedHives]', err);
    res.status(500).json({ error: 'Failed to save that Hive.' });
  }
}

// POST /api/app-onboarding/draft — saves the (possibly edited) draft.
export async function postDraft(req, res) {
  try {
    const userId = req.userId;
    const b = req.body ?? {};
    const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : '';
    if (!name || name.length > 60) return badRequest(res, 'name', 'Give your Hive a name (up to 60 characters).');
    if (!Object.prototype.hasOwnProperty.call(HIVE_CATEGORY_LABELS, b.categoryKey)) return badRequest(res, 'categoryKey', 'Unknown category.');
    const description = typeof b.description === 'string' ? b.description.trim() : '';
    if (description.length > 300) return badRequest(res, 'description', 'Keep the description under 300 characters.');
    const tags = Array.isArray(b.tags) ? b.tags : [];
    if (tags.length > 3 || !tags.every(t => typeof t === 'string' && t.trim() && t.length <= 40)) {
      return badRequest(res, 'tags', 'Up to 3 short tags.');
    }
    if (!['online', 'in-person', 'hybrid'].includes(b.locationType)) return badRequest(res, 'locationType', 'Unknown meeting type.');
    const draft = { name, categoryKey: b.categoryKey, description, tags: tags.map(t => t.trim()), locationType: b.locationType };
    const { rows } = await query(
      `UPDATE app_onboarding_journeys SET hive_draft = $2::jsonb, last_seen_at = NOW()
        WHERE user_id = $1 RETURNING hive_draft`,
      [userId, JSON.stringify(draft)],
    );
    if (!rows.length) return res.status(404).json({ error: 'Onboarding journey not found.' });
    res.json({ draft: rows[0].hive_draft });
  } catch (err) {
    console.error('[appOnboarding/postDraft]', err);
    res.status(500).json({ error: 'Failed to save your draft.' });
  }
}

// PUT /api/app-onboarding/alerts — { on }. One alert per selected category
// for the person's metro (NULL metro = online only). In preview only the
// journey flag changes; no alert rows are written.
export async function putAlerts(req, res) {
  try {
    const userId = req.userId;
    const on = req.body?.on;
    if (typeof on !== 'boolean') return res.status(400).json({ error: 'Send on: true or false.' });
    const journey = await loadJourneyRow(userId);
    if (!journey) return res.status(404).json({ error: 'Onboarding journey not found.' });

    if (!journey.is_preview) {
      if (on) {
        const { rows: [profile] } = await query('SELECT location, interests FROM profiles WHERE user_id = $1', [userId]);
        const area = await loadUserArea(userId, profile ?? {});
        const interests = chosenInterests(profile).slice(0, 5);
        for (const categoryKey of hiveCategoryKeysFor(journey.purposes ?? [])) {
          await query(
            `INSERT INTO community_alerts (user_id, category_key, metro_key, online_ok, interests, source)
             SELECT $1, $2, $3, TRUE, $4::jsonb, 'onboarding'
              WHERE NOT EXISTS (SELECT 1 FROM community_alerts
                                 WHERE user_id = $1 AND category_key = $2 AND metro_key IS NOT DISTINCT FROM $3)`,
            [userId, categoryKey, area.metroKey, JSON.stringify(interests)],
          );
        }
      } else {
        await query(`DELETE FROM community_alerts WHERE user_id = $1 AND source = 'onboarding'`, [userId]);
      }
    }
    await query('UPDATE app_onboarding_journeys SET alert_opt_in = $2, last_seen_at = NOW() WHERE user_id = $1', [userId, on]);
    res.json({ alertOptIn: on });
  } catch (err) {
    console.error('[appOnboarding/putAlerts]', err);
    res.status(500).json({ error: 'Failed to update your alert.' });
  }
}

// GET /api/app-onboarding/alerts — the notification-settings "Hive alerts"
// row (Prompt 112 §4). Own alerts only; labels only, no other user data.
export async function listAlerts(req, res) {
  try {
    const { rows } = await query(
      `SELECT a.alert_id, a.category_key, a.metro_key, m.name AS metro_name, a.notified_at, a.created_at
         FROM community_alerts a LEFT JOIN metros m ON m.metro_key = a.metro_key
        WHERE a.user_id = $1
        ORDER BY a.created_at, a.alert_id`,
      [req.userId],
    );
    res.json({
      alerts: rows.map(r => ({
        id: r.alert_id,
        categoryKey: r.category_key,
        category: HIVE_CATEGORY_LABELS[r.category_key] ?? r.category_key,
        area: r.metro_key ? (r.metro_name ?? r.metro_key) : 'Online',
        notifiedAt: r.notified_at,
      })),
    });
  } catch (err) {
    console.error('[appOnboarding/listAlerts]', err);
    res.status(500).json({ error: 'Failed to load your Hive alerts.' });
  }
}

// DELETE /api/app-onboarding/alerts/:alertId — own alerts only; anyone
// else's id (or a malformed one) is a 404, not a 403. Removing the last one
// turns the journey's alert_opt_in off.
export async function deleteAlert(req, res) {
  try {
    const userId = req.userId;
    const alertId = req.params?.alertId;
    if (typeof alertId !== 'string' || !UUID_RE.test(alertId)) return res.status(404).json({ error: 'Alert not found.' });
    const { rows } = await query(
      'DELETE FROM community_alerts WHERE alert_id = $1 AND user_id = $2 RETURNING alert_id', [alertId, userId],
    );
    if (!rows.length) return res.status(404).json({ error: 'Alert not found.' });
    const { rows: [{ left }] } = await query('SELECT COUNT(*)::int AS left FROM community_alerts WHERE user_id = $1', [userId]);
    if (left === 0) {
      await query('UPDATE app_onboarding_journeys SET alert_opt_in = FALSE WHERE user_id = $1', [userId]);
    }
    res.json({ removed: true, remaining: left });
  } catch (err) {
    console.error('[appOnboarding/deleteAlert]', err);
    res.status(500).json({ error: 'Failed to remove that alert.' });
  }
}

// ── Phases 7–9: GET /api/app-onboarding/summary ─────────────────────────
// What screens 10–12 show about the person: first name (only ever shown to
// them), area short name, identity, three interests, the names of saved
// Hives that are still visible, the draft name and the plan choice.
export async function getSummary(req, res) {
  try {
    const userId = req.userId;
    const journey = await loadJourneyRow(userId);
    if (!journey) return res.status(404).json({ error: 'Onboarding journey not found.' });
    const { rows: [profile] } = await query('SELECT full_name, location, interests FROM profiles WHERE user_id = $1', [userId]);
    const area = await loadUserArea(userId, profile ?? {});
    const savedIds = (journey.saved_hive_ids ?? []).filter(id => typeof id === 'string' && UUID_RE.test(id));
    const { rows: saved } = savedIds.length
      ? await query(
          `SELECT h.hive_id, h.hive_name FROM hives h
            WHERE h.hive_id = ANY($1::uuid[]) AND h.hive_status = 'active'
              AND ${genderVisibleClause('h', '$2')}`,
          [savedIds, userId],
        )
      : { rows: [] };
    const byId = new Map(saved.map(h => [h.hive_id, h.hive_name]));
    res.json({
      firstName: String(profile?.full_name ?? '').trim().split(/\s+/)[0] || '',
      areaShort: area.short,
      onlineOnly: area.onlineOnly,
      identity: journey.identity_primary
        ? { primary: journey.identity_primary, secondary: journey.identity_secondary ?? null }
        : null,
      interests: chosenInterests(profile).slice(0, 3),
      savedHives: savedIds.filter(id => byId.has(id)).map(id => ({ id, name: byId.get(id) })),
      draft: journey.hive_draft ? { name: journey.hive_draft.name } : null,
      planChoice: journey.plan_choice ?? null,
      isPreview: journey.is_preview,
    });
  } catch (err) {
    console.error('[appOnboarding/getSummary]', err);
    res.status(500).json({ error: 'Failed to load your summary.' });
  }
}

// ── Phase 9: POST /api/app-onboarding/complete ──────────────────────────
// Screen 12's "Enter TrueHive". Idempotent: a second call keeps the first
// completed_at. In preview it marks only the journey (nothing else is ever
// written here anyway).
export async function postComplete(req, res) {
  try {
    const userId = req.userId;
    const journey = await loadJourneyRow(userId);
    if (!journey) return res.status(404).json({ error: 'Onboarding journey not found.' });
    const route = Array.isArray(journey.route) ? journey.route : [];
    const finalIdx = route.findIndex(s => s?.screen === 'welcome_final');
    const { rows: [row] } = await query(
      `UPDATE app_onboarding_journeys
          SET status = 'completed', completed_at = COALESCE(completed_at, NOW()),
              current_screen = 'welcome_final',
              step_index = CASE WHEN $2::int >= 0 THEN $2::int ELSE step_index END,
              last_seen_at = NOW()
        WHERE user_id = $1
        RETURNING status, started_at, completed_at, is_preview`,
      [userId, finalIdx],
    );
    res.json({
      status: row.status,
      completedAt: row.completed_at,
      durationMs: Math.max(0, new Date(row.completed_at) - new Date(row.started_at)),
      isPreview: row.is_preview,
    });
  } catch (err) {
    console.error('[appOnboarding/postComplete]', err);
    res.status(500).json({ error: 'Failed to finish your welcome.' });
  }
}

const HOME_SHOW_DAYS = 30;
const SECONDS_PER_STEP = 15;

// Each item is computed from real data, never from a stored tick.
export async function buildChecklist(userId, journey) {
  const [{ rows: [profile] }, { rows: [counts] }] = await Promise.all([
    query('SELECT profile_photo_url, bio, skills FROM profiles WHERE user_id = $1', [userId]),
    query(
      `SELECT
         (SELECT COUNT(*) FROM hive_members WHERE user_id = $1 AND membership_status = 'active')::int AS memberships,
         (SELECT COUNT(*) FROM join_requests WHERE user_id = $1 AND status = 'pending')::int AS pending,
         EXISTS (SELECT 1 FROM hive_posts WHERE author_user_id = $1) AS posted`,
      [userId],
    ),
  ]);
  const purposes = Array.isArray(journey.purposes) ? journey.purposes : [];
  const skills = Array.isArray(profile?.skills) ? profile.skills : [];
  const items = [
    { key: 'personalize', label: 'Personalize your experience', done: journey.status === 'completed', link: '/onboarding' },
    { key: 'photo', label: 'Add a photo', done: Boolean(profile?.profile_photo_url), link: '/profile/edit#ps-s1' },
    { key: 'bio', label: 'Add a short bio', done: Boolean(String(profile?.bio ?? '').trim()), link: '/profile/edit#ps-s1' },
  ];
  if (purposes.includes('career') || purposes.includes('projects')) {
    items.push({ key: 'skills', label: 'Add your skills', done: skills.length > 0, link: '/profile/edit#ps-s4' });
  }
  items.push(
    { key: 'explore', label: 'Explore Hives picked for you', done: counts.pending > 0 || counts.memberships > 0, link: '#your-truehive-picks' },
    { key: 'join', label: 'Join or create your first Hive', done: counts.memberships > 0, link: '/find-your-hive' },
    { key: 'introduce', label: 'Introduce yourself', done: Boolean(counts.posted), link: 'compose' },
  );
  return items;
}

// GET /api/app-onboarding/home — the homepage "Your TrueHive" module.
export async function getHome(req, res) {
  try {
    const userId = req.userId;
    const { rows: [user] } = await query(
      'SELECT email, exclude_from_stats AS "excludeFromStats" FROM users WHERE user_id = $1', [userId],
    );
    if (!user || !(await appOnboardingV2For(user))) return res.json({ show: false });
    const journey = await loadJourneyRow(userId);
    if (!journey) return res.json({ show: false });

    const checklist = await buildChecklist(userId, journey);
    const done = checklist.filter(i => i.done).length;
    const recentlyCompleted = journey.completed_at
      && (Date.now() - new Date(journey.completed_at).getTime()) <= HOME_SHOW_DAYS * 86_400_000;
    const show = !journey.home_dismissed_at && (
      journey.status === 'active' || (done < checklist.length && Boolean(recentlyCompleted))
    );
    if (!show) return res.json({ show: false });

    const route = Array.isArray(journey.route) ? journey.route : [];
    const remainingSteps = Math.max(route.length - (journey.step_index ?? 0), 1);
    const savedIds = (journey.saved_hive_ids ?? []).filter(id => typeof id === 'string' && UUID_RE.test(id));
    const { rows: saved } = savedIds.length
      ? await query(
          `SELECT h.hive_id, h.hive_name, h.location, h.location_type, h.logo_url, h.banner_url, h.tags, c.category_name,
                  COUNT(hm.user_id) FILTER (WHERE hm.membership_status = 'active' AND ${excludeSystemClause('hm')})::int AS member_count,
                  BOOL_OR(hm.user_id = $2 AND hm.membership_status = 'active') AS is_member,
                  EXISTS (SELECT 1 FROM join_requests jr WHERE jr.hive_id = h.hive_id AND jr.user_id = $2 AND jr.status = 'pending') AS is_requested
             FROM hives h
             LEFT JOIN categories   c  ON c.category_id = h.category_id
             LEFT JOIN hive_members hm ON hm.hive_id    = h.hive_id
            WHERE h.hive_id = ANY($1::uuid[]) AND h.hive_status = 'active'
              AND ${genderVisibleClause('h', '$2')}
            GROUP BY h.hive_id, c.category_id, c.category_name
           HAVING BOOL_OR(hm.user_id = $2 AND hm.membership_status = 'active')
               OR (BOOL_AND(h.discoverable)
                   AND NOT EXISTS (SELECT 1 FROM hive_monetization pm WHERE pm.hive_id = h.hive_id AND pm.state <> 'active'))`,
          [savedIds, userId],
        )
      : { rows: [] };
    const byId = new Map(saved.map(h => [h.hive_id, h]));

    res.json({
      show: true,
      journey: {
        journeyId: journey.journey_id,
        status: journey.status,
        currentScreen: journey.current_screen,
        minutesLeft: Math.max(1, Math.ceil((remainingSteps * SECONDS_PER_STEP) / 60)),
        isPreview: journey.is_preview,
      },
      identity: journey.identity_primary
        ? { primary: journey.identity_primary, secondary: journey.identity_secondary ?? null }
        : null,
      purposes: journey.purposes ?? [],
      savedHives: savedIds.filter(id => byId.has(id)).map(id => {
        const h = byId.get(id);
        return {
          ...toDisplayHive(h),
          joinState: h.is_member ? 'member' : h.is_requested ? 'requested' : null,
        };
      }),
      draft: journey.hive_draft ? { name: journey.hive_draft.name } : null,
      checklist,
      // Prompt 120: the first-week tip for what usually gets in the way.
      // Only the member's own homepage asks for this.
      tip: journey.status === 'completed' ? homeTip(await loadResponseMap(userId)) : null,
    });
  } catch (err) {
    console.error('[appOnboarding/getHome]', err);
    res.status(500).json({ error: 'Failed to load your TrueHive.' });
  }
}

// POST /api/app-onboarding/home/dismiss
export async function postHomeDismiss(req, res) {
  try {
    const { rows } = await query(
      `UPDATE app_onboarding_journeys SET home_dismissed_at = COALESCE(home_dismissed_at, NOW())
        WHERE user_id = $1 RETURNING home_dismissed_at`,
      [req.userId],
    );
    if (!rows.length) return res.status(404).json({ error: 'Onboarding journey not found.' });
    res.json({ dismissed: true });
  } catch (err) {
    console.error('[appOnboarding/postHomeDismiss]', err);
    res.status(500).json({ error: 'Failed to dismiss.' });
  }
}
