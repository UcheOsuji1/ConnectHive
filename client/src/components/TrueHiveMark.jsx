/**
 * TrueHiveMark — renders the brand symbol with a retina-aware srcSet.
 *
 * Two artworks (Dec 2026 brand update):
 *   truehive-mark-*    the deeper gold mark, for light backgrounds
 *   truehive-symbol-*  the bright champagne-gold symbol, for dark backgrounds
 *
 * tone:
 *   'auto'  (default) follows the theme: mark in light mode, symbol in dark mode.
 *           Use on surfaces whose background follows the theme.
 *   'dark'  always the bright symbol. Use on surfaces that are dark in every
 *           theme (footer, auth panels, admin header, profile setup).
 *   'light' always the deeper mark. Use on surfaces that stay light in dark mode.
 *
 * The srcSet tier is chosen to match the rendered pixel size so the browser
 * always picks the sharpest file for the display DPR.
 *
 * Accessibility: pass alt="" (the default) with aria-hidden wherever the mark
 * sits beside a TrueHiveWordmark — the link/wrapper already has aria-label="TrueHive home".
 * Only supply a real alt when the mark appears alone with no adjacent text.
 */
import '../styles/truehive-brand.css';

function _tier(size, art) {
  const f = (n) => `/brand/${art}-${n}.png`;
  if (size <= 32) {
    return { src: f(64), srcSet: `${f(64)} 1x, ${f(128)} 2x, ${f(256)} 3x` };
  }
  if (size <= 64) {
    return { src: f(128), srcSet: `${f(128)} 1x, ${f(256)} 2x, ${f(512)} 3x` };
  }
  return { src: f(256), srcSet: `${f(256)} 1x, ${f(512)} 2x, /brand/${art}.png 3x` };
}

function MarkImg({ size, art, className, alt, style }) {
  const { src, srcSet } = _tier(size, art);
  return (
    <img
      src={src}
      srcSet={srcSet}
      width={size}
      height={size}
      alt={alt ?? ''}
      aria-hidden={alt ? undefined : true}
      className={className}
      style={style}
      draggable="false"
    />
  );
}

export default function TrueHiveMark({ size = 32, className, alt, style, tone = 'auto' }) {
  if (tone === 'dark')  return <MarkImg size={size} art="truehive-symbol" className={className} alt={alt} style={style} />;
  if (tone === 'light') return <MarkImg size={size} art="truehive-mark"   className={className} alt={alt} style={style} />;
  const cls = (c) => [className, c].filter(Boolean).join(' ');
  return (
    <>
      <MarkImg size={size} art="truehive-mark"   className={cls('th-mark-art--light')} alt={alt} style={style} />
      <MarkImg size={size} art="truehive-symbol" className={cls('th-mark-art--dark')}  alt={alt} style={style} />
    </>
  );
}
