// Placeholder pending Phase 6 — kept buildable while later phases land.
export default function DiscoverScreen({ ctx }) {
  return (
    <div className="onb-content">
      <div className="onb-screen">
        <h1 ref={ctx.headingRef} tabIndex={-1} className="onb-h1" style={{ outline: 'none' }}>Your people. Your possibilities.</h1>
      </div>
      <div className="onb-sticky-actions">
        <button type="button" className="onb-primary-btn" onClick={ctx.advance}>Continue</button>
      </div>
    </div>
  );
}
