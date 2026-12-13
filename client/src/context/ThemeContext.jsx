import { createContext, useContext, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

// Prompt 102: dark mode only ever applies to the signed-in app. Public and
// marketing routes (App.jsx's "Public routes" and "Marketing routes" blocks,
// everything outside <Route element={<RequireAuth />}>) always render light,
// regardless of the Appearance setting. Kept as an explicit allowlist, not a
// RequireAuth lookup, so a logged-out visit to a signed-in URL still renders
// light before the redirect — matching what the route tree calls public.
const PUBLIC_PATHS = new Set([
  '/', '/product', '/subscriptions', '/signup', '/login', '/forgot-password',
  '/reset-password', '/verify-email', '/goodbye',
  '/about', '/mission', '/careers', '/blog', '/press', '/safety', '/privacy', '/terms', '/contact',
]);
const PUBLIC_PREFIXES = ['/join/', '/i/'];
function isPublicRoute(pathname) {
  return PUBLIC_PATHS.has(pathname) || PUBLIC_PREFIXES.some(p => pathname.startsWith(p));
}

const ThemeContext = createContext(null);
export function ThemeProvider({ children }) {
  const { pathname } = useLocation();
  const [theme, setTheme] = useState(() => {
    try { return ['light', 'dark', 'system'].includes(localStorage.getItem('truehive-theme')) ? localStorage.getItem('truehive-theme') : 'system'; }
    catch { return 'system'; }
  });
  const onPublicRoute = isPublicRoute(pathname);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
      document.documentElement.dataset.theme = onPublicRoute ? 'light' : resolved;
      // Prompt 107 (Design A1): Notebook's light values apply only on
      // signed-in routes (globals.css :root[data-surface="app"]). Same
      // isPublicRoute() check as data-theme, so the two never disagree.
      document.documentElement.dataset.surface = onPublicRoute ? 'public' : 'app';
      document.documentElement.style.colorScheme = (!onPublicRoute && resolved === 'dark') ? 'dark' : 'light';
    };
    apply();
    try { localStorage.setItem('truehive-theme', theme); } catch { /* Storage may be disabled. */ }
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme, onPublicRoute]);
  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
}
export const useTheme = () => useContext(ThemeContext);
