import { createContext, useContext, useEffect, useState } from 'react';

// Prompt 114 Part 2 — a screen's own visuals wait until the screen is in
// place: the .onb-screen enter transition (0.4s, onb-fade-slide in
// app-onboarding.css) plus 300ms, and never while the flow is loading.
// The shell puts `onb-ready` on .onb-shell when this is true, and every
// onboarding animation is declared only under `.onb-ready`, so each CSS
// animation-delay counts from the moment the screen has settled.
export const SCREEN_ENTER_MS = 400;
export const SCREEN_SETTLE_MS = 300;

function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// `key` identifies the screen instance (screen id + step index). Readiness
// is stored against the key rather than as a plain boolean, so on the render
// where a new screen mounts it is already false — the new screen never
// inherits the previous screen's `onb-ready` for a frame.
export function useScreenReady(key, loading) {
  const [readyKey, setReadyKey] = useState(null);
  useEffect(() => {
    if (loading) return undefined;
    const wait = prefersReducedMotion() ? 0 : SCREEN_ENTER_MS + SCREEN_SETTLE_MS;
    const timer = setTimeout(() => setReadyKey(key), wait);
    return () => clearTimeout(timer);
  }, [key, loading]);
  return !loading && readyKey === key;
}

// For the few visuals driven from JS rather than CSS (the statistic count-up).
export const ScreenReadyContext = createContext(true);
export function useIsScreenReady() {
  return useContext(ScreenReadyContext);
}
