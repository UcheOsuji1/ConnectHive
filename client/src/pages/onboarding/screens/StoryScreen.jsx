// Placeholder pending Phase 2 (five story formats) — kept buildable while
// that phase lands immediately after this commit.
export default function StoryScreen({ ctx }) {
  return (
    <div className="onb-content">
      <div className="onb-screen">
        <h1 ref={ctx.headingRef} tabIndex={-1} className="onb-h1" style={{ outline: 'none' }}>One life. Many communities.</h1>
      </div>
      <div className="onb-sticky-actions">
        <button type="button" className="onb-primary-btn" onClick={ctx.advance}>Continue</button>
      </div>
    </div>
  );
}
