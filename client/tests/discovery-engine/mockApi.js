// Discovery Engine browser harness: every /api/* request is answered here,
// inside the browser, so these tests never start the backend and never touch
// any database (dev or production). Any other off-origin request is aborted.

export const USER = {
  userId: 'u-test', memberId: 'TH-0001', email: 'qa@example.test', fullName: 'Quinn Tester',
  emailVerified: true, accessStatus: 'active', youreInPending: false, isSiteAdmin: false,
  profilePhotoUrl: null,
};

export function hive(id, name, category, score, extra = {}) {
  return {
    hive_id: id, hive_name: name, category_name: category, description: `${name} meets regularly.`,
    tags: ['Coffee', 'Hikes'], member_count: 6, max_members: 12, location: 'Los Angeles',
    location_type: 'in-person', distance_miles: 3, match_score: score, purpose_score: score,
    people_score: 70, member_matches: [], reasons: ['Strong interest overlap with this Hive'],
    viewer_fits: true, gender_policy: 'open', is_following: false, request_pending: false, ...extra,
  };
}

export const RESULTS = {
  hives: [
    hive('h1', 'Silver Lake Supper Club', 'Social Groups', 86),
    hive('h2', 'Eastside Sunday Hikers', 'Social Groups', 74),
    hive('h3', 'Echo Park Game Night', 'Social Groups', 63),
  ],
  waitingCount: 4, needsProfile: false,
  area: { metro_key: 'los-angeles', name: 'Los Angeles' }, isLaunchArea: true, needsArea: false, limitedByDistance: false,
};

export const EMPTY = {
  hives: [], waitingCount: 3, needsProfile: false,
  area: { metro_key: 'los-angeles', name: 'Los Angeles' }, isLaunchArea: true, needsArea: false, limitedByDistance: false,
};

// One Deep Dive hand-off per category, shaped exactly like
// CategoryDeepDivePage's handleNext() `sentAnswers`.
export const SEARCHES = {
  social: { category: 'social', chips: { 'social-location': ['📍 Use my current location'], types: ['🍽️ Dining & food runs', '🎮 Game nights', '🏞️ Outdoor activities'] }, cards: { 'social-age': ['25–32'] }, textValues: {}, metroKeys: { 'social-location': 'los-angeles' }, placeLabels: { 'social-location': 'Los Angeles' }, refineFilters: { maxDistance: 25, connection: ['in-person', 'hybrid'] }, genderPref: 'none' },
  professional: { category: 'professional', chips: { 'professional-location': ['📍 Use my current location'], 'prof-skills': ['🐍 Python', 'Product strategy'] }, cards: { 'prof-primary-goal': 'Grow my network' }, textValues: {}, metroKeys: { 'professional-location': 'los-angeles' }, placeLabels: { 'professional-location': 'Los Angeles' }, refineFilters: { maxDistance: 25 }, genderPref: 'none' },
  travel: { category: 'travel', chips: { 'travel-location': ['💻 Online community only'], 'travel-types': ['🚗 Road trips', '🏕️ Camping & nature'] }, cards: {}, textValues: {}, metroKeys: {}, placeLabels: {}, refineFilters: {}, genderPref: 'none' },
  project: { category: 'project', chips: { 'project-location': ['📍 Use my current location'], 'proj-types': ['📱 Mobile app'], 'proj-skills': ['React'] }, cards: {}, textValues: {}, metroKeys: { 'project-location': 'los-angeles' }, placeLabels: { 'project-location': 'Los Angeles' }, refineFilters: { maxDistance: 50 }, genderPref: 'none' },
  event: { category: 'event', chips: { 'event-location': ['📍 Use my current location'], 'event-types': ['🎵 Concerts', '🎭 Theater'] }, cards: { 'event-age': ['21–26', '25–32'] }, textValues: {}, metroKeys: { 'event-location': 'los-angeles' }, placeLabels: { 'event-location': 'Long Beach' }, refineFilters: { maxDistance: 10 }, genderPref: 'none' },
  specialized: { category: 'specialized', chips: { 'spec-location': ['📍 Use my current location'] }, cards: {}, textValues: {}, metroKeys: { 'spec-location': 'los-angeles' }, placeLabels: { 'spec-location': 'Pasadena' }, refineFilters: {}, genderPref: 'none' },
};

/**
 * Installs the mock. `match` is an async (body, callIndex) => ({ status, json, delayMs }).
 * Returns { matchCalls } — the request bodies /api/hives/match received.
 */
export async function installMocks(page, { match, theme = 'light', searchState, seenBefore = false } = {}) {
  const matchCalls = [];
  const unhandled = new Set();
  await page.addInitScript(([t, s, seen]) => {
    try {
      // Reset pacing memory once per test (not on every reload).
      if (!sessionStorage.getItem('de-test-init')) {
        sessionStorage.setItem('de-test-init', '1');
        localStorage.setItem('truehive-theme', t);
        if (seen) localStorage.setItem('th-discovery-seen', '1');
        else localStorage.removeItem('th-discovery-seen');
        sessionStorage.removeItem('th-discovery-last');
      }
    } catch { /* ignore */ }
    if (s && location.pathname === '/hive-discovery' && !history.state?.usr) {
      history.replaceState({ usr: s, key: 'de-test', idx: 0 }, '', location.href);
    }
  }, [theme, searchState ?? null, seenBefore]);

  await page.route(url => !url.href.startsWith('http://localhost:5173'), route => route.abort());
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/hives/match' && req.method() === 'POST') {
      const body = req.postDataJSON();
      const idx = matchCalls.length;
      matchCalls.push(body);
      const r = await match(body, idx);
      if (r.delayMs) await new Promise(res => setTimeout(res, r.delayMs));
      if (r.abort) return route.abort('internetdisconnected').catch(() => {});
      return route.fulfill({ status: r.status ?? 200, contentType: 'application/json', body: JSON.stringify(r.json ?? {}) }).catch(() => {});
    }
    if (path === '/api/auth/me') return route.fulfill({ json: { user: USER } });
    if (path === '/api/hives/waitlist') return route.fulfill({ json: { waitingCount: 5 } });
    if (path.endsWith('/ai-match')) return route.fulfill({ json: { source: 'rules', match: null } });
    unhandled.add(path);
    return route.fulfill({ json: {} });
  });
  return { matchCalls, unhandled };
}
