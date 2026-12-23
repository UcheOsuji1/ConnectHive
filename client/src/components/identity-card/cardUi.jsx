import { useEffect, useState } from 'react';

// Prompt 119: small shared pieces for the TrueHive card screens.

export function TurnIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 0 1 15.5-6.2L21 8" /><path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 0 1-15.5 6.2L3 16" /><path d="M3 21v-5h5" />
    </svg>
  );
}

// The card is 4:7. On desktop it is sized to fit the viewport height under
// the onboarding header; on phones, to the width with room either side.
export function cardWidthFor(w, h, { desktopMax = 400, mobileMax = 300, desktopReserve = 230 } = {}) {
  if (w >= 1024) return Math.round(Math.max(280, Math.min(desktopMax, (h - desktopReserve) * (4 / 7))));
  return Math.round(Math.max(220, Math.min(mobileMax, w - 72)));
}

export function useCardWidth(opts) {
  const read = () => (typeof window === 'undefined' ? 360 : cardWidthFor(window.innerWidth, window.innerHeight, opts));
  const [width, setWidth] = useState(read);
  useEffect(() => {
    const onResize = () => setWidth(read());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return width;
}
