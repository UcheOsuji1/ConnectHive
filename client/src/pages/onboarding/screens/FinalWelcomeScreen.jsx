import { useNavigate } from 'react-router-dom';
import { api } from '../../../lib/api.js';

// Placeholder pending Phase 9 — kept buildable while later phases land.
export default function FinalWelcomeScreen({ ctx }) {
  const navigate = useNavigate();
  async function enter() {
    await api.post('/api/app-onboarding/complete');
    navigate('/home?welcome=1');
  }
  return (
    <div className="onb-content">
      <div className="onb-screen">
        <h1 ref={ctx.headingRef} tabIndex={-1} className="onb-h1" style={{ outline: 'none' }}>Welcome to TrueHive.</h1>
      </div>
      <div className="onb-sticky-actions">
        <button type="button" className="onb-primary-btn" onClick={enter}>Enter TrueHive</button>
      </div>
    </div>
  );
}
