import crypto from 'crypto';
import { query } from '../db/index.js';
import { MIN_AGE } from '../lib/policy.js';
import { flatten, norm } from '../lib/compatibility.js';
import { getPairScore } from '../lib/pairScoreCache.js';
import { isBlockedEitherWay } from '../lib/blocks.js';
import { contextFor, removeConnection, connectionCount, connectionList, recentConnections } from '../lib/connections.js';
import { follow, unfollow, followCounts, followState, followList, recentlyNotifiedFollow } from '../lib/follows.js';
import { createNotification } from './notificationsController.js';
import { excludeSystemClause } from '../lib/systemUser.js';
import { GENDERS, genderVisibleClause } from '../lib/genderPolicy.js';
import { geocode, reverseGeocode } from '../services/geocode.js';
import { validateUrl } from '../lib/validateUrl.js';
import { normalizeDeepDive } from '../lib/collabVocabulary.js';
import { hasPlus } from '../lib/billingStore.js';
import { destroyByUrl } from '../lib/cloudinaryDestroy.js';

const LINK_LABELS = ['LinkedIn', 'Portfolio', 'GitHub', 'Website', 'Other'];

// ── Profile photo / cover photo / quote (Prompt 103) ────────────────────────

// Exported for the 2b validator unit tests. null clears the field; a string
// must be our own Cloudinary upload, in this exact user's profiles/ folder —
// never another user's folder, never a foreign host. Anything else is a 400.
export function validateProfileImageUrl(value, userId) {
  if (value === null || value === '') return { value: null };
  if (typeof value !== 'string') return { error: 'Invalid image URL.' };
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const prefix = `https://res.cloudinary.com/${cloudName}/image/upload/`;
  if (!cloudName || !value.startsWith(prefix) || !value.includes(`/profiles/${userId}/`)) {
    return { error: 'Invalid image URL.' };
  }
  return { value };
}

// Exported for the 2b validator unit tests. Trims, collapses 3+ newlines to
// 2, then caps at 4 lines and 140 characters. Empty after trimming is a
// removal (null), not an error.
export function validateProfileQuote(raw) {
  if (raw == null) return { value: null };
  const trimmed = String(raw).trim().replace(/\n{3,}/g, '\n\n');
  if (!trimmed) return { value: null };
  if (trimmed.split('\n').length > 4) return { error: 'Quote must be 4 lines or fewer.' };
  if (trimmed.length > 140) return { error: 'Quote must be 140 characters or fewer.' };
  return { value: trimmed };
}

export const getProfile = async (req, res) => {
  try {
    const { rows } = await query(
      'SELECT * FROM profiles WHERE user_id = $1 LIMIT 1',
      [req.userId],
    );

    const [counts, connection_count, isPlus] = await Promise.all([followCounts(req.userId), connectionCount(req.userId), hasPlus(req.userId)]);
    return res.json({
      profile: rows[0] ? { ...rows[0], isPlus } : null,
      follower_count: counts.followers,
      following_count: counts.following,
      connection_count,
    });
  } catch (err) {
    console.error('[users/getProfile]', err);
    return res.status(500).json({ error: 'Failed to fetch profile.' });
  }
};

// Payment handles only (Prompt 62) — the rest of profile editing (bio,
// interests, etc.) goes through setupProfile below; this stub's scope is
// just the three handles Account Settings -> Payments saves.
const HANDLE_RE = /^[A-Za-z0-9_.-]{1,30}$/;
function validateHandle(raw, { stripDollar = false } = {}) {
  if (raw == null || String(raw).trim() === '') return { value: null };
  let v = String(raw).trim();
  if (stripDollar && v.startsWith('$')) v = v.slice(1);
  if (!HANDLE_RE.test(v)) {
    return { error: 'must be 1-30 characters of letters, numbers, underscores, periods or hyphens.' };
  }
  return { value: v };
}

export const updateProfile = async (req, res) => {
  try {
    const { venmoHandle, cashappHandle, paypalHandle } = req.body ?? {};
    const venmo = validateHandle(venmoHandle);
    if (venmo.error) return res.status(400).json({ error: `Venmo handle ${venmo.error}` });
    const cashapp = validateHandle(cashappHandle, { stripDollar: true });
    if (cashapp.error) return res.status(400).json({ error: `CashApp handle ${cashapp.error}` });
    const paypal = validateHandle(paypalHandle);
    if (paypal.error) return res.status(400).json({ error: `PayPal handle ${paypal.error}` });

    const { rows: [updated] } = await query(
      `UPDATE profiles SET venmo_handle = $1, cashapp_handle = $2, paypal_handle = $3
        WHERE user_id = $4
      RETURNING venmo_handle, cashapp_handle, paypal_handle`,
      [venmo.value, cashapp.value, paypal.value, req.userId],
    );
    if (!updated) return res.status(404).json({ error: 'Profile not found.' });
    res.json({ profile: updated });
  } catch (err) {
    console.error('[users/updateProfile]', err);
    res.status(500).json({ error: 'Failed to update your payment handles.' });
  }
};

// Partial Deep Dive saves (Professional title/org, and skills picked while
// answering Project/Professional questions). Deliberately separate from
// setupProfile's full upsert, which would overwrite every other column
// (including the three payment handles) with whatever happens to be absent
// from this narrower request body.
export const updateCollabProfile = async (req, res) => {
  try {
    const userId = req.userId;
    const { headline, schoolCompany, addSkills, links, deepDive } = req.body ?? {};

    const sets = [];
    const vals = [];
    let i = 1;

    if (headline !== undefined) {
      const h = typeof headline === 'string' ? headline.trim() : '';
      if (h.length > 80) return res.status(400).json({ error: 'Headline must be 80 characters or fewer.' });
      sets.push(`headline = $${i++}`); vals.push(h || null);
    }
    if (typeof schoolCompany === 'string' && schoolCompany.trim()) {
      const s = schoolCompany.trim();
      if (s.length > 120) return res.status(400).json({ error: 'Company or school must be 120 characters or fewer.' });
      sets.push(`school_company = $${i++}`); vals.push(s);
    }

    if (addSkills !== undefined) {
      if (!Array.isArray(addSkills) || addSkills.length > 30) {
        return res.status(400).json({ error: 'addSkills must be an array of at most 30 strings.' });
      }
      const cleaned = addSkills.map(s => String(s).trim()).filter(Boolean);
      if (cleaned.some(s => s.length > 60)) {
        return res.status(400).json({ error: 'Each skill must be 60 characters or fewer.' });
      }
      const { rows: [existing] } = await query('SELECT skills FROM profiles WHERE user_id = $1', [userId]);
      const current = existing?.skills ?? [];
      // Dedupe case-insensitively on the text after the emoji, same rule the
      // Deep Dive's skill picker uses — "Python" and "🐍 Python" are one skill.
      const labelOf = s => s.split(' ').slice(1).join(' ').toLowerCase() || s.toLowerCase();
      const seen = new Set(current.map(labelOf));
      const merged = [...current];
      for (const s of cleaned) {
        const label = labelOf(s);
        if (!seen.has(label)) { seen.add(label); merged.push(s); }
      }
      sets.push(`skills = $${i++}`); vals.push(JSON.stringify(merged));
    }

    if (links !== undefined) {
      if (!Array.isArray(links) || links.length > 3) {
        return res.status(400).json({ error: 'links must be an array of at most 3 items.' });
      }
      const cleaned = [];
      const seenUrls = new Set();
      for (const l of links) {
        const label = LINK_LABELS.includes(l?.label) ? l.label : null;
        if (!label) return res.status(400).json({ error: `Link label must be one of: ${LINK_LABELS.join(', ')}.` });
        const { url, error } = validateUrl(l?.url);
        if (error) return res.status(400).json({ error });
        if (!url || seenUrls.has(url)) continue; // empty or duplicate URL -> dropped, not an error
        seenUrls.add(url);
        cleaned.push({ label, url });
      }
      sets.push(`links = $${i++}`); vals.push(JSON.stringify(cleaned));
    }

    // Deep Dive answers are never trusted pre-normalized from the client —
    // normalizeDeepDive runs again here, server-side, and only this
    // category's key in deep_dive_answers is replaced.
    if (deepDive !== undefined) {
      const { category, answers } = deepDive ?? {};
      if (category !== 'project' && category !== 'professional') {
        return res.status(400).json({ error: 'deepDive.category must be "project" or "professional".' });
      }
      const normalized = normalizeDeepDive(category, answers ?? {});
      const { rows: [existing] } = await query('SELECT deep_dive_answers FROM profiles WHERE user_id = $1', [userId]);
      const current = existing?.deep_dive_answers ?? {};
      const merged = { ...current, [category]: { ...normalized, saved_at: new Date().toISOString() } };
      sets.push(`deep_dive_answers = $${i++}`); vals.push(JSON.stringify(merged));
    }

    if (!sets.length) {
      const { rows: [current] } = await query(
        'SELECT headline, school_company, skills, links, deep_dive_answers FROM profiles WHERE user_id = $1', [userId],
      );
      if (!current) return res.status(404).json({ error: 'Profile not found.' });
      return res.json({
        headline: current.headline, schoolCompany: current.school_company, skills: current.skills,
        links: current.links, deepDiveAnswers: current.deep_dive_answers,
      });
    }

    sets.push('updated_at = NOW()');
    vals.push(userId);
    const { rows: [updated] } = await query(
      `UPDATE profiles SET ${sets.join(', ')} WHERE user_id = $${i}
       RETURNING headline, school_company, skills, links, deep_dive_answers`,
      vals,
    );
    if (!updated) return res.status(404).json({ error: 'Profile not found.' });
    res.json({
      headline: updated.headline, schoolCompany: updated.school_company, skills: updated.skills,
      links: updated.links, deepDiveAnswers: updated.deep_dive_answers,
    });
  } catch (err) {
    console.error('[users/updateCollabProfile]', err);
    res.status(500).json({ error: 'Failed to save your profile.' });
  }
};

export const setupProfile = async (req, res) => {
  try {
    const userId = req.userId;
    const body = req.body ?? {};

    const {
      full_name,
      age,
      location,
      school_company,
      bio,
      interests,
      skills,
      goals,
      availability,
      group_size_preference,
      connection_preference,
      connection_purposes,
      social_preferences,
    } = body;

    // Omitted entirely -> keep the current photo (the full editor used to
    // always send null here, wiping any photo saved from /profile). An
    // explicit null still removes it; a string is validated like 2b's.
    const photoProvided = 'profile_photo_url' in body;
    let photoValue = null;
    if (photoProvided) {
      const { value, error } = validateProfileImageUrl(body.profile_photo_url, userId);
      if (error) return res.status(400).json({ error });
      photoValue = value;
    }

    if (age != null && age !== '') {
      const parsedAge = parseInt(age, 10);
      if (isNaN(parsedAge) || parsedAge < MIN_AGE) {
        return res.status(400).json({ error: `You must be at least ${MIN_AGE} years old to use TrueHive.` });
      }
    }

    const newLocation = location || null;

    // Only re-geocode when the location text actually changed — the common
    // case here is "saved every other field, location untouched," and
    // Nominatim shouldn't be hit on every save just because the form resubmits.
    const { rows: [existing] } = await query(
      `SELECT location, latitude, longitude FROM profiles WHERE user_id = $1`,
      [userId],
    );

    let latitude = existing?.latitude ?? null;
    let longitude = existing?.longitude ?? null;
    if (newLocation !== (existing?.location ?? null)) {
      if (newLocation) {
        const geo = await geocode(newLocation);
        latitude = geo?.latitude ?? null;
        longitude = geo?.longitude ?? null;
      } else {
        latitude = null;
        longitude = null;
      }
    }

    const { rows } = await query(
      `INSERT INTO profiles (
         user_id, full_name, age, location, school_company, bio, profile_photo_url,
         interests, skills, goals, availability,
         group_size_preference, connection_preference,
         connection_purposes, social_preferences,
         latitude, longitude
       ) VALUES (
         $1,  $2,  $3,  $4,  $5,  $6,  $7,
         $8,  $9,  $10, $11,
         $12, $13,
         $14, $15,
         $16, $17
       )
       ON CONFLICT (user_id) DO UPDATE SET
         full_name             = EXCLUDED.full_name,
         age                   = EXCLUDED.age,
         location              = EXCLUDED.location,
         school_company        = EXCLUDED.school_company,
         bio                   = EXCLUDED.bio,
         profile_photo_url     = CASE WHEN $18 THEN EXCLUDED.profile_photo_url ELSE profiles.profile_photo_url END,
         interests             = EXCLUDED.interests,
         skills                = EXCLUDED.skills,
         goals                 = EXCLUDED.goals,
         availability          = EXCLUDED.availability,
         group_size_preference = EXCLUDED.group_size_preference,
         connection_preference = EXCLUDED.connection_preference,
         connection_purposes   = EXCLUDED.connection_purposes,
         social_preferences    = EXCLUDED.social_preferences,
         latitude               = EXCLUDED.latitude,
         longitude              = EXCLUDED.longitude,
         updated_at            = NOW()
       RETURNING profile_id, user_id`,
      [
        userId,
        full_name        || null,
        age != null && age !== '' ? parseInt(age, 10) : null,
        newLocation,
        school_company   || null,
        bio              || null,
        photoValue,
        JSON.stringify(interests          ?? []),
        JSON.stringify(skills             ?? []),
        JSON.stringify(goals              ?? []),
        JSON.stringify(availability       ?? []),
        group_size_preference || null,
        connection_preference || null,
        JSON.stringify(connection_purposes ?? []),
        JSON.stringify(social_preferences  ?? {}),
        latitude,
        longitude,
        photoProvided,
      ],
    );

    return res.status(200).json({ profile: rows[0] });
  } catch (err) {
    console.error('[users/setupProfile]', err);
    return res.status(500).json({ error: 'Failed to save profile.' });
  }
};

// "Use my current location" (Deep Dive) — browser geolocation coords, rounded
// to 2 decimals (~1km) before they ever touch the database, so no finer-grained
// location than that is ever stored or could later leak.
export const setLocationFromCoords = async (req, res) => {
  try {
    const { latitude, longitude } = req.body ?? {};
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'Valid latitude and longitude are required.' });
    }

    const roundedLat = Math.round(lat * 100) / 100;
    const roundedLng = Math.round(lng * 100) / 100;
    const place = await reverseGeocode(roundedLat, roundedLng);
    const label = place?.label ?? null;

    const { rows: [updated] } = await query(
      `UPDATE profiles SET
         latitude = $1, longitude = $2, location = COALESCE($3, location), updated_at = NOW()
       WHERE user_id = $4
       RETURNING location`,
      [roundedLat, roundedLng, label, req.userId],
    );
    if (!updated) return res.status(404).json({ error: 'Profile not found.' });

    return res.json({ location: updated.location });
  } catch (err) {
    console.error('[users/setLocationFromCoords]', err);
    return res.status(500).json({ error: 'Failed to save your location.' });
  }
};

// Deep Dive's distance-radius question — a single-column save, deliberately
// separate from setupProfile so finishing the questionnaire can never null
// any other profile field.
export const setMaxDistance = async (req, res) => {
  try {
    const { maxDistanceMiles } = req.body ?? {};
    const value = maxDistanceMiles === null ? null : parseInt(maxDistanceMiles, 10);
    if (value !== null && (isNaN(value) || value <= 0)) {
      return res.status(400).json({ error: 'maxDistanceMiles must be a positive integer or null.' });
    }

    const { rows: [updated] } = await query(
      `UPDATE profiles SET max_distance_miles = $1, updated_at = NOW()
       WHERE user_id = $2
       RETURNING max_distance_miles`,
      [value, req.userId],
    );
    if (!updated) return res.status(404).json({ error: 'Profile not found.' });

    return res.json({ max_distance_miles: updated.max_distance_miles });
  } catch (err) {
    console.error('[users/setMaxDistance]', err);
    return res.status(500).json({ error: 'Failed to save your distance preference.' });
  }
};

export const getCompatibility = async (req, res) => {
  try {
    // TODO: compute and return compatibility score between user and hive
    res.json({ score: null, reasons: [], message: 'getCompatibility — not yet implemented' });
  } catch (err) {
    console.error('[users/getCompatibility]', err);
    res.status(500).json({ error: 'Failed to load compatibility.' });
  }
};

export const getActivity = async (req, res) => {
  try {
    const userId = req.userId;
    const { rows } = await query(
      `SELECT label, ts, type FROM (
         SELECT 'Joined TrueHive' AS label, u.created_at AS ts, 'joined' AS type
         FROM users u WHERE u.user_id = $1
         UNION ALL
         SELECT 'Updated your profile' AS label, p.updated_at AS ts, 'profile' AS type
         FROM profiles p JOIN users u ON u.user_id = p.user_id
         WHERE p.user_id = $1
           AND p.updated_at > u.created_at + INTERVAL '1 minute'
         UNION ALL
         SELECT 'Joined ' || h.hive_name AS label, hm.joined_at AS ts, 'hive' AS type
         FROM hive_members hm JOIN hives h ON h.hive_id = hm.hive_id
         WHERE hm.user_id = $1 AND hm.membership_status = 'active' AND h.hive_status <> 'deleted'
       ) a
       ORDER BY ts DESC
       LIMIT 5`,
      [userId],
    );
    return res.json({ activity: rows });
  } catch (err) {
    console.error('[users/getActivity]', err);
    return res.status(500).json({ error: 'Failed to fetch activity.' });
  }
};

// ── Member profile (another user, viewed by the logged-in member) ────────────
//
// Every section is scoped to what the VIEWER may see:
//   Hive History  mirrors hivesController.js:493 — a Hive is private when
//                 discoverable = FALSE and the viewer has no active membership.
//   Activity      mirrors postsController._assertCanRead — member, OR follower
//                 when the post is visibility='public'. Expressed as SQL
//                 because that helper gates a single post, not a list.

// Literal intersection of two chip lists, matching how overlapScore compares
// them (norm()), but returning the target's original strings for display.
function sharedItems(aRaw, bRaw) {
  const aSet = new Set(flatten(aRaw));
  const seen = new Set();
  const out = [];
  for (const raw of (Array.isArray(bRaw) ? bRaw : flatten(bRaw))) {
    const n = norm(typeof raw === 'object' ? JSON.stringify(raw) : raw);
    if (aSet.has(n) && !seen.has(n)) { seen.add(n); out.push(String(raw)); }
  }
  return out;
}

function parseJsonish(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') { try { return JSON.parse(v); } catch { return []; } }
  return v ?? [];
}

export const getMemberProfile = async (req, res) => {
  try {
    const viewerId = req.userId;
    const targetId = req.params.id;

    if (targetId === viewerId) {
      return res.status(400).json({ error: 'Use /api/users/profile for your own profile.' });
    }

    // 404, not 403 — a block is invisible in both directions, same as a
    // pair chat is to a non-member.
    if (await isBlockedEitherWay(viewerId, targetId)) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    const { rows: [target] } = await query(
      `SELECT p.*, u.created_at AS joined_at, u.last_login
         FROM profiles p
         JOIN users u ON u.user_id = p.user_id
        WHERE p.user_id = $1 AND u.account_status = 'active'`,
      [targetId],
    );
    if (!target) return res.status(404).json({ error: 'Member not found.' });

    const { rows: [viewer] } = await query(
      `SELECT * FROM profiles WHERE user_id = $1`, [viewerId],
    );

    // ── Shared Hives ───────────────────────────────────────────────────────
    const { rows: sharedHives } = await query(
      `SELECT h.hive_id, h.hive_name, h.logo_url, h.banner_url,
              h.location_type, c.category_name
         FROM hive_members a
         JOIN hive_members b ON b.hive_id = a.hive_id
                            AND b.user_id = $2
                            AND b.membership_status = 'active'
         JOIN hives h        ON h.hive_id = a.hive_id
         LEFT JOIN categories c ON c.category_id = h.category_id
        WHERE a.user_id = $1 AND a.membership_status = 'active' AND h.hive_status <> 'deleted'
        ORDER BY h.hive_name`,
      [viewerId, targetId],
    );

    // ── Hive History — private Hives the viewer is not in are excluded ──────
    const { rows: hiveHistory } = await query(
      `SELECT h.hive_id, h.hive_name, h.discoverable, c.category_name,
              hm.role, hm.joined_at,
              EXISTS(SELECT 1 FROM hive_members v
                      WHERE v.hive_id = h.hive_id AND v.user_id = $1
                        AND v.membership_status = 'active') AS viewer_is_member
         FROM hive_members hm
         JOIN hives h ON h.hive_id = hm.hive_id
         LEFT JOIN categories c ON c.category_id = h.category_id
        WHERE hm.user_id = $2
          AND hm.membership_status = 'active'
          AND h.hive_status <> 'deleted'
          AND ${genderVisibleClause('h', '$1')}
          AND (
            h.discoverable = TRUE
            OR EXISTS(SELECT 1 FROM hive_members v
                       WHERE v.hive_id = h.hive_id AND v.user_id = $1
                         AND v.membership_status = 'active')
          )
        ORDER BY hm.joined_at DESC`,
      [viewerId, targetId],
    );

    // ── Compatibility ──────────────────────────────────────────────────────
    // Read the cache first, then compute and write through — the same pattern
    // as hivesController.js:119-142. getHiveRequests already displays this
    // cached number as "% with you", so reading it keeps the two consistent.
    let compatibility = null;

    if (viewer) {
      const interestsShared = sharedItems(viewer.interests, parseJsonish(target.interests));
      const skillsShared    = sharedItems(viewer.skills,    parseJsonish(target.skills));

      // interests + goals + availability carry 75% of the weight; personality
      // and age fall back to a flat 50, so a sparse profile still scores ~13.
      // That looks like signal and is not, so it gets its own state.
      const enough =
        (flatten(viewer.interests).length > 0 && flatten(target.interests).length > 0) ||
        (flatten(viewer.goals).length     > 0 && flatten(target.goals).length     > 0);

      // Shared with Discovery and suggestions (lib/pairScoreCache.js). This
      // used to read with no freshness filter and write DO NOTHING, so a row
      // older than the 7-day window lived on here after the other surfaces had
      // recomputed it.
      const { total, factors, source } = await getPairScore(viewer, target);

      compatibility = {
        total: Math.round(total),
        factors,
        enoughData: enough,
        source,
        sharedInterests: interestsShared,
        sharedSkills:    skillsShared,
      };
    }

    // Blocked pairs 404 above, so the mode here is 'direct' or 'request'.
    const ctx = (await contextFor(viewerId, [targetId])).get(targetId);
    const connection = { connected: !!ctx?.connected, via: ctx?.via ?? null };
    const dm_mode = ctx && (ctx.sharedHive || ctx.connected) ? 'direct' : 'request';

    // ── Follow + network (Prompt 87) ───────────────────────────────────────
    // public_hives: Hives the target is an active member of that anyone can
    // find — discoverable, not deleted, not closed. viewer_status drives the
    // Join / "You're a member" / "Requested" choice on each row.
    const [counts, connection_count, fstate, { rows: publicHives }, targetIsPlus] = await Promise.all([
      followCounts(targetId),
      connectionCount(targetId),
      followState(viewerId, targetId),
      query(
        `SELECT h.hive_id, h.hive_name, h.logo_url, h.banner_url, c.category_name,
                (SELECT COUNT(*)::int FROM hive_members m
                  WHERE m.hive_id = h.hive_id AND m.membership_status = 'active'
                    AND ${excludeSystemClause('m')}) AS member_count,
                CASE
                  WHEN EXISTS (SELECT 1 FROM hive_members v
                                WHERE v.hive_id = h.hive_id AND v.user_id = $2 AND v.membership_status = 'active') THEN 'member'
                  WHEN EXISTS (SELECT 1 FROM join_requests jr
                                WHERE jr.hive_id = h.hive_id AND jr.user_id = $2 AND jr.status = 'pending') THEN 'pending'
                  ELSE 'none'
                END AS viewer_status
           FROM hive_members hm
           JOIN hives h ON h.hive_id = hm.hive_id
           LEFT JOIN categories c ON c.category_id = h.category_id
          WHERE hm.user_id = $1 AND hm.membership_status = 'active'
            AND h.discoverable = TRUE AND h.hive_status = 'active' AND h.deleted_at IS NULL
            AND ${genderVisibleClause('h', '$2')}
          ORDER BY hm.joined_at DESC
          LIMIT 12`,
        [targetId, viewerId],
      ),
      hasPlus(targetId),
    ]);

    return res.json({
      connection,
      dm_mode,
      follower_count:     counts.followers,
      following_count:    counts.following,
      connection_count,
      is_following:       fstate.following,
      follows_you:        fstate.follows_you,
      public_hives:       publicHives,
      shares_active_hive: !!ctx?.sharedHive,
      profile: {
        user_id: target.user_id,
        full_name: target.full_name,
        headline: target.headline,
        location: target.location,
        school_company: target.school_company,
        bio: target.bio,
        profile_photo_url: target.profile_photo_url,
        cover_photo_url: target.cover_photo_url,
        profile_quote: target.profile_quote,
        interests: target.interests,
        skills: target.skills,
        goals: target.goals,
        availability: target.availability,
        group_size_preference: target.group_size_preference,
        connection_preference: target.connection_preference,
        connection_purposes: target.connection_purposes,
        social_preferences: target.social_preferences,
        links: target.links,
        joined_at: target.joined_at,
        last_login: target.last_login,
        isPlus: targetIsPlus,
      },
      compatibility,
      sharedHives,
      hiveHistory,
    });
  } catch (err) {
    console.error('[users/getMemberProfile]', err);
    return res.status(500).json({ error: 'Failed to load member profile.' });
  }
};

// ── Follows (Prompt 87) ───────────────────────────────────────────────────────
// POST /api/users/:id/follow — idempotent. "{name} started following you"
// goes out only on a real new follow, and not again if this same person
// already triggered one in the last 24 h (follow → unfollow → follow).
export const followUser = async (req, res) => {
  try {
    const followerId = req.userId;
    const followedId = req.params.id;
    const { created } = await follow(followerId, followedId);
    res.json({ following: true });
    if (created && !(await recentlyNotifiedFollow(followerId, followedId))) {
      const { rows: [me] } = await query(`SELECT full_name FROM profiles WHERE user_id = $1`, [followerId]);
      await createNotification({
        userId: followedId,
        type: 'new_follower',
        title: `${me?.full_name ?? 'Someone'} started following you`,
        actorUserId: followerId,
        link: `/profile/${followerId}`,
      });
    }
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[users/followUser]', err);
    if (!res.headersSent) res.status(500).json({ error: 'Failed to follow.' });
  }
};

// DELETE /api/users/:id/follow — idempotent, silent.
export const unfollowUser = async (req, res) => {
  try {
    await unfollow(req.userId, req.params.id);
    res.json({ following: false });
  } catch (err) {
    console.error('[users/unfollowUser]', err);
    res.status(500).json({ error: 'Failed to unfollow.' });
  }
};

const pageOffset = (q) => Math.min(100000, Math.max(0, Math.trunc(Number(q.offset)) || 0));

// GET /api/users/:id/followers | /following — 404 across a block, the same
// as the profile itself.
async function listFollows(req, res, direction) {
  try {
    if (await isBlockedEitherWay(req.userId, req.params.id)) {
      return res.status(404).json({ error: 'Member not found.' });
    }
    res.json(await followList(req.userId, req.params.id, direction, pageOffset(req.query)));
  } catch (err) {
    console.error(`[users/${direction}]`, err);
    res.status(500).json({ error: 'Failed to load people.' });
  }
}
export const getFollowers = (req, res) => listFollows(req, res, 'followers');
export const getFollowing = (req, res) => listFollows(req, res, 'following');

// GET /api/users/me/connections?q=&offset=
export const getMyConnections = async (req, res) => {
  try {
    res.json(await connectionList(req.userId, req.query.q ?? '', pageOffset(req.query)));
  } catch (err) {
    console.error('[users/getMyConnections]', err);
    res.status(500).json({ error: 'Failed to load connections.' });
  }
};

// GET /api/users/me/network — the Home "Your Network" panel (Prompt 101:
// connections only; follower/following counts live on profile pages).
export const getMyNetwork = async (req, res) => {
  try {
    const [connections, recent] = await Promise.all([
      connectionCount(req.userId), recentConnections(req.userId, 4),
    ]);
    res.json({ connections, recent });
  } catch (err) {
    console.error('[users/getMyNetwork]', err);
    res.status(500).json({ error: 'Failed to load your network.' });
  }
};

// PUT /api/users/profile/gender { gender } — the only write path for a
// member's private gender (Prompt 88). One of GENDERS or null (Not set).
// Changing it never removes you from Hives you're already in; it only
// decides what you can find and join from now on.
export const updateGender = async (req, res) => {
  try {
    const { gender } = req.body ?? {};
    if (gender !== null && !GENDERS.includes(gender)) {
      return res.status(400).json({ error: 'Choose Woman, Man, Non-binary, Prefer not to say, or Not set.' });
    }
    const { rows: [row] } = await query(
      `UPDATE profiles SET gender = $1, updated_at = NOW() WHERE user_id = $2 RETURNING gender`,
      [gender, req.userId],
    );
    if (!row) return res.status(404).json({ error: 'Profile not found.' });
    res.json({ gender: row.gender });
  } catch (err) {
    console.error('[users/updateGender]', err);
    res.status(500).json({ error: 'Failed to save.' });
  }
};

// GET /api/users/me/upload-signature — a personal post's photo (Prompt 87).
// Same signing as the Hive post upload, into posts/{userId}, images only;
// createPost accepts a personal media_url only from that folder.
export const getPersonalUploadSignature = async (req, res) => {
  try {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey    = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    if (!cloudName || !apiKey || !apiSecret) {
      return res.status(503).json({ error: 'Photo uploads are not configured yet.' });
    }
    const allowed_formats = 'jpeg,jpg,png,webp';
    const folder    = `posts/${req.userId}`;
    const timestamp = Math.round(Date.now() / 1000);
    const signature = crypto.createHash('sha1')
      .update(`allowed_formats=${allowed_formats}&folder=${folder}&timestamp=${timestamp}${apiSecret}`)
      .digest('hex');
    res.json({ signature, timestamp, api_key: apiKey, cloud_name: cloudName, folder, allowed_formats });
  } catch (err) {
    console.error('[users/getPersonalUploadSignature]', err);
    res.status(500).json({ error: 'Failed to prepare the upload.' });
  }
};

// GET /api/users/me/profile-upload-signature — profile/cover photo (Prompt 103).
// Same signing as getPersonalUploadSignature, into profiles/{userId}; the
// appearance save endpoint only accepts a URL from that folder.
export const getProfileUploadSignature = async (req, res) => {
  try {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey    = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    if (!cloudName || !apiKey || !apiSecret) {
      return res.status(503).json({ error: 'Photo uploads are not configured yet.' });
    }
    const allowed_formats = 'jpeg,jpg,png,webp';
    const folder    = `profiles/${req.userId}`;
    const timestamp = Math.round(Date.now() / 1000);
    const signature = crypto.createHash('sha1')
      .update(`allowed_formats=${allowed_formats}&folder=${folder}&timestamp=${timestamp}${apiSecret}`)
      .digest('hex');
    res.json({ signature, timestamp, api_key: apiKey, cloud_name: cloudName, folder, allowed_formats });
  } catch (err) {
    console.error('[users/getProfileUploadSignature]', err);
    res.status(500).json({ error: 'Failed to prepare the upload.' });
  }
};

// PATCH /api/users/profile/appearance — photo, cover and quote (Prompt 103).
// Every field is optional; only the ones present in the body change.
export const updateProfileAppearance = async (req, res) => {
  try {
    const userId = req.userId;
    const body = req.body ?? {};
    const sets = [];
    const vals = [];
    let i = 1;
    let nextPhoto, nextCover;

    if ('profile_photo_url' in body) {
      const { value, error } = validateProfileImageUrl(body.profile_photo_url, userId);
      if (error) return res.status(400).json({ error });
      nextPhoto = value;
      sets.push(`profile_photo_url = $${i++}`); vals.push(value);
    }
    if ('cover_photo_url' in body) {
      const { value, error } = validateProfileImageUrl(body.cover_photo_url, userId);
      if (error) return res.status(400).json({ error });
      nextCover = value;
      sets.push(`cover_photo_url = $${i++}`); vals.push(value);
    }
    if ('profile_quote' in body) {
      const { value, error } = validateProfileQuote(body.profile_quote);
      if (error) return res.status(400).json({ error });
      sets.push(`profile_quote = $${i++}`); vals.push(value);
    }

    if (!sets.length) {
      const { rows: [current] } = await query(
        'SELECT profile_photo_url, cover_photo_url, profile_quote FROM profiles WHERE user_id = $1', [userId],
      );
      if (!current) return res.status(404).json({ error: 'Profile not found.' });
      return res.json(current);
    }

    const { rows: [old] } = await query(
      'SELECT profile_photo_url, cover_photo_url FROM profiles WHERE user_id = $1', [userId],
    );

    sets.push('updated_at = NOW()');
    vals.push(userId);
    const { rows: [updated] } = await query(
      `UPDATE profiles SET ${sets.join(', ')} WHERE user_id = $${i}
       RETURNING profile_photo_url, cover_photo_url, profile_quote`,
      vals,
    );
    if (!updated) return res.status(404).json({ error: 'Profile not found.' });
    res.json(updated);

    // Best-effort cleanup of a replaced/removed image — never blocks the
    // response, never surfaces a failure to the client.
    const ownFolder = url => typeof url === 'string' && url.includes(`/profiles/${userId}/`);
    if (nextPhoto !== undefined && old?.profile_photo_url && old.profile_photo_url !== nextPhoto && ownFolder(old.profile_photo_url)) {
      destroyByUrl(old.profile_photo_url).then(r => { if (!r.ok && !r.skipped) console.error('[users/updateProfileAppearance] photo cleanup failed', r.error); }).catch(() => {});
    }
    if (nextCover !== undefined && old?.cover_photo_url && old.cover_photo_url !== nextCover && ownFolder(old.cover_photo_url)) {
      destroyByUrl(old.cover_photo_url).then(r => { if (!r.ok && !r.skipped) console.error('[users/updateProfileAppearance] cover cleanup failed', r.error); }).catch(() => {});
    }
  } catch (err) {
    console.error('[users/updateProfileAppearance]', err);
    if (!res.headersSent) res.status(500).json({ error: 'Failed to save.' });
  }
};

// DELETE /api/users/:id/connection — silent; the other person isn't told.
export const deleteConnection = async (req, res) => {
  try {
    if (req.params.id === req.userId) return res.status(400).json({ error: "That's you." });
    const removed = await removeConnection(req.userId, req.params.id);
    if (!removed) return res.status(404).json({ error: 'You are not connected.' });
    res.json({ ok: true });
  } catch (err) {
    console.error('[users/deleteConnection]', err);
    res.status(500).json({ error: 'Failed to remove the connection.' });
  }
};

export const getMemberActivity = async (req, res) => {
  try {
    const viewerId = req.userId;
    const targetId = req.params.id;

    if (await isBlockedEitherWay(viewerId, targetId)) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    // Mirrors _assertCanRead: member of the Hive, OR follower when the post
    // itself is visibility='public'. A post in a Hive the viewer cannot read
    // never enters the result set — there is no client-side filtering.
    const { rows } = await query(
      `SELECT hp.post_id,
              CASE WHEN hp.hidden_at IS NOT NULL THEN NULL ELSE hp.headline END AS headline,
              hp.hidden_reason AS hidden,
              hp.post_type, hp.created_at, hp.visibility,
              h.hive_id, h.hive_name
         FROM hive_posts hp
         JOIN hives h ON h.hive_id = hp.hive_id
        WHERE hp.author_user_id = $2
          AND h.hive_status <> 'deleted'
          AND (
            EXISTS(SELECT 1 FROM hive_members v
                    WHERE v.hive_id = hp.hive_id AND v.user_id = $1
                      AND v.membership_status = 'active')
            OR (hp.visibility = 'public'
                AND EXISTS(SELECT 1 FROM hive_followers f
                            WHERE f.hive_id = hp.hive_id AND f.user_id = $1))
          )
        ORDER BY hp.created_at DESC
        LIMIT 8`,
      [viewerId, targetId],
    );
    return res.json({ activity: rows });
  } catch (err) {
    console.error('[users/getMemberActivity]', err);
    return res.status(500).json({ error: 'Failed to load member activity.' });
  }
};

export const getSuggestions = async (req, res) => {
  try {
    const userId = req.userId;
    const { rows } = await query(
      `SELECT
         p.user_id, p.full_name, p.location, p.profile_photo_url,
         p.interests, p.connection_purposes,
         uc.total_score
       FROM user_compatibility uc
       JOIN profiles p ON p.user_id = CASE
         WHEN uc.user_a = $1 THEN uc.user_b
         ELSE uc.user_a
       END
       WHERE (uc.user_a = $1 OR uc.user_b = $1)
         AND p.full_name IS NOT NULL
       ORDER BY uc.total_score DESC
       LIMIT 3`,
      [userId],
    );
    return res.json({ suggestions: rows });
  } catch (err) {
    console.error('[users/getSuggestions]', err);
    return res.status(500).json({ error: 'Failed to fetch suggestions.' });
  }
};
