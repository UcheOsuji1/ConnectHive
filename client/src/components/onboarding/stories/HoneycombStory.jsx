// Format 1 (Appendix B, shared visual spec §2.2): the "You" hexagon in the
// centre, three Hive clusters joined to it by dashed gold lines, each
// cluster flanked by two small member hexagons perpendicular to its line.
function hexPoints(cx, cy, r) {
  const pts = [];
  for (let k = 0; k < 6; k++) {
    const a = ((-90 + 60 * k) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

// -150deg and -30deg sit above centre (upper-left / upper-right), 90deg sits
// straight below — matching the spec's "labels above the two upper clusters
// ... below the bottom one."
const CLUSTER_ANGLES = [-150, -30, 90];
const DEFAULT_LABELS = ['Film nights', 'Startup talk', 'Weekend hikes'];

export default function HoneycombStory({ labels = DEFAULT_LABELS }) {
  const width = 342, height = 290;
  const cx = width / 2, cy = height / 2 + 4;
  const rYou = 34, rCluster = 25, rMember = 10, dist = 112;

  return (
    <svg
      className="onb-story-visual onb-honeycomb" width={width} height={height}
      viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Example: three Hive clusters connected to you"
    >
      {CLUSTER_ANGLES.map((angleDeg, i) => {
        const rad = (angleDeg * Math.PI) / 180;
        const x = cx + dist * Math.cos(rad);
        const y = cy + dist * Math.sin(rad);
        const perpRad = rad + Math.PI / 2;
        const memberOffset = rCluster + rMember + 6;
        const m1x = x + memberOffset * Math.cos(perpRad), m1y = y + memberOffset * Math.sin(perpRad);
        const m2x = x - memberOffset * Math.cos(perpRad), m2y = y - memberOffset * Math.sin(perpRad);
        const labelY = angleDeg === 90 ? y + rCluster + 24 : y - rCluster - 14;
        return (
          <g key={angleDeg} className="onb-cluster-in" style={{ animationDelay: `${0.35 * i}s` }}>
            <line x1={cx} y1={cy} x2={x} y2={y} className="onb-honeycomb-link" />
            <polygon points={hexPoints(m1x, m1y, rMember)} className="onb-honeycomb-member" />
            <polygon points={hexPoints(m2x, m2y, rMember)} className="onb-honeycomb-member" />
            <polygon points={hexPoints(x, y, rCluster)} className="onb-honeycomb-cluster-hex" />
            <text x={x} y={labelY} textAnchor="middle" className="onb-honeycomb-label">{labels[i]}</text>
          </g>
        );
      })}
      <polygon points={hexPoints(cx, cy, rYou)} className="onb-honeycomb-you-hex" />
      <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" className="onb-honeycomb-you-label">You</text>
    </svg>
  );
}
