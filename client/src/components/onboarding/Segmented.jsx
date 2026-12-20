// Shared segmented control for onboarding (demo tabs, how-to-meet, billing
// period). Real buttons with aria-pressed, per the shared visual spec.
export default function Segmented({ options, value, onChange, label, className = '' }) {
  return (
    <div className={`onb-seg ${className}`} role="group" aria-label={label}>
      {options.map(opt => (
        <button
          key={opt.value}
          type="button"
          className={`onb-seg-btn${opt.value === value ? ' is-active' : ''}`}
          aria-pressed={opt.value === value}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
