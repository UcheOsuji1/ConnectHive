import TrueHiveMark from '../TrueHiveMark.jsx';

// Prompt 110 — the Universe component: the user's hexagon in the centre,
// six separate, evenly gapped hexagons around it, one per purpose. Reused
// across parts 111-113, the homepage and the profile — keep its props
// generic (ids in, nothing onboarding-specific) so later callers don't need
// onboarding's own state shape.
//
// Six purposes, in the exact clock positions the design calls for. Angles
// are standard SVG (x right, y down); this order/angle pairing is the one
// that was checked against every stated position (Friends top-left, Career
// top-right, Travel right, Projects bottom-right, Events bottom-left,
// Passions left) — do not reorder without re-deriving.
const SLOTS = [
  { id: 'friends',  label: 'Friends',  angleDeg: 240 },
  { id: 'career',   label: 'Career',   angleDeg: 300 },
  { id: 'travel',   label: 'Travel',   angleDeg: 0 },
  { id: 'projects', label: 'Projects', angleDeg: 60 },
  { id: 'events',   label: 'Events',   angleDeg: 120 },
  { id: 'passions', label: 'Passions', angleDeg: 180 },
];

// Prompt 114: cells 0.22s apart, 0.6s each (.onb-hex-animate). Seven cells,
// so the assembly finishes at about 1.9s after the screen is ready.
export const CELL_STAGGER_S = 0.22;

const SIZES = {
  mini:  { r: 15, gap: 4 },
  large: { r: 46, gap: 9 },
};

// Pointy-top hexagon vertices: one vertex straight up (-90deg), then every 60deg.
function hexPoints(cx, cy, r) {
  const pts = [];
  for (let k = 0; k < 6; k++) {
    const a = ((-90 + 60 * k) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

function listLabels(labels) {
  if (labels.length === 0) return '';
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')}, and ${labels[labels.length - 1]}`;
}

export default function Universe({ lit, size = 'large', labels = false, animate = false, soft = false }) {
  const litSet = lit instanceof Set ? lit : new Set(lit ?? []);
  const { r, gap } = SIZES[size] ?? SIZES.large;
  const d = Math.sqrt(3) * r + gap;
  const pad = d + r + 2;
  const viewSize = pad * 2;
  const cx = pad, cy = pad;
  const markSize = Math.round(r * 1.15);

  const litLabels = soft ? [] : SLOTS.filter(s => litSet.has(s.id)).map(s => s.label);
  const ariaLabel = soft || litLabels.length === 0 ? 'Your Universe' : `Your Universe: ${listLabels(litLabels)}`;

  return (
    <svg
      className="onb-universe"
      width={viewSize}
      height={viewSize}
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      role="img"
      aria-label={ariaLabel}
    >
      {SLOTS.map((slot, i) => {
        const rad = (slot.angleDeg * Math.PI) / 180;
        const x = cx + d * Math.cos(rad);
        const y = cy + d * Math.sin(rad);
        const isLit = !soft && litSet.has(slot.id);
        const cellClass = soft ? 'onb-hex-soft' : isLit ? 'onb-hex-lit' : 'onb-hex-off';
        return (
          <g
            key={slot.id}
            className={`onb-hex ${cellClass}${animate ? ' onb-hex-animate' : ''}`}
            style={animate ? { animationDelay: `${i * CELL_STAGGER_S}s` } : undefined}
          >
            <polygon points={hexPoints(x, y, r)} />
            {labels && (
              <text x={x} y={y} className="onb-hex-label" textAnchor="middle" dominantBaseline="central">
                {slot.label}
              </text>
            )}
          </g>
        );
      })}
      <g
        className={`onb-hex onb-hex-centre${soft ? ' onb-hex-soft-centre' : ''}${animate ? ' onb-hex-animate' : ''}`}
        style={animate ? { animationDelay: `${SLOTS.length * CELL_STAGGER_S}s` } : undefined}
      >
        <polygon points={hexPoints(cx, cy, r)} />
      </g>
      <foreignObject x={cx - markSize / 2} y={cy - markSize / 2} width={markSize} height={markSize}>
        <TrueHiveMark size={markSize} />
      </foreignObject>
    </svg>
  );
}
