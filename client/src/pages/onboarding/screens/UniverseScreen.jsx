// Placeholder pending Phase 5 — kept buildable while later phases land.
export default function UniverseScreen({ ctx }) {
  return (
    <div className="onb-content">
      <div className="onb-screen">
        <h1 ref={ctx.headingRef} tabIndex={-1} className="onb-h1" style={{ outline: 'none' }}>Meet your next chapter.</h1>
      </div>
      <div className="onb-sticky-actions">
        <button type="button" className="onb-primary-btn" onClick={ctx.advance}>See Hives picked for you</button>
      </div>
    </div>
  );
}
