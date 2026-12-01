// The small dark/gold "Plus" pill — beside a name on a profile, in the
// account menu, in the Navbar.
export default function PlusBadge({ size = 'md', style }) {
  const small = size === 'sm';
  return (
    <span
      style={{
        display: 'inline-block', fontSize: small ? 11 : 12, fontWeight: 700,
        background: '#2d2416', color: '#e8c84a', borderRadius: 999,
        padding: small ? '3px 8px' : '4px 10px', lineHeight: 1.3, letterSpacing: '0.02em',
        ...style,
      }}
    >
      Plus
    </span>
  );
}
