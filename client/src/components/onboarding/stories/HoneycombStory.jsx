import { useId } from 'react';

// Format 1 (Appendix B, shared visual spec §2.2): the "You" hexagon in the
// centre, three Hive clusters joined to it by dashed gold lines, each
// cluster flanked by two small member hexagons perpendicular to its line.

// Prompt 114 timing (seconds after the screen is ready): "You" first, then
// each cluster 0.45s apart taking 0.6s, its dashed line drawing in over the
// 0.5s just before it. StoryScreen brings the text in from 1.8s.
const YOU_AT = 0;
const FIRST_CLUSTER_AT = 0.8;
const CLUSTER_STAGGER = 0.45;
const LINE_DRAW = 0.5;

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
  const uid = `hc${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  // Prompt 114: 320 tall with the centre raised, so the bottom cluster's
  // label fits (at 290 it fell outside the SVG and never showed).
  const width = 342, height = 320;
  const cx = width / 2, cy = height / 2 - 24;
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
        const clusterAt = FIRST_CLUSTER_AT + i * CLUSTER_STAGGER;
        // The visible line keeps its dash pattern; a solid mask line is what
        // draws in (stroke-dashoffset on a pathLength=1 line), so the dashes
        // don't slide while it appears. userSpaceOnUse because the straight-
        // down link has a zero-width bounding box.
        return (
          <g key={`link-${angleDeg}`}>
            <mask id={`${uid}-m${i}`} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={height}>
              <line x1={cx} y1={cy} x2={x} y2={y} pathLength="1" className="onb-honeycomb-draw"
                style={{ animationDelay: `${(clusterAt - LINE_DRAW).toFixed(2)}s` }} />
            </mask>
            <line x1={cx} y1={cy} x2={x} y2={y} className="onb-honeycomb-link" mask={`url(#${uid}-m${i})`} />
          </g>
        );
      })}
      {CLUSTER_ANGLES.map((angleDeg, i) => {
        const rad = (angleDeg * Math.PI) / 180;
        const x = cx + dist * Math.cos(rad);
        const y = cy + dist * Math.sin(rad);
        const perpRad = rad + Math.PI / 2;
        const memberOffset = rCluster + rMember + 6;
        const m1x = x + memberOffset * Math.cos(perpRad), m1y = y + memberOffset * Math.sin(perpRad);
        const m2x = x - memberOffset * Math.cos(perpRad), m2y = y - memberOffset * Math.sin(perpRad);
        // Labels clear the outermost hexagon: the upper clusters' member
        // hexagons reach higher than the cluster itself.
        const labelY = angleDeg === 90
          ? Math.max(y + rCluster, m1y + rMember, m2y + rMember) + 20
          : Math.min(y - rCluster, m1y - rMember, m2y - rMember) - 10;
        return (
          <g key={angleDeg} className="onb-cluster-in" style={{ animationDelay: `${(FIRST_CLUSTER_AT + i * CLUSTER_STAGGER).toFixed(2)}s` }}>
            <polygon points={hexPoints(m1x, m1y, rMember)} className="onb-honeycomb-member" />
            <polygon points={hexPoints(m2x, m2y, rMember)} className="onb-honeycomb-member" />
            <polygon points={hexPoints(x, y, rCluster)} className="onb-honeycomb-cluster-hex" />
            <text x={x} y={labelY} textAnchor="middle" className="onb-honeycomb-label">{labels[i]}</text>
          </g>
        );
      })}
      <g className="onb-cluster-in onb-honeycomb-you" style={{ animationDelay: `${YOU_AT}s` }}>
        <polygon points={hexPoints(cx, cy, rYou)} className="onb-honeycomb-you-hex" />
        <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" className="onb-honeycomb-you-label">You</text>
      </g>
    </svg>
  );
}
