import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { GenderBadge, NotForYouButton } from '../components/GenderPolicyBits.jsx';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { categoryKeyFromParam } from '../lib/findHiveCategory.js';
import Navbar from '../components/Navbar';
import { api } from '../lib/api';
import PlaceInput from '../components/PlaceInput.jsx';
import StarterHiveBadge from '../components/StarterHiveBadge.jsx';
import DistanceSlider, { distanceLabel } from '../components/DistanceSlider.jsx';
import '../styles/hive-discovery.css';
import '../styles/find-your-hive.css';
import { HiveCardCover, HiveCollabPreview } from '../components/hive-card/HiveCardParts.jsx';
import { hiveDirection } from '../lib/designDirection.js';
import socialGroupsPhoto from '../assets/categories/social-groups.jpg';
import professionalPhoto from '../assets/categories/professional.jpg';
import travelBuddiesPhoto from '../assets/categories/travel-buddies.jpg';
import projectCollabPhoto from '../assets/categories/project-collab.jpg';
import eventBuddiesPhoto from '../assets/categories/event-buddies.jpg';
import specializedPhoto from '../assets/categories/specialized.jpg';

function filterParams(filters) {
  const params = new URLSearchParams();
  if (filters.location) params.set('location', filters.location);
  if (filters.metroKey) params.set('metro_key', filters.metroKey);
  for (const key of ['connection', 'groupSize', 'cadence']) if (filters[key].length) params.set(key, filters[key].join(','));
  if (filters.maxDistance !== undefined) params.set('max_distance', filters.maxDistance === null ? 'any' : String(filters.maxDistance));
  return params;
}

// ── Category data ────────────────────────────────────────────────────────────
// icon paths are reused verbatim from the reference mock (discover.html) —
// monoline, stroked in gold, viewBox 0 0 24 24.
const CATEGORIES = [
  {
    key: 'social', photoUrl: socialGroupsPhoto, photoPos: '50% 50%', photoPosWide: '50% 20%', name: 'Social Groups', dbName: 'Social Groups',
    desc: 'Friends, hangouts and expanding your circle',
    icon: (
      <>
        <circle cx="9" cy="8" r="3.2" /><circle cx="16.5" cy="9.5" r="2.4" />
        <path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" />
        <path d="M15 14.2c2.6.2 4.5 2.1 4.5 4.8" />
      </>
    ),
  },
  {
    key: 'professional', photoUrl: professionalPhoto, photoPos: '50% 50%', photoPosWide: '50% 30%', name: 'Professional', dbName: 'Professional Networking',
    desc: 'Network, mentors and career connections',
    icon: (
      <>
        <rect x="3" y="7.5" width="18" height="12" rx="2" />
        <path d="M9 7.5V6a2 2 0 012-2h2a2 2 0 012 2v1.5" />
        <path d="M3 12.5h18" />
      </>
    ),
  },
  {
    key: 'travel', photoUrl: travelBuddiesPhoto, photoPos: '52% 50%', photoPosWide: '50% 30%', name: 'Travel Buddies', dbName: 'Travel Buddies',
    desc: 'Explore cities, trips and local adventures',
    icon: <path d="M3 13.5l18-6-3.5 9-4-2.5-2 4-1.5-5z" />,
  },
  {
    key: 'project', photoUrl: projectCollabPhoto, photoPos: '45% 50%', photoPosWide: '50% 34%', name: 'Project Collab', dbName: 'Project Collaboration',
    desc: 'Build startups, apps and creative work',
    icon: (
      <>
        <path d="M12 3c3.5 2.5 5 6 5 9.5L12 21l-5-8.5C7 9 8.5 5.5 12 3z" />
        <circle cx="12" cy="10.5" r="2" />
      </>
    ),
  },
  {
    key: 'event', photoUrl: eventBuddiesPhoto, photoPos: '50% 50%', photoPosWide: '50% 40%', name: 'Event Buddies', dbName: 'Event Buddies',
    desc: 'Concerts, conferences and campus events',
    icon: (
      <>
        <path d="M3 9.5a2 2 0 002-2h14a2 2 0 002 2v1a2 2 0 000 4v1a2 2 0 00-2 2H5a2 2 0 00-2-2v-1a2 2 0 000-4z" />
        <path d="M12 7.5v9" strokeDasharray="2 2" />
      </>
    ),
  },
  {
    key: 'specialized', photoUrl: specializedPhoto, photoPos: '55% 50%', photoPosWide: '50% 34%', name: 'Specialized', dbName: 'Specialized Groups',
    desc: 'Niche groups for specific purposes',
    icon: <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1.1 5.8L12 16.9 6.7 19.6l1.1-5.8L3.5 9.7l5.9-.8z" />,
  },
];

const CADENCE_LABELS = {
  daily: 'Daily', weekly: 'Weekly', biweekly: 'Biweekly',
  monthly: 'Monthly', flexible: 'Flexible',
};
const SIZE_LABELS = { small: 'Small (3–10)', medium: 'Medium (11–30)', large: 'Large (30+)' };
const CONN_LABELS = { online: 'Online', 'in-person': 'In-person', hybrid: 'Hybrid' };

// ── One hex cell ─────────────────────────────────────────────────────────────
// Rendered as a real <button> — not a div with an onClick — so Tab reaches it
// and Enter/Space activate it for free. No custom key handling needed.
function HexCell({ cat, index, isSelected, onToggle }) {
  return (
    <div className="cellw" style={{ '--i': index }}>
      <div className={`hexpad${isSelected ? ' on' : ''}`}>
        <button
          type="button"
          className={`hexout${isSelected ? ' on' : ''}`}
          onClick={() => onToggle(cat.name)}
          aria-pressed={isSelected}
        >
          <div className="hexin">
            {isSelected && (
              <span className="hex-check" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path d="M6 12.5l4 4L18 8" /></svg>
              </span>
            )}
            {cat.photoUrl && <img className="hex-photo" src={cat.photoUrl} alt="" decoding="async" draggable="false" style={{ objectPosition: cat.photoPos }} />}
            {cat.photoUrl && <div className="hex-scrim" aria-hidden="true" />}
            <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">{cat.icon}</svg>
            <div className="nm">{cat.name}</div>
            <div className="ds">{cat.desc}</div>
            {isSelected && <div className="hex-sel-lb" aria-hidden="true">SELECTED</div>}
          </div>
        </button>
      </div>
    </div>
  );
}

// ── Mobile: stacked hex banners ───────────────────────────────────────────────
// One wide hexagon per row (pointed left/right ends). The wide shape matches
// the landscape photos and leaves room for the description, which the hover-
// only reveal on the honeycomb never shows on touch screens. The <button> is
// unclipped so its focus ring stays visible; only the inner spans are clipped.
function HexBannerList({ selected, onToggle }) {
  return (
    <div className={`fyh-hexlist fyh-mobile-only${selected ? ' has-selection' : ''}`} role="group" aria-label="Categories">
      {CATEGORIES.map((cat, i) => {
        const isSelected = selected === cat.name;
        return (
          <button
            key={cat.key}
            type="button"
            className={`hexbar${isSelected ? ' on' : ''}`}
            style={{ '--i': i }}
            onClick={() => onToggle(cat.name)}
            aria-pressed={isSelected}
          >
            <span className="hexbar-frame">
              <span className="hexbar-in">
                {cat.photoUrl && <img className="hexbar-photo" src={cat.photoUrl} alt="" decoding="async" draggable="false" style={{ objectPosition: cat.photoPosWide || cat.photoPos }} />}
                <span className="hexbar-scrim" aria-hidden="true" />
                <svg className="hexbar-ic" viewBox="0 0 24 24" aria-hidden="true">{cat.icon}</svg>
                <span className="hexbar-text">
                  <span className="hexbar-nm">{cat.name}</span>
                  <span className="hexbar-ds">{cat.desc}</span>
                </span>
                <svg className="hexbar-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Honeycomb({ rows, selected, onToggle, startIndex = 0 }) {
  let i = startIndex;
  return (
    <>
      {rows.map((row, ri) => (
        <div className="crow" key={ri}>
          {row.map(cat => {
            const idx = i++;
            return (
              <HexCell
                key={cat.key}
                cat={cat}
                index={idx}
                isSelected={selected === cat.name}
                onToggle={onToggle}
              />
            );
          })}
        </div>
      ))}
    </>
  );
}

// ── Quick find ───────────────────────────────────────────────────────────────
function QuickFind({ navigate, purposeWhere = 'on the right' }) {
  const [q, setQ]           = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen]     = useState(false);
  const [loading, setLoading] = useState(false);
  const debounceRef = useRef(null);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (q.trim().length < 2) { setResults([]); return; }
    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        const { hives } = await api.get(`/api/hives/quickfind?q=${encodeURIComponent(q.trim())}`);
        setResults(hives);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(debounceRef.current);
  }, [q]);

  useEffect(() => {
    const onClickOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const goTo = (hive) => {
    setOpen(false);
    setQ('');
    navigate(`/hive/${hive.hive_id}`);
  };

  // Enter with nothing highlighted goes to the full results page rather than
  // guessing at the first dropdown row.
  const submitSearch = () => {
    const term = q.trim();
    if (term.length < 2) return;
    setOpen(false);
    navigate(`/search?q=${encodeURIComponent(term)}`);
  };

  return (
    <div className="card">
      <div className="lbl">QUICK FIND</div>
      <div className="qwrap" ref={wrapRef}>
        <div className="qf">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="M16.5 16.5L21 21" /></svg>
          <input
            placeholder="Hive name or TH- code"
            value={q}
            onChange={(e) => { setQ(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => { if (e.key === 'Enter') submitSearch(); }}
            aria-label="Search Hives by name or code"
          />
        </div>
        {open && q.trim().length >= 2 && (
          <div className="drop">
            {loading && <div className="dr-empty">Searching…</div>}
            {!loading && results.length === 0 && <div className="dr-empty">No Hives found.</div>}
            {!loading && results.map(h => (
              <div className="dr" key={h.hive_id} onClick={() => goTo(h)} role="button" tabIndex={0}
                   onKeyDown={(e) => e.key === 'Enter' && goTo(h)}>
                <div className="dhex">
                  {(h.logo_url || h.banner_url) && (
                    <img className="dhex-img" src={h.logo_url || h.banner_url} alt="" />
                  )}
                </div>
                <div>
                  <b>{h.hive_name} <GenderBadge policy={h.gender_policy} /></b>
                  <span>{h.category_name || 'Hive'}{h.location ? ` · ${h.location}` : ''}</span>
                </div>
                <div className="dcode">{h.hive_code}</div>
              </div>
            ))}
            {!loading && results.length > 0 && (
              <button type="button" className="dr-all" onClick={submitSearch}>
                See all results for “{q.trim()}” →
              </button>
            )}
          </div>
        )}
      </div>
      <p className="hint">Go straight to a Hive you already know. To be matched, pick a purpose {purposeWhere}.</p>
    </div>
  );
}

// ── Refine rail ──────────────────────────────────────────────────────────────
function RefineRail({ filters, setFilters, facets }) {
  const toggleMulti = (dim, value) => {
    setFilters(prev => {
      const cur = prev[dim];
      const next = cur.includes(value) ? cur.filter(v => v !== value) : [...cur, value];
      return { ...prev, [dim]: next };
    });
  };

  return (
    <div className="card">
      <div className="lbl">REFINE</div>

      <div className="fg">
        <h4>Location</h4>
        <PlaceInput inputClassName="sel" placeholder="Anywhere" value={filters.location}
          onChange={location => setFilters(prev => ({ ...prev, location, metroKey: null }))}
          onSelect={({ metroKey }) => setFilters(prev => ({ ...prev, metroKey }))} />
        {filters.location && <button type="button" className="fyh-area-clear" onClick={() => setFilters(prev => ({ ...prev, location: '', metroKey: null }))}>Anywhere · Clear location</button>}
      </div>

      <div className={`fg${facets.hasOrigin === false ? ' fg--disabled' : ''}`}>
        <div className="fyh-distance-head">
          <h4>Distance</h4>
          <span className="fyh-distance-value">{distanceLabel(filters.maxDistance ?? null)}</span>
        </div>
        <DistanceSlider
          value={filters.maxDistance ?? null}
          onChange={maxDistance => setFilters(prev => ({ ...prev, maxDistance }))}
          disabled={facets.hasOrigin === false}
        />
        <p className="fyh-distance-help">
          {facets.hasOrigin === false
            ? 'Set your location to filter by distance'
            : `${facets.inPersonInRangeCount ?? 0} in-person Hive${(facets.inPersonInRangeCount ?? 0) === 1 ? '' : 's'} in range · online Hives always shown`}
        </p>
      </div>

      <div className="fg">
        <h4>Connection type</h4>
        {facets.connectionOptions.map(opt => (
          <label key={opt.value} className={`fo${opt.count === 0 ? ' off' : ''}`}>
            <input
              type="checkbox"
              disabled={opt.count === 0}
              checked={filters.connection.includes(opt.value)}
              onChange={() => toggleMulti('connection', opt.value)}
            />
            {CONN_LABELS[opt.value] ?? opt.value}
            <span className="n">{opt.count}</span>
          </label>
        ))}
      </div>

      <div className="fg">
        <h4>Group size</h4>
        {facets.sizeOptions.map(opt => (
          <label key={opt.value} className={`fo${opt.count === 0 ? ' off' : ''}`}>
            <input
              type="checkbox"
              disabled={opt.count === 0}
              checked={filters.groupSize.includes(opt.value)}
              onChange={() => toggleMulti('groupSize', opt.value)}
            />
            {SIZE_LABELS[opt.value] ?? opt.value}
            <span className="n">{opt.count}</span>
          </label>
        ))}
      </div>

      <div className="fg">
        <h4>Availability</h4>
        {facets.cadenceOptions.map(opt => (
          <label key={opt.value} className={`fo${opt.count === 0 ? ' off' : ''}`}>
            <input
              type="checkbox"
              disabled={opt.count === 0}
              checked={filters.cadence.includes(opt.value)}
              onChange={() => toggleMulti('cadence', opt.value)}
            />
            {CADENCE_LABELS[opt.value] ?? opt.value}
            <span className="n">{opt.count}</span>
          </label>
        ))}
        {facets.cadenceOptions.length === 0 && (
          <p className="hint" style={{ marginTop: 4 }}>No cadence data yet.</p>
        )}
      </div>
    </div>
  );
}

// ── Create a Hive card ───────────────────────────────────────────────────────
function CreateHiveCard({ navigate }) {
  return (
    <div className="card mk">
      <h4>Can&apos;t find the right Hive?</h4>
      <p>Create your own and build a community around your purpose.</p>
      <button type="button" className="mkbtn" onClick={() => navigate('/create-hive')}>
        Create a Hive →
      </button>
      <div className="mkart">
        <svg viewBox="0 0 48 48">
          <circle cx="24" cy="14" r="6" /><path d="M13 36c0-6 5-10.5 11-10.5S35 30 35 36" />
          <circle cx="9.5" cy="19" r="4.2" /><path d="M2.5 34c0-4.4 3.2-7.6 7-7.6" />
          <circle cx="38.5" cy="19" r="4.2" /><path d="M45.5 34c0-4.4-3.2-7.6-7-7.6" />
        </svg>
      </div>
    </div>
  );
}

// ── Might suit you ───────────────────────────────────────────────────────────
function SuggestCard({ hive, navigate }) {
  // Design B: same card family as Hive Discovery — cover, editorial name,
  // restrained category label, real metadata, Workbench previews for
  // Project/Professional Hives, one gold action.
  return (
    <div className="hmd-card thc fyh-suggest-card" data-direction={hiveDirection(hive.category_name)}>
      <HiveCardCover hive={hive} score={hive.match_score} />
      <div className="hmd-card-head">
        <div className="hmd-card-title-row">
          <span className="hmd-hive-name">{hive.hive_name}</span>
          {hive.category_name && <span className="hmd-cat-badge">{hive.category_name}</span>}
          <StarterHiveBadge hive={hive} />
          <GenderBadge policy={hive.gender_policy} />
        </div>
      </div>
      {hive.description && <p className="hmd-description">{hive.description}</p>}
      <div className="hmd-stats">
        <span className="hmd-stat">
          {hive.is_seed && Number(hive.member_count) === 0
            ? 'Be one of the first to join'
            : `${hive.member_count} member${hive.member_count === 1 ? '' : 's'}`}
        </span>
        {hive.location_type === 'online' ? (
          <span className="hmd-stat">Online</span>
        ) : hive.location && (
          <span className="hmd-stat">
            {hive.location}{hive.distance_miles != null ? ` · ${hive.distance_miles} mi away` : ''}
          </span>
        )}
      </div>
      {hive.reasons?.[0] && <div className="why">{hive.reasons[0]}</div>}
      <HiveCollabPreview collab={hive.collab} compact />
      {/* Tags only when there are no Workbench previews — a Project Hive's
          skills already say what its tags would, and the card stays light. */}
      {!hive.collab && Array.isArray(hive.tags) && hive.tags.length > 0 && (
        <div className="hmd-tags">
          {hive.tags.slice(0, 3).map((t, i) => <span key={i} className="hmd-tag">{t}</span>)}
        </div>
      )}
      <div className="fyh-suggest-row">
        <button type="button" className="fyh-suggest-view" onClick={() => navigate(`/hive/${hive.hive_id}`)}>
          View
        </button>
      </div>
    </div>
  );
}

function MightSuitYou({ navigate, filters }) {
  const [hives, setHives]     = useState([]);
  const [loading, setLoading] = useState(true);

  const requestRef = useRef(0);
  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    setLoading(true);
    try {
      const { hives: h } = await api.get(`/api/hives/suggestions?${filterParams(filters)}`);
      if (requestId === requestRef.current) setHives(h);
    } catch {
      if (requestId === requestRef.current) setHives([]);
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [filters]);

  useEffect(() => { const timer = setTimeout(load, 200); return () => { clearTimeout(timer); requestRef.current++; }; }, [load]);

  if (!loading && hives.length === 0) return null;

  return (
    <section className="sugg">
      <div className="shead">
        <h2>Might suit <em>you.</em></h2>
        <button type="button" className="reshuffle" onClick={load}>&#8635; Show me others</button>
      </div>
      <p className="sub">Drawn from your profile alone — no category needed.</p>
      <div className="grid3">
        {loading
          ? Array.from({ length: 3 }).map((_, i) => <div key={i} className="hmd-card fyh-suggest-skel" />)
          : hives.map(h => <SuggestCard key={h.hive_id} hive={h} navigate={navigate} />)}
      </div>
    </section>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function FindYourHivePage() {
  // ?cat=<key> preselects a category exactly as tapping it would (the tap
  // handler only sets this state). Unknown values are ignored.
  const [searchParams] = useSearchParams();
  const [selected, setSelected] = useState(() => {
    const key = categoryKeyFromParam(searchParams.get('cat'));
    return key ? (CATEGORIES.find(c => c.key === key)?.name ?? null) : null;
  });
  const [filters, setFilters] = useState({ location: '', metroKey: null, connection: [], groupSize: [], cadence: [], maxDistance: 50 });
  const [facets, setFacets] = useState({ locations: [], connectionOptions: [], sizeOptions: [], cadenceOptions: [] });
  const [refineOpen, setRefineOpen] = useState(false); // mobile accordion
  const navigate = useNavigate();

  // Seed the slider from the user's saved default once — moving it afterwards
  // never writes back to the saved profile value.
  useEffect(() => {
    api.get('/api/users/profile')
      .then(({ profile }) => setFilters(prev => ({ ...prev, maxDistance: profile?.max_distance_miles ?? 50 })))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    const params = filterParams(filters);
    const timer = setTimeout(() => api.get(`/api/hives/filter-facets?${params.toString()}`)
      .then(data => { if (!cancelled) {
        setFacets(data);
      } })
      .catch(() => {}), 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [filters]);

  // Mobile: when the in-flow selection bar is below the screen, a floating
  // copy of its action is shown (see .fyh-dock). position: sticky can't be
  // used here because the global `body { overflow-x: hidden }` makes body the
  // scroll container, which disables sticky for the whole page.
  const selbarRef = useRef(null);
  const [selbarBelow, setSelbarBelow] = useState(false);
  useEffect(() => {
    const el = selbarRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    // Show the dock until the whole bar (including its button) is on screen,
    // and only when the bar is below the viewport, not scrolled past above it.
    const io = new IntersectionObserver(([entry]) => {
      const viewBottom = entry.rootBounds ? entry.rootBounds.bottom : window.innerHeight;
      setSelbarBelow(entry.intersectionRatio < 1 && entry.boundingClientRect.bottom > viewBottom);
    }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const toggleHex = useCallback((name) => {
    setSelected(prev => (prev === name ? null : name));
  }, []);

  const removeTag = () => setSelected(null);

  const CATEGORY_KEY = useMemo(() => Object.fromEntries(CATEGORIES.map(c => [c.name, c.key])), []);

  const findHive = () => {
    if (!selected) return;
    const key = CATEGORY_KEY[selected] ?? selected.toLowerCase().replace(/\s+/g, '-');
    const locationId = `${key === 'specialized' ? 'spec' : key}-location`;
    const cityId = `${key === 'specialized' ? 'spec' : key}-city`;
    navigate('/category-deep-dive', { state: {
      category: key, refineFilters: filters,
      ...(filters.location ? {
        chips: { [locationId]: ["✍️ I'll type it in"] }, textValues: { [cityId]: filters.location },
        metroKeys: { [locationId]: filters.metroKey }, placeLabels: { [locationId]: filters.location },
      } : {}),
    } });
  };

  const desktopRows = [CATEGORIES.slice(0, 3), CATEGORIES.slice(3, 6)];

  return (
    <div className="fyh-root">
      <Navbar />
      <div className="shell">

        {/* ── Mobile-only quick find (full width, ahead of everything) ── */}
        <div className="fyh-mobile-only fyh-quickfind-wrap">
          <QuickFind navigate={navigate} purposeWhere="below" />
        </div>

        <aside className="side">
          <div className="fyh-desktop-only">
            <QuickFind navigate={navigate} />
          </div>

          {/* Refine — plain card on desktop, collapsed accordion on mobile */}
          <div className="fyh-desktop-only">
            <RefineRail filters={filters} setFilters={setFilters} facets={facets} />
          </div>
          <div className="fyh-mobile-only fyh-accordion">
            <button type="button" className="fyh-accordion-head" onClick={() => setRefineOpen(v => !v)}
                    aria-expanded={refineOpen}>
              Refine <span>{refineOpen ? '−' : '+'}</span>
            </button>
            {refineOpen && <RefineRail filters={filters} setFilters={setFilters} facets={facets} />}
          </div>

          <div className="fyh-create-wrap">
            <CreateHiveCard navigate={navigate} />
          </div>
        </aside>

        <main className="main">
          <div className="fyh-title-block">
            <div className="eyebrow">DISCOVER</div>
            <h1>Choose your <em>purpose.</em></h1>
            <p className="lede">
              Pick a category and we&apos;ll match you to groups built around your goals, interests and availability.
            </p>
          </div>

          <div className={`comb fyh-desktop-only${selected ? ' has-selection' : ''}`}>
            <Honeycomb rows={desktopRows} selected={selected} onToggle={toggleHex} />
          </div>
          <HexBannerList selected={selected} onToggle={toggleHex} />

          <div className={`selbar${selected ? ' has-selection' : ''}`} ref={selbarRef}>
            <div>
              <div className="lb">YOUR SELECTED CATEGORY</div>
              {!selected
                ? <span className="fyh-sel-none">No category selected — tap a hexagon above</span>
                : <span className="chip">{selected}<button className="fyh-sel-x" onClick={removeTag} aria-label="Clear selection">×</button></span>}
            </div>
            <button type="button" className="go" disabled={!selected} onClick={findHive}>
              FIND MY HIVE →
            </button>
          </div>
          {selected && selbarBelow && (
            <div className="fyh-dock" role="region" aria-label="Selected category">
              <span className="fyh-dock-sel"><span className="lb">SELECTED</span>{selected}</span>
              <button type="button" className="go" onClick={findHive} aria-label={`Find my Hive for ${selected}`}>FIND MY HIVE →</button>
            </div>
          )}

          <MightSuitYou navigate={navigate} filters={filters} />

          <div className="fyh-page-footer">
            Already know what you want?{' '}
            <button className="fyh-footer-link" onClick={() => navigate('/hive-discovery')}>
              Browse all Hives directly →
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
