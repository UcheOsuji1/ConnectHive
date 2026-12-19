// Placeholder pending Phase 7 — kept buildable while later phases land.
export default function MembershipScreen({ ctx }) {
  return (
    <div className="onb-content">
      <div className="onb-screen">
        <h1 ref={ctx.headingRef} tabIndex={-1} className="onb-h1" style={{ outline: 'none' }}>Choose how you want to grow.</h1>
      </div>
      <div className="onb-sticky-actions">
        <button type="button" className="onb-primary-btn" onClick={ctx.advance}>Continue with Free</button>
      </div>
    </div>
  );
}
