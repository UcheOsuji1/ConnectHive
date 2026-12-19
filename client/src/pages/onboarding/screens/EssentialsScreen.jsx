// Placeholder pending Phase 4 — kept buildable while later phases land.
export default function EssentialsScreen({ ctx }) {
  return (
    <div className="onb-content">
      <div className="onb-screen">
        <h1 ref={ctx.headingRef} tabIndex={-1} className="onb-h1" style={{ outline: 'none' }}>Let's build your world.</h1>
      </div>
      <div className="onb-sticky-actions">
        <button type="button" className="onb-primary-btn" onClick={ctx.advance}>Reveal my Universe</button>
      </div>
    </div>
  );
}
