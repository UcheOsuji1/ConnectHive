// Placeholder pending Phase 3 — kept buildable while later phases land.
export default function DemoScreen({ ctx }) {
  return (
    <div className="onb-content">
      <div className="onb-screen">
        <h1 ref={ctx.headingRef} tabIndex={-1} className="onb-h1" style={{ outline: 'none' }}>Here's how a Hive works.</h1>
      </div>
      <div className="onb-sticky-actions">
        <button type="button" className="onb-primary-btn" onClick={ctx.advance}>Next: build your TrueHive</button>
      </div>
    </div>
  );
}
