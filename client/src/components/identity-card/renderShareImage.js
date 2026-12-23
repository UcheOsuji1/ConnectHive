// Prompt 119: the shareable image of the TrueHive card, drawn straight onto
// a canvas (no new dependency). The front of the card sits over its art
// side, so one picture shows both. It never includes age, exact location or
// private answers; the first name and the area only appear when the person
// turns them on (`showPersonal`).
import { identityName, secondaryParts } from '../../pages/onboarding/identity.js';
import { hexPoints, sigilPoints, initialOf } from './cardGeometry.js';

export const SHARE_SIZES = {
  story: {
    w: 1080, h: 1920, label: '1080x1920', cardW: 550,
    back: { cx: 392, cy: 925, rot: -9 }, front: { cx: 668, cy: 975, rot: 5 },
    markY: 118, markSize: 64, wordY: 236, wordSize: 64, line1Y: 1700, line1Size: 66, line2Y: 1776,
  },
  feed: {
    w: 1080, h: 1350, label: '1080x1350', cardW: 400,
    back: { cx: 380, cy: 640, rot: -9 }, front: { cx: 650, cy: 670, rot: 5 },
    markY: 52, markSize: 52, wordY: 150, wordSize: 54, line1Y: 1176, line1Size: 56, line2Y: 1246,
  },
};

// Same values as identity-card.css: the card is a fixed physical object.
const C = {
  page: '#F7F3EA', paper: '#FBF7EE', paper2: '#F4ECDC', ink: '#27221B', muted: '#6F6556', label: '#876117',
  line: '#B08A3A', lineSoft: 'rgba(176,138,58,0.45)', fillSoft: 'rgba(196,155,69,0.24)', glow: 'rgba(196,155,69,0.22)',
};
const SERIF = '"Cormorant Garamond", Georgia, serif';
const SANS = '"DM Sans", sans-serif';

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function spacing(g, px) { if ('letterSpacing' in g) g.letterSpacing = `${px}px`; }

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r);
  else {
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
}

function poly(g, pts) {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
}

function foil(g, x0, x1) {
  const grad = g.createLinearGradient(x0, 0, x1, 0);
  grad.addColorStop(0, '#6E5019'); grad.addColorStop(0.38, '#A27C2E'); grad.addColorStop(0.5, '#D9B45E');
  grad.addColorStop(0.62, '#A27C2E'); grad.addColorStop(1, '#6E5019');
  return grad;
}

function wrap(g, text, maxWidth, maxLines = 2) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (g.measureText(next).width > maxWidth && line) { lines.push(line); line = w; } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last && g.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last.trimEnd()}…`;
    return kept;
  }
  return lines;
}

// Card chrome shared by both faces, in 400 x 700 design units.
function chrome(g) {
  g.strokeStyle = C.line; g.lineWidth = 1.4;
  roundRect(g, 12, 12, 376, 676, 10); g.stroke();
  g.strokeStyle = C.lineSoft; g.lineWidth = 0.8;
  roundRect(g, 18, 18, 364, 664, 7); g.stroke();
  g.strokeStyle = C.line;
  const s = 30 / 34;
  for (const [x, y, sx, sy] of [[12, 12, 1, 1], [388, 12, -1, 1], [12, 688, 1, -1], [388, 688, -1, -1]]) {
    g.save(); g.translate(x, y); g.scale(sx * s, sy * s);
    for (const [d, lw] of [[[[2, 32], [2, 2], [32, 2]], 1.4], [[[7, 32], [7, 7], [32, 7]], 0.8], [[[12, 22], [12, 12], [22, 12]], 0.8]]) {
      g.lineWidth = lw; g.beginPath(); d.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.stroke();
    }
    g.restore();
  }
}

function cardShape(g) {
  g.save();
  g.shadowColor = 'rgba(110,80,25,0.24)'; g.shadowBlur = 60; g.shadowOffsetY = 30;
  roundRect(g, 0, 0, 400, 700, 18); g.fillStyle = C.paper; g.fill();
  g.restore();
  roundRect(g, 0, 0, 400, 700, 18); g.clip();
}

function drawFront(g, card, { showPersonal }) {
  cardShape(g);
  chrome(g);
  const typeName = identityName(card.primary);
  const sec = secondaryParts(card.secondary);
  const sideLine = sec ? `with ${sec.article} ${sec.name} side` : '';
  const named = showPersonal && Boolean(card.firstName);

  g.textBaseline = 'alphabetic';
  g.textAlign = 'left'; g.fillStyle = C.muted; g.font = `700 10px ${SANS}`; spacing(g, 4.2);
  g.fillText('TRUEHIVE', 40, 47);
  spacing(g, 0);
  g.textAlign = 'right'; g.fillStyle = C.line; g.font = `700 17px ${SERIF}`;
  g.fillText(`No. ${card.numeral}`, 360, 48);

  poly(g, hexPoints(200, 120, 44)); g.strokeStyle = C.line; g.lineWidth = 1.4; g.stroke();
  poly(g, hexPoints(200, 120, 38)); g.fillStyle = C.paper2; g.fill(); g.strokeStyle = C.lineSoft; g.lineWidth = 0.8; g.stroke();
  g.textAlign = 'center'; g.fillStyle = C.ink;
  if (named) { g.font = `700 40px ${SERIF}`; g.fillText(initialOf(card.firstName), 200, 134); }
  else { g.font = `700 28px ${SERIF}`; g.fillText(card.numeral, 200, 130); }

  if (named) {
    g.font = `700 48px ${SERIF}`;
    let name = card.firstName;
    while (name.length > 1 && g.measureText(name).width > 340) name = name.slice(0, -1);
    g.fillText(name === card.firstName ? name : `${name}…`, 200, 217);
    g.font = `700 12.5px ${SANS}`; spacing(g, 2.5);
    const title = typeName.toUpperCase();
    const tw = g.measureText(title).width;
    g.fillStyle = foil(g, 200 - tw / 2, 200 + tw / 2);
    g.fillText(title, 200, 253);
    spacing(g, 0);
    if (sideLine) { g.fillStyle = C.muted; g.font = `italic 600 17px ${SERIF}`; g.fillText(sideLine, 200, 279); }
  } else {
    g.font = `700 31px ${SERIF}`;
    g.fillText(typeName, 200, 214);
    if (sideLine) { g.fillStyle = C.muted; g.font = `italic 600 17px ${SERIF}`; g.fillText(sideLine, 200, 255); }
  }

  g.fillStyle = C.lineSoft; g.fillRect(60, 301, 125, 1); g.fillRect(215, 301, 125, 1);
  g.save(); g.translate(200, 301.5); g.rotate(Math.PI / 4); g.fillStyle = C.line; g.fillRect(-3.5, -3.5, 7, 7); g.restore();

  // Rows, spaced evenly in the band from 318 to 584 (as the CSS does).
  g.textAlign = 'left';
  const rows = card.rows.map(r => {
    const items = [...r.items, ...(r.key === 'meets' && showPersonal && card.area ? [card.area] : [])];
    g.font = `500 14.5px ${SANS}`;
    return { label: r.label.toUpperCase(), lines: wrap(g, items.join(' · '), 312, 2) };
  });
  const heights = rows.map(r => 10 + 4 + r.lines.length * 19.6);
  const gap = Math.max(6, (266 - heights.reduce((a, b) => a + b, 0)) / (rows.length + 1));
  let y = 318 + gap;
  rows.forEach((r, i) => {
    g.fillStyle = C.label; g.font = `700 10px ${SANS}`; spacing(g, 2);
    g.fillText(r.label, 44, y + 9);
    spacing(g, 0);
    g.fillStyle = C.ink; g.font = `500 14.5px ${SANS}`;
    r.lines.forEach((ln, j) => g.fillText(ln, 44, y + 14 + 14.5 + j * 19.6));
    y += heights[i] + gap;
  });

  // Sigil, link and QR.
  g.beginPath(); g.arc(68, 636, 28, 0, Math.PI * 2); g.strokeStyle = C.line; g.lineWidth = 1.2; g.stroke();
  g.strokeStyle = C.lineSoft; g.lineWidth = 0.8;
  for (const f of [1, 0.66, 0.33]) { poly(g, hexPoints(68, 636, 19 * f)); g.stroke(); }
  const shape = sigilPoints(card.sides, 68, 636, 19);
  if (shape) { poly(g, shape); g.fillStyle = C.fillSoft; g.fill(); g.strokeStyle = C.line; g.lineWidth = 1.5; g.lineJoin = 'round'; g.stroke(); }
  else { g.beginPath(); g.arc(68, 636, 2.5, 0, Math.PI * 2); g.fillStyle = C.line; g.fill(); }

  g.fillStyle = C.ink; g.font = `700 11.5px ${SANS}`; spacing(g, 0.7);
  g.fillText('truehive.app', 108, 632);
  spacing(g, 0);
  g.fillStyle = C.muted; g.font = `400 10px ${SANS}`;
  g.fillText(card.qr ? 'Scan to find your people' : 'Find your people', 108, 648);

  if (card.qr?.size && card.qr.bits) {
    roundRect(g, 298, 605, 62, 62, 4); g.fillStyle = C.paper; g.fill(); g.strokeStyle = C.lineSoft; g.lineWidth = 1; g.stroke();
    const m = 52 / card.qr.size;
    g.fillStyle = C.ink;
    for (let qy = 0; qy < card.qr.size; qy++) {
      for (let qx = 0; qx < card.qr.size; qx++) {
        if (card.qr.bits[qy * card.qr.size + qx] === '1') g.fillRect(303 + qx * m, 610 + qy * m, m + 0.02, m + 0.02);
      }
    }
  }
}

function drawBack(g, card, art) {
  cardShape(g);
  chrome(g);
  g.textBaseline = 'alphabetic';
  g.fillStyle = C.line; g.font = `700 20px ${SERIF}`;
  g.textAlign = 'left'; g.fillText(card.numeral, 32, 47);
  g.textAlign = 'right'; g.fillText(card.numeral, 368, 47);
  g.textAlign = 'center'; g.fillStyle = C.muted; g.font = `700 10px ${SANS}`; spacing(g, 4.2);
  g.fillText('TRUEHIVE', 200, 44);
  spacing(g, 0);

  g.fillStyle = C.paper2; g.fillRect(32, 60, 336, 540);
  if (art) {
    // object-fit: cover; object-position: 50% 40%.
    const scale = Math.max(336 / art.naturalWidth, 540 / art.naturalHeight);
    const w = art.naturalWidth * scale, h = art.naturalHeight * scale;
    g.save(); g.beginPath(); g.rect(32, 60, 336, 540); g.clip();
    g.drawImage(art, 32 + (336 - w) * 0.5, 60 + (540 - h) * 0.4, w, h);
    g.restore();
  }
  g.strokeStyle = C.line; g.lineWidth = 1; g.strokeRect(32, 60, 336, 540);

  const name = identityName(card.primary).toUpperCase();
  g.font = `700 21px ${SERIF}`; spacing(g, 1.7);
  const nw = g.measureText(name).width;
  g.fillStyle = foil(g, 200 - nw / 2, 200 + nw / 2);
  g.fillText(name, 200, 637);
  g.fillStyle = C.muted; g.font = `700 10px ${SANS}`; spacing(g, 2.4);
  g.fillText(`CARD ${card.numeral} OF IX`, 200, 660);
  spacing(g, 0);
}

function placed(g, L, pos, draw) {
  const k = L.cardW / 400;
  g.save();
  g.translate(pos.cx, pos.cy);
  g.rotate((pos.rot * Math.PI) / 180);
  g.scale(k, k);
  g.translate(-200, -350);
  draw();
  g.restore();
}

export async function renderShareImage(card, L = SHARE_SIZES.story, { showPersonal = false } = {}) {
  try {
    await Promise.all([
      document.fonts.load(`700 48px ${SERIF}`),
      document.fonts.load(`italic 600 17px ${SERIF}`),
      document.fonts.load(`500 14px ${SANS}`),
      document.fonts.load(`700 12px ${SANS}`),
    ]);
    await document.fonts.ready;
  } catch { /* fall back to whatever is loaded */ }
  const [art, mark] = await Promise.all([
    loadImage(card.art).catch(() => null),
    loadImage('/brand/truehive-mark-512.png').catch(() => null),
  ]);

  const c = document.createElement('canvas');
  c.width = L.w; c.height = L.h;
  const g = c.getContext('2d');
  g.fillStyle = C.page; g.fillRect(0, 0, L.w, L.h);
  const glow = g.createRadialGradient(L.w / 2, L.h * 0.48, 0, L.w / 2, L.h * 0.48, L.w * 0.75);
  glow.addColorStop(0, C.glow); glow.addColorStop(1, 'rgba(196,155,69,0)');
  g.fillStyle = glow; g.fillRect(0, 0, L.w, L.h);

  if (mark) g.drawImage(mark, (L.w - L.markSize) / 2, L.markY, L.markSize, L.markSize);
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.font = `700 ${L.wordSize}px ${SERIF}`;
  const ww = g.measureText('TrueHive').width;
  g.fillStyle = foil(g, (L.w - ww) / 2, (L.w + ww) / 2);
  g.fillText('TrueHive', L.w / 2, L.wordY);

  placed(g, L, L.back, () => drawBack(g, card, art));
  placed(g, L, L.front, () => drawFront(g, card, { showPersonal }));

  g.textAlign = 'center';
  g.fillStyle = C.ink; g.font = `700 ${L.line1Size}px ${SERIF}`;
  g.fillText('Find your people.', L.w / 2, L.line1Y);
  g.fillStyle = C.muted; g.font = `500 36px ${SANS}`;
  g.fillText('truehive.app', L.w / 2, L.line2Y);

  return new Promise(resolve => c.toBlob(resolve, 'image/png'));
}

// Share sheet where the device has one, otherwise a download.
export async function shareOrDownload(blob, fileName, title = 'My TrueHive card') {
  const file = new File([blob], fileName, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return 'share';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
      throw e;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return 'download';
}
