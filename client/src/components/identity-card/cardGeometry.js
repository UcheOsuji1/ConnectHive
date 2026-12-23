// Prompt 119: shared geometry for the TrueHive card, used by the DOM card
// (IdentityCard.jsx) and the canvas share image (renderShareImage.js), so
// the sigil and QR look the same in both.

// Hexagon with a point at the top, as on the rest of TrueHive.
export function hexPoint(cx, cy, r, k) {
  const a = (Math.PI / 3) * k - Math.PI / 2;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

export function hexPoints(cx, cy, r) {
  return Array.from({ length: 6 }, (_, k) => hexPoint(cx, cy, r, k));
}

export function pointsAttr(points) {
  return points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

// The six-sides sigil: one point per side (Friends, Career, Travel, Projects,
// Events, Passions), at its share of the strongest side. A small floor keeps
// a zero side from collapsing the shape to a line.
export function sigilPoints(sides, cx, cy, r) {
  if (!Array.isArray(sides) || sides.length !== 6) return null;
  return sides.map((s, k) => hexPoint(cx, cy, r * Math.max(0.14, Number(s.value) || 0), k));
}

// The QR from GET /card arrives as { size, bits } ("1" = dark module).
// One SVG path for all dark modules keeps the DOM small.
export function qrPath(qr) {
  if (!qr?.size || typeof qr.bits !== 'string') return '';
  let d = '';
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (qr.bits[y * qr.size + x] === '1') d += `M${x} ${y}h1v1h-1z`;
    }
  }
  return d;
}

export function initialOf(name) {
  const ch = String(name ?? '').trim().charAt(0);
  return ch ? ch.toUpperCase() : '';
}
