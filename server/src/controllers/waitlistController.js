import { query } from '../db/index.js';
import { getWaitlistView, getYoureInView, CATEGORY_KEYS, MEET_PREFS, US_STATES } from '../lib/siteWaitlist.js';

export async function getMyWaitlist(req, res) {
  try {
    const view = await getWaitlistView(req.userId);
    if (!view) return res.status(404).json({ error: 'Not on the waitlist.' });

    const { rows: [profile] } = await query('SELECT full_name FROM profiles WHERE user_id = $1', [req.userId]);
    view.answers.fullName = profile?.full_name ?? null;

    res.json(view);
  } catch (err) {
    console.error('[waitlist/getMyWaitlist]', err);
    res.status(500).json({ error: 'Failed to load your waitlist status.' });
  }
}

export async function updateAnswers(req, res) {
  try {
    const { fullName, wants, city, meetPref, showOnLeaderboard } = req.body ?? {};

    const trimmedName = typeof fullName === 'string' ? fullName.trim() : '';
    if (!trimmedName || trimmedName.length > 80) {
      return res.status(400).json({ error: 'Your name is required (up to 80 characters).' });
    }
    if (wants !== undefined) {
      if (!Array.isArray(wants) || wants.some(w => !CATEGORY_KEYS.includes(w))) {
        return res.status(400).json({ error: 'Invalid group type selected.' });
      }
    }
    if (city !== undefined && city !== null && (typeof city !== 'string' || city.length > 120)) {
      return res.status(400).json({ error: 'City must be 120 characters or fewer.' });
    }
    if (meetPref !== undefined && meetPref !== null && !MEET_PREFS.includes(meetPref)) {
      return res.status(400).json({ error: 'Invalid meeting preference.' });
    }

    const { rows } = await query('SELECT 1 FROM site_waitlist WHERE user_id = $1', [req.userId]);
    if (!rows.length) return res.status(404).json({ error: 'Not on the waitlist.' });

    await query(
      `INSERT INTO profiles (user_id, full_name) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET full_name = $2, updated_at = NOW()`,
      [req.userId, trimmedName],
    );

    // Once a real location has been confirmed (PUT /location), the city
    // field here becomes read-only in the client — never overwritten by this
    // route, which would otherwise silently clobber place_label's own city.
    await query(
      `UPDATE site_waitlist SET
         wants = COALESCE($2::jsonb, wants),
         city = CASE WHEN location_set_at IS NULL THEN COALESCE($3, city) ELSE city END,
         meet_pref = COALESCE($4, meet_pref),
         updated_at = NOW()
       WHERE user_id = $1`,
      [req.userId, wants !== undefined ? JSON.stringify(wants) : null, city ?? null, meetPref ?? null],
    );

    // referral_codes, not site_waitlist — it's the source of truth now
    // (Prompt 90). The site_waitlist column is still filled by createEntry
    // for the old /join codes, but nothing reads it anymore, so this stops
    // writing it too.
    if (typeof showOnLeaderboard === 'boolean') {
      await query(`UPDATE referral_codes SET show_on_leaderboard = $2 WHERE user_id = $1`, [req.userId, showOnLeaderboard]);
    }

    res.json({ saved: true });
  } catch (err) {
    console.error('[waitlist/updateAnswers]', err);
    res.status(500).json({ error: 'Failed to save your answers.' });
  }
}

// Prompt 95 — the required-city step. fullName is saved the same way
// PUT /answers saves it; metroKey/stateCode/outsideUs/placeLabel replace
// whatever location data existed before (a "My city isn't listed" retry, or
// changing a backfilled prefill, both fully replace — never merge).
export async function putLocation(req, res) {
  try {
    const { fullName, metroKey, placeLabel, stateCode, outsideUs } = req.body ?? {};

    const trimmedName = typeof fullName === 'string' ? fullName.trim() : '';
    if (!trimmedName || trimmedName.length > 80) {
      return res.status(400).json({ error: 'Your name is required (up to 80 characters).' });
    }
    const trimmedLabel = typeof placeLabel === 'string' ? placeLabel.trim() : '';
    if (!trimmedLabel || trimmedLabel.length > 120) {
      return res.status(400).json({ error: 'Your city is required (up to 120 characters).' });
    }

    let resolvedMetroKey = null, resolvedStateCode = null, resolvedOutsideUs = false;
    if (metroKey != null) {
      if (outsideUs === true || (stateCode != null && stateCode !== '')) {
        return res.status(400).json({ error: 'Choose a suggestion from the list, or use "My city isn\'t listed" — not both.' });
      }
      const { rows: [metro] } = await query('SELECT metro_key, state_codes FROM metros WHERE metro_key = $1', [metroKey]);
      if (!metro) return res.status(400).json({ error: 'Unrecognized area. Pick a suggestion from the list.' });
      resolvedMetroKey = metro.metro_key;
      resolvedStateCode = metro.state_codes?.[0] ?? null;
    } else if (outsideUs === true) {
      if (stateCode != null && stateCode !== '') return res.status(400).json({ error: 'Choose a state, or Outside the US — not both.' });
      resolvedOutsideUs = true;
    } else {
      if (typeof stateCode !== 'string' || !US_STATES.includes(stateCode.toUpperCase())) {
        return res.status(400).json({ error: 'Pick your state, or choose Outside the US.' });
      }
      resolvedStateCode = stateCode.toUpperCase();
    }

    const { rows } = await query('SELECT 1 FROM site_waitlist WHERE user_id = $1', [req.userId]);
    if (!rows.length) return res.status(404).json({ error: 'Not on the waitlist.' });

    await query(
      `INSERT INTO profiles (user_id, full_name) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET full_name = $2, updated_at = NOW()`,
      [req.userId, trimmedName],
    );

    await query(
      `UPDATE site_waitlist SET
         metro_key = $2, state_code = $3, outside_us = $4, place_label = $5,
         city = $5, location_set_at = NOW(), updated_at = NOW()
       WHERE user_id = $1`,
      [req.userId, resolvedMetroKey, resolvedStateCode, resolvedOutsideUs, trimmedLabel],
    );

    const view = await getWaitlistView(req.userId);
    view.answers.fullName = trimmedName;
    res.json(view);
  } catch (err) {
    console.error('[waitlist/putLocation]', err);
    res.status(500).json({ error: 'Failed to save your location.' });
  }
}

export async function getYoureIn(req, res) {
  try {
    const view = await getYoureInView(req.userId);
    if (!view) return res.status(404).json({ error: 'Not let in yet.' });
    res.json(view);
  } catch (err) {
    console.error('[waitlist/getYoureIn]', err);
    res.status(500).json({ error: 'Failed to load this page.' });
  }
}

export async function markYoureInSeen(req, res) {
  try {
    await query(
      `UPDATE site_waitlist SET youre_in_seen_at = NOW() WHERE user_id = $1 AND youre_in_seen_at IS NULL`,
      [req.userId],
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('[waitlist/markYoureInSeen]', err);
    res.status(500).json({ error: 'Failed to update.' });
  }
}
