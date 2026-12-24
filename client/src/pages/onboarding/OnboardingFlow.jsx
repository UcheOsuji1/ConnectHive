import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useTheme } from '../../context/ThemeContext.jsx';
import { trackOnboarding } from '../../lib/onboardingEvents.js';
import { PURPOSES, LIFE_CHAPTER_OPTIONS } from './onboardingData.js';
import { buildRoute } from './route.js';
import { selectStory, storyById } from './stories.js';
import Universe from '../../components/onboarding/Universe.jsx';
import { useScreenReady, ScreenReadyContext } from './screenReady.js';
import TrueHiveMark from '../../components/TrueHiveMark.jsx';
import TrueHiveWordmark from '../../components/TrueHiveWordmark.jsx';
import { BackIcon } from '../../components/onboarding/icons.jsx';
import QuestionScreen from './screens/QuestionScreen.jsx';
import StoryScreen from './screens/StoryScreen.jsx';
import BlockerScreen from './screens/BlockerScreen.jsx';
import FixScreen from './screens/FixScreen.jsx';
import DemoScreen from './screens/DemoScreen.jsx';
import EssentialsScreen from './screens/EssentialsScreen.jsx';
import UniverseScreen from './screens/UniverseScreen.jsx';
import DiscoverScreen from './screens/DiscoverScreen.jsx';
import MembershipScreen from './screens/MembershipScreen.jsx';
import ShareScreen from './screens/ShareScreen.jsx';
import FinalWelcomeScreen from './screens/FinalWelcomeScreen.jsx';
import '../../styles/app-onboarding.css';

// Prompt 116: how long a freshly entered screen ignores its primary/Skip buttons.
const CLICK_THROUGH_GUARD_MS = 400;

// Fixed prefix every route starts with: welcome(0), purpose(1), life_chapter(2).
// Everything from index 3 on is adaptive (buildRoute's "middle"), so the
// progress bar below always divides by the *real* route length once one has
// been computed — never a guess.
const FIXED_PREFIX_LEN = 3;

function ArrowRightIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function CheckIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2 6l3 3 5-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function LockIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
      <rect x="2.5" y="5.5" width="8" height="6" rx="1.3" stroke="currentColor" strokeWidth="1.3" />
      <path d="M4.3 5.5V4a2.2 2.2 0 1 1 4.4 0v1.5" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}
function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="5.2" stroke="currentColor" strokeWidth="1.7" />
      <path d="M15 15l-3-3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function progressLabel(stepIndex, route) {
  const total = Math.max(route.length, FIXED_PREFIX_LEN + 1);
  const fraction = Math.min((stepIndex + 1) / total, 1);
  const discoverIdx = route.findIndex(s => s.screen === 'discover');
  if (discoverIdx >= 0 && stepIndex >= discoverIdx) return { fraction, label: 'Almost done' };
  return { fraction, label: fraction < 2 / 3 ? 'About 2 min left' : 'About 1 min left' };
}

export default function OnboardingFlow() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, refreshUser } = useAuth();
  const { theme } = useTheme();
  const resolvedDark = theme === 'dark' ||
    (theme === 'system' && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches);

  const [loading, setLoading] = useState(true);
  const [screen, setScreen] = useState('welcome');
  const [purposes, setPurposes] = useState([]);
  const [chapters, setChapters] = useState([]);
  const [route, setRoute] = useState([]);
  const [stepIndex, setStepIndex] = useState(0);
  const [primaryPurpose, setPrimaryPurpose] = useState(null);
  const [isPreview, setIsPreview] = useState(false);
  const [responses, setResponses] = useState({});
  const [storiesShown, setStoriesShown] = useState([]);
  // Prompt 116: { [stepIndex]: storyId }, chosen once when a story step is
  // first reached and then shown on every visit to that step.
  const [storyByStep, setStoryByStep] = useState({});
  const [resumed, setResumed] = useState(false);
  const [resumeDismissed, setResumeDismissed] = useState(false);
  const [youreInView, setYoureInView] = useState(null);
  const [saving, setSaving] = useState(false);

  const purposesAtScreenEntry = useRef([]);
  const screenRenderedAt = useRef(Date.now());
  const headingRef = useRef(null);
  const pauseTimerRef = useRef(null);
  const journeyIdRef = useRef(null);

  // Every flow event carries the journey id (Prompt 111 §10.1).
  function track(event, props) {
    trackOnboarding(event, { journey_id: journeyIdRef.current, ...props });
  }

  function elapsed() { return Date.now() - screenRenderedAt.current; }
  function fire(event, props = {}) {
    track(event, {
      screen_id: screen, elapsed_ms: elapsed(), step_index: stepIndex,
      ...(isPreview ? { is_preview: true } : {}), ...props,
    });
  }

  useEffect(() => {
    let cancelled = false;
    const preview = searchParams.get('preview') === '1' ? '?preview=1' : '';
    api.get(`/api/app-onboarding${preview}`).then(data => {
      if (cancelled) return;
      journeyIdRef.current = data.journeyId ?? null;
      setScreen(data.currentScreen);
      setPurposes(data.purposes ?? []);
      purposesAtScreenEntry.current = data.purposes ?? [];
      setChapters(Array.isArray(data.responses?.L1?.answer) ? data.responses.L1.answer : []);
      setRoute(Array.isArray(data.route) ? data.route : []);
      setStepIndex(data.stepIndex ?? 0);
      setPrimaryPurpose(data.primaryPurpose ?? null);
      setIsPreview(Boolean(data.isPreview));
      setResponses(data.responses ?? {});
      setStoriesShown(Array.isArray(data.storiesShown) ? data.storiesShown : []);
      setStoryByStep(data.storyByStep && typeof data.storyByStep === 'object' ? data.storyByStep : {});
      setResumed(data.resumed);
      screenRenderedAt.current = Date.now();
      const base = { screen_id: data.currentScreen, elapsed_ms: 0, step_index: data.stepIndex ?? 0, ...(data.isPreview ? { is_preview: true } : {}) };
      if (data.resumed) track('onboarding_resumed', base);
      else track('onboarding_started', base);
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (user?.youreInPending) {
      api.get('/api/waitlist/youre-in').then(v => { if (!loading) setYoureInView(v); }).catch(() => {});
    }
  }, [user?.youreInPending, loading]);

  // Screen-change bookkeeping: reset the per-screen clock, announce the new
  // heading to screen readers, fire screen_viewed once the screen actually
  // rendered.
  useEffect(() => {
    if (loading) return;
    screenRenderedAt.current = Date.now();
    purposesAtScreenEntry.current = purposes;
    headingRef.current?.focus();
    track('screen_viewed', { screen_id: screen, elapsed_ms: 0, step_index: stepIndex, ...(isPreview ? { is_preview: true } : {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, stepIndex, loading]);

  // onboarding_paused (Prompt 112 §5) — fires once the tab has stayed hidden
  // for 30s mid-journey, cleared if they come back sooner. Once per journey:
  // the flag lives in localStorage under the journey id, so a reload or a new
  // screen can't fire it again. Never on screen 12 or in a completed journey.
  useEffect(() => {
    const PAUSE_MS = 30_000;
    const key = () => `th_onb_paused:${journeyIdRef.current ?? ''}`;
    function alreadyFired() { try { return localStorage.getItem(key()) === '1'; } catch { return false; } }
    function clear() { if (pauseTimerRef.current) { clearTimeout(pauseTimerRef.current); pauseTimerRef.current = null; } }
    function onVisibility() {
      if (document.visibilityState === 'hidden') {
        if (loading || !journeyIdRef.current || screen === 'welcome_final' || alreadyFired()) return;
        clear();
        pauseTimerRef.current = setTimeout(() => {
          pauseTimerRef.current = null;
          if (document.visibilityState !== 'hidden' || alreadyFired()) return;
          try { localStorage.setItem(key(), '1'); } catch { /* still fire once for this page */ }
          fire('onboarding_paused');
        }, PAUSE_MS);
      } else {
        clear();
      }
    }
    document.addEventListener('visibilitychange', onVisibility);
    return () => { document.removeEventListener('visibilitychange', onVisibility); clear(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, stepIndex, loading]);

  const persistState = useCallback(async (patch) => {
    setSaving(true);
    try { return await api.put('/api/app-onboarding/state', patch); }
    finally { setSaving(false); }
  }, []);

  // Generic "move to a specific step" used by every screen from 04 on.
  // Always sends stepIndex so the server can reject one outside its own
  // authoritative route; always trusts the *response's* route/stepIndex
  // back, never the locally-guessed one, since the server is what actually
  // decided it (e.g. after a U2 answer changes the primary purpose).
  const goToStep = useCallback(async (nextIndex) => {
    const nextStep = route[nextIndex];
    if (!nextStep) return;
    const result = await persistState({ currentScreen: nextStep.screen, stepIndex: nextIndex });
    setRoute(result.route ?? route);
    setStepIndex(result.stepIndex ?? nextIndex);
    setPrimaryPurpose(result.primaryPurpose ?? primaryPurpose);
    setScreen(result.currentScreen ?? nextStep.screen);
  }, [route, persistState, primaryPurpose]);

  // Prompt 116: one advance per step. A double click, a click plus Enter, or
  // Continue racing Skip all land here; only the first moves on. Cleared
  // when the step changes (so Back then Continue still works) and when the
  // save fails (so the member can try again).
  const advancedFromRef = useRef(null);
  useEffect(() => { advancedFromRef.current = null; }, [stepIndex, screen]);
  const advance = useCallback(async () => {
    if (advancedFromRef.current === stepIndex) return undefined;
    advancedFromRef.current = stepIndex;
    try {
      return await goToStep(stepIndex + 1);
    } catch (err) {
      advancedFromRef.current = null;
      throw err;
    }
  }, [goToStep, stepIndex]);
  const goBack = useCallback(() => goToStep(Math.max(stepIndex - 1, FIXED_PREFIX_LEN)), [goToStep, stepIndex]);

  const indexOfScreen = useCallback(id => route.findIndex(s => s.screen === id), [route]);
  const goToScreen = useCallback(id => {
    const i = indexOfScreen(id);
    return i >= 0 ? goToStep(i) : undefined;
  }, [indexOfScreen, goToStep]);

  // Screen 08's "Share my card" detours to 11; Back and Continue there then
  // return to 09 instead of moving on to 12.
  const [shareReturnIdx, setShareReturnIdx] = useState(null);
  const openShareFromUniverse = useCallback(() => {
    const shareIdx = indexOfScreen('share');
    if (shareIdx < 0) return undefined;
    setShareReturnIdx(indexOfScreen('discover'));
    return goToStep(shareIdx);
  }, [indexOfScreen, goToStep]);
  const leaveShare = useCallback((toFinal = false) => {
    if (shareReturnIdx != null && shareReturnIdx >= 0) {
      const target = shareReturnIdx;
      setShareReturnIdx(null);
      return goToStep(target);
    }
    return toFinal ? goToScreen('welcome_final') : advance();
  }, [shareReturnIdx, goToStep, goToScreen, advance]);

  // Records that a story was seen (analytics and older journeys). It no
  // longer feeds selection: which story a step shows comes from
  // storyByStep (Prompt 116), so marking one shown can't swap the story
  // that's still on screen.
  const markStoryShown = useCallback(async (storyId) => {
    if (storiesShown.includes(storyId)) return;
    const next = [...storiesShown, storyId];
    setStoriesShown(next);
    await persistState({ storiesShown: next });
  }, [storiesShown, persistState]);

  // Prompt 116: forget the frozen story of every step this answer decides,
  // so a changed answer re-picks. U2 can change the primary purpose (and
  // with it the route), so it clears them all. Unchanged answers keep it.
  const clearStoriesForAnswer = useCallback((questionId, nextResponse) => {
    const prev = responses[questionId];
    const same = prev && JSON.stringify({ a: prev.answer ?? null, s: Boolean(prev.skipped) }) ===
      JSON.stringify({ a: nextResponse.answer ?? null, s: Boolean(nextResponse.skipped) });
    if (same) return;
    const drop = Object.keys(storyByStep).filter(k => {
      if (questionId === 'U2') return true;
      const before = route[Number(k) - 1];
      const decidingQuestion = before?.questionId ?? (before?.screen === 'life_chapter' ? 'L1' : null);
      return decidingQuestion === questionId;
    });
    if (!drop.length) return;
    const next = { ...storyByStep };
    drop.forEach(k => { delete next[k]; });
    setStoryByStep(next);
    persistState({ storyByStep: next }).catch(() => {});
  }, [responses, storyByStep, route, persistState]);

  const saveAnswer = useCallback(async (questionId, answerOrSkip) => {
    if (answerOrSkip && answerOrSkip.skipped) {
      await api.put(`/api/app-onboarding/answers/${questionId}`, { skipped: true });
      clearStoriesForAnswer(questionId, { answer: null, skipped: true });
      setResponses(r => ({ ...r, [questionId]: { answer: null, skipped: true } }));
    } else {
      await api.put(`/api/app-onboarding/answers/${questionId}`, { answer: answerOrSkip });
      clearStoriesForAnswer(questionId, { answer: answerOrSkip, skipped: false });
      setResponses(r => ({ ...r, [questionId]: { answer: answerOrSkip, skipped: false } }));
    }
  }, [clearStoriesForAnswer]);

  async function goTo(nextScreen) {
    await persistState({ currentScreen: nextScreen });
    setScreen(nextScreen);
  }

  async function handleBegin() {
    try {
      if (user?.youreInPending) await api.post('/api/waitlist/youre-in/seen');
    } catch { /* non-blocking */ }
    await refreshUser();
    fire('screen_completed');
    await goTo('purpose');
  }

  function handleBackFromPurpose() {
    fire('back_navigation_used');
    setScreen('welcome');
  }
  function handleBackFromLifeChapter() {
    fire('back_navigation_used');
    setScreen('purpose');
  }

  async function handlePurposeContinue() {
    const changed = JSON.stringify([...purposesAtScreenEntry.current].sort()) !== JSON.stringify([...purposes].sort());
    fire('purpose_selected', { purposes, count: purposes.length });
    if (changed) fire('purpose_changed', { purposes, count: purposes.length });
    fire('screen_completed');
    // The server drops every frozen story when the purposes change (the
    // route, and so every step index, is rebuilt); mirror that here.
    if (changed) setStoryByStep({});
    const result = await persistState({ currentScreen: 'life_chapter', purposes, stepIndex: 2 });
    setRoute(result.route ?? buildRoute({ purposes }));
    setStepIndex(2);
    setPrimaryPurpose(result.primaryPurpose ?? null);
    setScreen('life_chapter');
  }

  function toggleExplore() {
    setPurposes(p => (p.includes('explore') ? [] : ['explore']));
  }
  function togglePurpose(id) {
    setPurposes(p => {
      const withoutExplore = p.filter(x => x !== 'explore');
      if (withoutExplore.includes(id)) return withoutExplore.filter(x => x !== id);
      if (withoutExplore.length >= 6) return withoutExplore;
      return [...withoutExplore, id];
    });
  }

  function toggleChapter(id) {
    setChapters(c => (c.includes(id) ? c.filter(x => x !== id) : [...c, id]));
  }

  async function finishLifeChapter(skipped) {
    fire(skipped ? 'question_skipped' : 'question_answered', { question_id: 'L1', option_count: chapters.length });
    fire('screen_completed');
    try {
      if (skipped) await saveAnswer('L1', { skipped: true });
      else await saveAnswer('L1', chapters);
    } catch (err) {
      fire('onboarding_error', { code: 'answer_save_failed' });
      console.error('[onboarding] failed to save life-chapter answer', err);
    }
    await goToStep(FIXED_PREFIX_LEN);
  }
  function handleSkipLifeChapter() {
    fire('screen_skipped');
    finishLifeChapter(true);
  }

  async function handleSkipQuestion() {
    const step = route[stepIndex];
    if (step?.questionId) {
      fire('question_skipped', { question_id: step.questionId });
      try { await saveAnswer(step.questionId, { skipped: true }); }
      catch { fire('onboarding_error', { code: 'answer_save_failed' }); }
    }
    fire('screen_skipped');
    advance();
  }
  function handleSkipDemo() {
    fire('screen_skipped');
    advance();
  }
  async function handleSkipForward() {
    if (screen === 'story' && currentStory) {
      fire('story_skipped', { story_id: currentStory.id, format: currentStory.format });
      await markStoryShown(currentStory.id);
    }
    fire('screen_skipped');
    await advance();
  }

  const currentStep = route[stepIndex] ?? { screen };

  // Prompt 116: a story step shows the story frozen for it in storyByStep.
  // Only the first visit picks one, and that pick excludes only the stories
  // frozen for the journey's *other* story steps, never `storiesShown`, so
  // marking a story shown (Continue/Skip) can't swap what's on screen and a
  // second pass shows the same story the answer picked the first time.
  // Must stay above the loading return: a hook after an early return
  // changes the hook count between renders, which React rejects.
  const frozenStoryId = currentStep.screen === 'story' ? storyByStep[stepIndex] ?? null : null;
  const currentStory = useMemo(() => {
    if (currentStep.screen !== 'story') return null;
    const ctxForStory = { purposes, responses, lifeChapter: chapters };
    const frozen = frozenStoryId ? storyById(frozenStoryId, ctxForStory) : null;
    if (frozen) return frozen;
    const otherSteps = Object.entries(storyByStep).filter(([k]) => Number(k) !== stepIndex).map(([, id]) => id);
    return selectStory({
      slot: currentStep.slot, purposes, primaryPurpose, responses,
      lifeChapter: chapters, shown: otherSteps, preview: isPreview,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStep.screen, currentStep.slot, stepIndex, frozenStoryId, purposes, primaryPurpose, responses, chapters, isPreview]);

  // Freeze the pick the first time the step is reached.
  useEffect(() => {
    if (loading || !currentStory || frozenStoryId) return;
    const next = { ...storyByStep, [stepIndex]: currentStory.id };
    setStoryByStep(next);
    persistState({ storyByStep: next }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, currentStory?.id, frozenStoryId, stepIndex]);

  // Prompt 116: click-through guard. For 400ms after a screen enters, a
  // click (including the one Enter/Space dispatches) on its primary or Skip
  // button is swallowed, so a double click or a held key on the previous
  // screen can't land on this one's button. Nothing visual or announced
  // changes: the buttons aren't disabled, and screen readers aren't told.
  const screenEnteredAtRef = useRef(0);
  useLayoutEffect(() => { screenEnteredAtRef.current = performance.now(); }, [screen, stepIndex, loading]);
  const guardClickThrough = useCallback((e) => {
    if (performance.now() - screenEnteredAtRef.current >= CLICK_THROUGH_GUARD_MS) return;
    if (!e.target.closest?.('.onb-primary-btn, .onb-skip-link')) return;
    e.preventDefault();
    e.stopPropagation();
  }, []);

  // Prompt 114: animations start 0.3s after the screen has finished entering.
  const screenReady = useScreenReady(`${screen}:${stepIndex}`, loading);

  if (loading) {
    return (
      <div className="onb-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <svg width="40" height="40" viewBox="0 0 40 40" style={{ animation: 'spin 0.8s linear infinite' }} aria-label="Loading">
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
          <circle cx="20" cy="20" r="16" fill="none" stroke="var(--th-border)" strokeWidth="3" />
          <path d="M20 4 a16 16 0 0 1 16 16" fill="none" stroke="var(--th-gold-fill)" strokeWidth="3" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  const progress = progressLabel(stepIndex, route);
  const backHandler = screen === 'purpose' ? handleBackFromPurpose
    : screen === 'life_chapter' ? handleBackFromLifeChapter
    : screen === 'share' && shareReturnIdx != null ? () => leaveShare()
    : screen === 'membership' ? () => { fire('paywall_dismissed'); goBack(); }
    : goBack;
  const wordmarkVariant = resolvedDark ? 'dark' : 'light';

  const sharedCtx = {
    progress, wordmarkVariant,
    purposes, chapters, route, stepIndex, primaryPurpose, isPreview, responses, user,
    fire, advance, goBack, goToStep, saveAnswer, saving, headingRef, theme: resolvedDark ? 'dark' : 'light',
    storiesShown, markStoryShown, goToScreen, openShareFromUniverse, leaveShare,
    sharedFromUniverse: shareReturnIdx != null,
  };

  return (
    <ScreenReadyContext.Provider value={screenReady}>
    <div className={`onb-shell onb-shell-${screen}${screenReady ? ' onb-ready' : ''}`}
      onClickCapture={guardClickThrough} onKeyDownCapture={e => { if (e.key === 'Enter' || e.key === ' ') guardClickThrough(e); }}>
      {isPreview && (
        <div className="onb-preview-banner" role="status">
          Preview mode · nothing on your profile changes
          <button type="button" className="onb-preview-restart" onClick={async () => {
            fire('onboarding_restarted');
            await api.delete('/api/app-onboarding');
            window.location.reload();
          }}>Restart</button>
        </div>
      )}

      {/* Prompt 114: one top bar for every screen. On phones it is unchanged
          (hidden on 01 and 12; the brand stands in for Back on 08). On
          desktop it is the header row of the shared frame: Back (not on 01,
          05, 08, 12) + logo on the left, progress + Skip on the right. Screen
          02 has its own row inside the right column, so it's phone-only there. */}
      <div className={`onb-topbar${screen === 'welcome' || screen === 'welcome_final' ? ' onb-topbar-desktop-only' : ''}${screen === 'purpose' ? ' onb-topbar-phone-only' : ''}`}>
          {screen === 'universe' ? (
            <div className="onb-welcome-brand onb-topbar-brand onb-mobile-only">
              <TrueHiveMark size={20} />
              <TrueHiveWordmark size={16} variant={wordmarkVariant} />
            </div>
          ) : screen === 'welcome' || screen === 'welcome_final' ? null : (
            <button type="button" className={`onb-back-btn${screen === 'story' || screen === 'fix' ? ' onb-mobile-only' : ''}`} aria-label="Back"
              onClick={backHandler}>
              <BackIcon />
            </button>
          )}
          <div className="onb-topbar-logo">
            <TrueHiveMark size={30} />
            <TrueHiveWordmark size={26} variant={wordmarkVariant} />
          </div>
          <div className={`onb-topbar-progress${screen === 'universe' ? ' onb-desktop-only' : ''}`}>
            <div className="onb-progress-track"><div className="onb-progress-fill" style={{ width: `${progress.fraction * 100}%` }} /></div>
            <p className="onb-progress-time">{progress.label}</p>
          </div>
          {screen === 'share' && (
            <button type="button" className="onb-skip-link onb-skip-right" onClick={() => { fire('screen_skipped'); leaveShare(true); }}>Not now</button>
          )}
          {screen === 'life_chapter' && (
            <button type="button" className="onb-skip-link" onClick={handleSkipLifeChapter}>Skip</button>
          )}
          {screen === 'question' && (
            <button type="button" className="onb-skip-link" onClick={handleSkipQuestion}>Skip</button>
          )}
          {screen === 'demo' && (
            <button type="button" className="onb-skip-link" onClick={handleSkipDemo}>Skip demo</button>
          )}
          {(screen === 'story' || screen === 'fix') && (
            <button type="button" className="onb-skip-link" onClick={handleSkipForward}>Skip</button>
          )}
          {screen === 'universe' && (
            <button type="button" className="onb-skip-link onb-skip-right" onClick={handleSkipForward}>Skip</button>
          )}
      </div>

      {resumed && !resumeDismissed && (
        <div className="onb-resume-banner" role="status">
          <span>Welcome back. Picking up where you left off.</span>
          <button type="button" className="onb-resume-dismiss" aria-label="Dismiss" onClick={() => setResumeDismissed(true)}>×</button>
        </div>
      )}

      {screen === 'welcome' && (
        <div className="onb-content">
          <div className="onb-screen onb-welcome">
            <div className="onb-welcome-brand onb-mobile-only">
              <TrueHiveMark size={26} />
              <TrueHiveWordmark size={22} variant={wordmarkVariant} />
            </div>
            <Universe lit={[]} size="large" soft labels animate />
            <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-rise" style={{ fontSize: 38, outline: 'none', animationDelay: '2.4s' }}>
              The right people can change everything.
            </h1>
            <p className="onb-eyebrow onb-rise" style={{ order: -1, marginBottom: 6, animationDelay: '2.4s' }}>
              {user?.pendingHiveInvite ? "You’re in" : "You’re off the waitlist"}
            </p>
            {youreInView?.reason && (
              <p className="onb-welcome-reason onb-rise" style={{ animationDelay: '2.4s' }}>{youreInReasonLine(youreInView)}</p>
            )}
            <p className="onb-body-text onb-rise" style={{ animationDelay: '2.4s' }}>
              Tell us what you want more of. In about two minutes we’ll show you real Hives worth joining. No long forms.
            </p>
            <button type="button" className="onb-primary-btn onb-welcome-fade" style={{ marginTop: 28, animationDelay: '2.6s' }} onClick={handleBegin}>
              Begin your journey <ArrowRightIcon />
            </button>
            <p className="onb-sub-note onb-welcome-fade" style={{ marginTop: 10, animationDelay: '2.8s' }}>
              About 2 minutes · Your progress saves as you go
            </p>
          </div>
        </div>
      )}

      {screen === 'purpose' && (
        <PurposeScreen
          purposes={purposes} togglePurpose={togglePurpose} toggleExplore={toggleExplore}
          onContinue={handlePurposeContinue} saving={saving} headingRef={headingRef}
          onBack={backHandler} progress={progress} wordmarkVariant={wordmarkVariant}
        />
      )}

      {screen === 'life_chapter' && (
        <div className="onb-content">
          <div className="onb-screen">
            <div className="onb-life-head">
              <Universe lit={purposes} size="mini" />
            </div>
            <p className="onb-eyebrow" style={{ marginTop: 16 }}>Optional</p>
            <h1 ref={headingRef} tabIndex={-1} className="onb-h1" style={{ fontSize: 31, outline: 'none' }}>
              What chapter of life are you in right now?
            </h1>
            <p className="onb-body-text" style={{ maxWidth: 310 }}>
              Choose any that fit. It helps us show you stories and Hives that feel relevant.
            </p>
            <div className="onb-pills">
              {LIFE_CHAPTER_OPTIONS.map(opt => (
                <button key={opt.id} type="button" className="onb-pill" aria-pressed={chapters.includes(opt.id)}
                  onClick={() => toggleChapter(opt.id)}>
                  {chapters.includes(opt.id) && <span className="onb-pill-check"><CheckIcon /></span>}
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="onb-private-note"><LockIcon /> Private. Never shown on your profile.</p>
          </div>
          <div className="onb-sticky-actions">
            <button type="button" className="onb-primary-btn" onClick={() => finishLifeChapter(false)}>
              {chapters.length ? 'Continue' : 'Continue without choosing'}
            </button>
          </div>
        </div>
      )}

      {screen === 'question' && (currentStep.questionId === 'B1'
        ? <BlockerScreen key={stepIndex} ctx={sharedCtx} />
        : <QuestionScreen key={stepIndex} ctx={sharedCtx} step={currentStep} />)}
      {screen === 'fix' && <FixScreen ctx={sharedCtx} />}
      {screen === 'story' && <StoryScreen ctx={sharedCtx} story={currentStory} />}
      {screen === 'demo' && <DemoScreen ctx={sharedCtx} />}
      {screen === 'essentials' && <EssentialsScreen ctx={sharedCtx} />}
      {screen === 'universe' && <UniverseScreen ctx={sharedCtx} />}
      {screen === 'discover' && <DiscoverScreen ctx={sharedCtx} />}
      {screen === 'membership' && <MembershipScreen ctx={sharedCtx} />}
      {screen === 'share' && <ShareScreen ctx={sharedCtx} />}
      {screen === 'welcome_final' && <FinalWelcomeScreen ctx={sharedCtx} />}

    </div>
    </ScreenReadyContext.Provider>
  );
}

function youreInReasonLine(view) {
  if (view.reason === 'group') {
    const today = view.letInAt && new Date(view.letInAt).toDateString() === new Date().toDateString();
    return `You’re one of ${view.groupCount} people we let in ${today ? 'today' : 'this week'}.`;
  }
  if (view.reason === 'referrals_10') return `You brought ${view.credits} friends, so you skipped the line.`;
  return null;
}

const PURPOSE_ICONS = {
  friends: (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
      <circle cx="8" cy="7" r="2.6" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="15" cy="8.5" r="2.1" stroke="currentColor" strokeWidth="1.7" />
      <path d="M3 17c0-3 2.5-5 5-5s5 2 5 5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M13 13.3c2.4.3 4 2 4 3.7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  ),
  career: (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
      <rect x="3" y="8" width="16" height="10" rx="1.6" stroke="currentColor" strokeWidth="1.7" />
      <path d="M8 8V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  ),
  travel: (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
      <circle cx="11" cy="11" r="8" stroke="currentColor" strokeWidth="1.7" />
      <path d="M14.5 7.5l-2.2 5.2-5.2 2.2 2.2-5.2z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  ),
  projects: (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
      <path d="M11 3c3 0 5 2.3 5 5.3 0 2.2-1.3 3.4-2.2 4.3-.6.6-.8 1-.8 1.9h-4c0-.9-.2-1.3-.8-1.9-.9-.9-2.2-2.1-2.2-4.3C6 5.3 8 3 11 3z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M9 17.5h4M9.5 19.5h3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  ),
  events: (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
      <path d="M4 9a2 2 0 1 0 0 4v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3a2 2 0 1 1 0-4V6a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M9 5v12" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 2" />
    </svg>
  ),
  passions: (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
      <path d="M11 18s-7-4.3-7-9.3A4 4 0 0 1 11 6a4 4 0 0 1 7 2.7C18 13.7 11 18 11 18z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  ),
};

function PurposeScreen({ purposes, togglePurpose, toggleExplore, onContinue, saving, headingRef, onBack, progress, wordmarkVariant }) {
  const isExplore = purposes.includes('explore');
  const canContinue = purposes.length > 0 && !saving;
  return (
    <div className="onb-content onb-content-desktop-split onb-purpose-root" style={{ maxWidth: '100%', padding: 0 }}>
      <div className="onb-screen" style={{ width: '100%' }}>
        <div className="onb-split">
          <div className="onb-split-left">
            <div className="onb-welcome-brand onb-purpose-panel-brand">
              <TrueHiveMark size={30} />
              <TrueHiveWordmark size={26} variant={wordmarkVariant} />
            </div>
            <div className="onb-purpose-panel-body">
              <Universe lit={purposes} size="large" labels soft={isExplore} />
              <p className="onb-eyebrow">Your Universe</p>
              <h2 className="onb-split-left-title">One life. Many communities.</h2>
              <p className="onb-split-left-body">
                Each part of your life can have its own circle. Pick what matters now and change it any time.
              </p>
            </div>
          </div>
          <div className="onb-split-right">
            <div className="onb-purpose-toprow">
              <button type="button" className="onb-back-btn" aria-label="Back" onClick={onBack}><BackIcon /></button>
              <div className="onb-topbar-progress">
                <div className="onb-progress-track"><div className="onb-progress-fill" style={{ width: `${progress.fraction * 100}%` }} /></div>
                <p className="onb-progress-time">{progress.label}</p>
              </div>
            </div>
            <div className="onb-content onb-purpose-main">
              <div className="onb-purpose-head">
                <Universe lit={purposes} size="mini" soft={isExplore} />
                <h1 ref={headingRef} tabIndex={-1} className="onb-h1" style={{ outline: 'none' }}>
                  What would you like more of in your life?
                </h1>
              </div>
              <p className="onb-body-text" style={{ textAlign: 'left', margin: '8px 0 0', maxWidth: 'none' }}>
                Pick as many as you like. Your Universe lights up as you choose.
              </p>
              <div className="onb-purpose-grid">
                {PURPOSES.filter(p => p.id !== 'explore').map(p => (
                  <button key={p.id} type="button" className="onb-purpose-card" aria-pressed={purposes.includes(p.id)}
                    onClick={() => togglePurpose(p.id)}>
                    {PURPOSE_ICONS[p.id]}
                    <span className="onb-purpose-card-label">{p.label}</span>
                    <span className="onb-purpose-card-category">{p.category}</span>
                    {purposes.includes(p.id) && <span className="onb-purpose-check"><CheckIcon /></span>}
                  </button>
                ))}
              </div>
              <button type="button" className="onb-explore-pill" aria-pressed={isExplore} onClick={toggleExplore}>
                <SearchIcon /> I’m just exploring
              </button>
            </div>
            <div className="onb-split-bottom">
              <p className="onb-sub-note">Your progress saves as you go</p>
              <button type="button" className="onb-primary-btn" disabled={!canContinue} onClick={onContinue}>
                {purposes.length === 0 ? 'Pick at least one' : 'Continue'}
              </button>
            </div>
          </div>
        </div>
      </div>
      <MobilePurposeActions canContinue={canContinue} purposes={purposes} onContinue={onContinue} />
    </div>
  );
}

function MobilePurposeActions({ canContinue, purposes, onContinue }) {
  return (
    <div className="onb-sticky-actions onb-mobile-only">
      <button type="button" className="onb-primary-btn" disabled={!canContinue} onClick={onContinue}>
        {purposes.length === 0 ? 'Pick at least one' : 'Continue'}
      </button>
    </div>
  );
}

export { PURPOSE_ICONS };
