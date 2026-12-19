// Prompt 111 §6.1 — the "Might suit you" ranking, moved out of
// hivesController.getSuggestions unchanged so onboarding screen 09 can reuse
// it. getSuggestions = rankHivesForUser (top 15) → sample 3 →
// presentRankedHives. With the default options every new filter below is a
// no-op, so "Might suit you" returns exactly what it did before; the
// equivalence check in checks/prompt111-onboarding.mjs holds that in place.
//
// The scoring itself (scorePurpose, getPairScore, blendScores, buildReasons)
// is called exactly as before and is not modified here.
import { query } from '../db/index.js';
import { getPairScore } from './pairScoreCache.js';
import { scorePurpose, aggregatePeopleFit, blendScores, buildReasons } from './compatibility.js';
import { readRefineFilters, matchesRefine } from './discoveryFilters.js';
import { excludeSystemClause } from './systemUser.js';
import { haversineMiles, formatDistance } from './distance.js';
import { openRolesClause } from './collab.js';
import { fits, genderVisibleClause } from './genderPolicy.js';
import { blockedIdsFor } from './blocks.js';
// Circular on purpose and safe: these are only read at call time, never
// while either module is being evaluated.
import {
  CATEGORY_KEY_FOR_NAME, resolveCollabAnswers, loadRolesByHive, buildCollabCardData,
} from '../controllers/hivesController.js';

// Every discoverable, active, non-full Hive the user isn't already in and is
// allowed to see. The query is getSuggestions' original, unchanged.
export async function loadSuggestionCandidates(userId) {
  const { rows } = await query(
    `SELECT h.*, c.category_name,
            COUNT(hm.user_id) FILTER (WHERE hm.membership_status = 'active' AND ${excludeSystemClause('hm')})::int AS member_count
     FROM hives h
     LEFT JOIN categories   c  ON c.category_id = h.category_id
     LEFT JOIN hive_members hm ON hm.hive_id    = h.hive_id
     WHERE h.discoverable = TRUE AND NOT EXISTS(SELECT 1 FROM hive_monetization pm WHERE pm.hive_id=h.hive_id AND pm.state<>'active') AND h.hive_status = 'active'
       AND ${openRolesClause('h')}
       AND ${genderVisibleClause('h', '$1')}
       AND NOT EXISTS (
         SELECT 1 FROM hive_members
         WHERE hive_id = h.hive_id AND user_id = $1 AND membership_status = 'active'
       )
     GROUP BY h.hive_id, c.category_id, c.category_name
     HAVING (h.max_members IS NULL OR
             COUNT(hm.user_id) FILTER (WHERE hm.membership_status = 'active' AND ${excludeSystemClause('hm')}) < h.max_members)`,
    [userId],
  );
  return rows;
}

// Distance + the onboarding-only area filters. Pure; no queries.
//   radius 'saved' — the caller's own saved radius and coordinates (never the
//                    live Quick Find slider), exactly as getSuggestions did
//   radius 'none'  — no distance limit
//   areaMetroKeys  — only in-person/hybrid Hives in these metros
//   onlineOnly     — only online Hives
//   categoryKeys   — only Hives in these category keys (social, professional, …)
export function filterCandidates(candidates, profile, {
  radius = 'saved', areaMetroKeys = null, onlineOnly = false, categoryKeys = null,
} = {}) {
  const origin = profile.latitude != null && profile.longitude != null
    ? { lat: profile.latitude, lng: profile.longitude }
    : null;
  const maxMiles = profile.max_distance_miles ?? null;
  const withDistance = candidates.map(hive => {
    const inRange = hive.location_type !== 'online' && hive.latitude != null && hive.longitude != null && origin;
    const rawMiles = inRange ? haversineMiles(origin.lat, origin.lng, hive.latitude, hive.longitude) : null;
    return { ...hive, _raw_miles: rawMiles, distance_miles: formatDistance(rawMiles) };
  });
  let out = (radius === 'none' || !origin || maxMiles == null)
    ? withDistance
    : withDistance.filter(hive => hive.location_type === 'online' || (hive._raw_miles != null && hive._raw_miles <= maxMiles));
  if (categoryKeys) out = out.filter(h => categoryKeys.includes(CATEGORY_KEY_FOR_NAME[h.category_name]));
  if (onlineOnly) out = out.filter(h => h.location_type === 'online');
  if (areaMetroKeys) out = out.filter(h => h.location_type !== 'online' && areaMetroKeys.includes(h.metro_key));
  return out;
}

// Scored and sorted, best first. Returns null when the user has no profile.
// `limit: null` keeps every candidate (onboarding re-sorts with a stable
// tie-break before taking its top 3).
export async function rankHivesForUser(userId, {
  categoryKeys = null, limit = 15, radius = 'saved', areaMetroKeys = null, onlineOnly = false,
  refineQuery = {}, body = undefined, profile: givenProfile = null, candidates: givenCandidates = null,
} = {}) {
  const profile = givenProfile
    ?? (await query('SELECT * FROM profiles WHERE user_id = $1', [userId])).rows[0];
  if (!profile) return null;

  const candidates = givenCandidates ?? await loadSuggestionCandidates(userId);
  const distanceFiltered = filterCandidates(candidates, profile, { radius, areaMetroKeys, onlineOnly, categoryKeys });

  // Resolved once per request (not per Hive) for each collab category —
  // "Might suit you" has no single selected category, so either could show
  // up among the candidates.
  const projectAnswers      = resolveCollabAnswers('project', profile, body);
  const professionalAnswers = resolveCollabAnswers('professional', profile, body);
  const rolesByHive = await loadRolesByHive(distanceFiltered.map(h => h.hive_id));

  const filters = await readRefineFilters(refineQuery);
  const sorted = distanceFiltered.filter(hive => matchesRefine(hive, filters))
    .map(hive => {
      const hiveCategoryKey = CATEGORY_KEY_FOR_NAME[hive.category_name] ?? null;
      const hiveRoles = rolesByHive[hive.hive_id] ?? [];
      const openRoles = hiveRoles.filter(r => r.status === 'open' && r.filled < r.slots);
      const collabAnswers = hiveCategoryKey === 'project' ? projectAnswers
        : hiveCategoryKey === 'professional' ? professionalAnswers : null;
      const { factors, total, details } = scorePurpose(profile, hive, null, {
        answers: collabAnswers?.answers, seekerSkills: collabAnswers?.seekerSkills, openRoles,
      });
      return { hive, factors, total, details, hiveCategoryKey, hiveRoles };
    })
    .sort((a, b) => b.total - a.total);
  const ranked = limit == null ? sorted : sorted.slice(0, limit);

  return { profile, ranked, collabAnswers: { projectAnswers, professionalAnswers } };
}

// The display rows getSuggestions has always returned, for the chosen
// entries (unchanged: members loaded, rescored with them, reasons built).
export async function presentRankedHives(userId, profile, picks, { projectAnswers, professionalAnswers }) {
  const blockedIds = await blockedIdsFor(userId);
  const results = [];
  for (const { hive, hiveCategoryKey, hiveRoles } of picks) {
    // account_status = 'active' was missed in Prompt 68 Part D's sweep of
    // this exact pattern elsewhere (matchHives, getHiveMembers, etc.) —
    // fixed here alongside the block filter since it's the same query.
    const { rows: memberProfiles } = await query(
      `SELECT p.* FROM hive_members hm
       JOIN profiles p ON p.user_id = hm.user_id
       JOIN users u ON u.user_id = hm.user_id AND u.account_status = 'active'
       WHERE hm.hive_id = $1 AND hm.membership_status = 'active' AND hm.user_id != $2
         AND hm.user_id != ALL($3) AND NOT u.is_system`,
      [hive.hive_id, userId, blockedIds],
    );

    // Rescored with memberProfiles now loaded, so Professional collab's
    // skills factor (vs current members) is accurate for what's displayed —
    // the ranking pass above scored without it to avoid a query per Hive.
    const openRoles = hiveRoles.filter(r => r.status === 'open' && r.filled < r.slots);
    const collabAnswers = hiveCategoryKey === 'project' ? projectAnswers
      : hiveCategoryKey === 'professional' ? professionalAnswers : null;
    const { factors, total, details } = scorePurpose(profile, hive, null, {
      answers: collabAnswers?.answers, seekerSkills: collabAnswers?.seekerSkills,
      openRoles, memberProfiles,
    });

    // Was scorePair() fresh on every request, which is exactly how this
    // surface drifted from Discovery and the profile page.
    const pairResults = [];
    for (const mp of memberProfiles) {
      const { total: pairTotal } = await getPairScore(profile, mp);
      pairResults.push({ user_id: mp.user_id, full_name: mp.full_name, pair_score: pairTotal });
    }
    pairResults.sort((a, b) => b.pair_score - a.pair_score);

    const peopleFit  = aggregatePeopleFit(pairResults.map(p => p.pair_score));
    const matchScore = blendScores(total, peopleFit);
    const reasons     = buildReasons(factors, peopleFit, pairResults, details);
    const collab      = buildCollabCardData(hiveCategoryKey, hive, hiveRoles, details);

    results.push({
      hive_id:       hive.hive_id,
      hive_name:     hive.hive_name,
      hive_code:     hive.hive_code,
      category_name: hive.category_name,
      // Design B (Prompt 109): the same presentation fields matchHives
      // already returns (it spreads h.*), so "Might suit you" cards can
      // show the owner's cover, logo and description. Only discoverable,
      // active Hives reach this list (see the WHERE clause above).
      description:   hive.description,
      banner_url:    hive.banner_url,
      logo_url:      hive.logo_url,
      tags:          hive.tags,
      member_count:  Number(hive.member_count),
      location:      hive.location,
      location_type: hive.location_type,
      distance_miles: hive.distance_miles,
      match_score:   matchScore,
      reasons,
      ...(collab ? { collab } : {}),
      is_seed:       hive.is_seed,
      gender_policy: hive.gender_policy,
      viewer_fits:   fits(hive.gender_policy, profile.gender),
    });
  }
  return results;
}
