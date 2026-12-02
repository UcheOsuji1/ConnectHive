const FILL = 'linear-gradient(90deg,#e8c84a,#c49a28)';

// Labelled usage bar — "Hives you own", "Free Hives joined" everywhere a
// plan limit is shown (My Hives, Billing, the upgrade sheets). `dark` is a
// per-instance override for callers that render this on a card that's
// unconditionally dark regardless of the app's own Light/Dark/System
// setting (the Billing page's and UpgradeSheet's promo cards); the default
// path instead follows that setting via the --th-* tokens, since My Hives'
// plan card is a normal signed-in card that goes dark with the rest of the
// app (Prompt 102).
export default function PlanMeter({ label, used, limit, dark = false }) {
  const unlimited = limit == null;
  const pct = unlimited ? 100 : Math.min(100, (used / Math.max(limit, 1)) * 100);
  const labelId = `plm-${label.replace(/\s+/g, '-').toLowerCase()}`;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, marginBottom: 8, color: dark ? '#f5f0e8' : 'var(--th-text)' }}>
        <span id={labelId}>{label}</span>
        <b>{unlimited ? `${used} · unlimited` : `${used} / ${limit}`}</b>
      </div>
      <div
        role="progressbar"
        aria-labelledby={labelId}
        aria-valuenow={unlimited ? undefined : used}
        aria-valuemin={0}
        aria-valuemax={unlimited ? undefined : limit}
        aria-valuetext={unlimited ? `${used}, unlimited` : `${used} of ${limit}`}
        style={{ height: 8, borderRadius: 999, background: dark ? 'rgba(245,240,232,.15)' : 'var(--th-border)' }}
      >
        <div style={{ width: `${pct}%`, height: '100%', borderRadius: 999, background: FILL }} />
      </div>
    </div>
  );
}
