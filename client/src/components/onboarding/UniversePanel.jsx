import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { identityName, secondaryParts } from '../../pages/onboarding/identity.js';
import Universe from './Universe.jsx';
import IdentitySheet from './IdentitySheet.jsx';
import '../../styles/app-onboarding.css';

// Prompt 111 §9.3 / Prompt 112 §1 — "Your Universe" on the signed-in
// person's own profile only (ProfilePage never renders anyone else). Hidden
// when no identity was ever revealed.
export default function UniversePanel() {
  const [data, setData] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.get('/api/app-onboarding/identity')
      .then(d => { if (!cancelled) setData(d); })
      .catch(() => { if (!cancelled) setData(null); });
    return () => { cancelled = true; };
  }, []);

  if (!data?.identity?.primary) return null;
  const { identity, purposes } = data;
  const second = secondaryParts(identity.secondary);

  return (
    <section className="onb-profile-universe" aria-labelledby="onb-profile-universe-title">
      <Universe lit={purposes} size="mini" soft={!purposes.length} />
      <div className="onb-pu-text">
        <p className="onb-pu-eyebrow" id="onb-profile-universe-title">Your Universe</p>
        <p className="onb-pu-name">{identityName(identity.primary)}</p>
        {second && <p className="onb-pu-second">with {second.article} {second.name} side</p>}
      </div>
      <button type="button" className="onb-pu-change" onClick={() => setSheetOpen(true)}>Change</button>
      {sheetOpen && (
        <IdentitySheet
          current={identity}
          onClose={() => setSheetOpen(false)}
          onSaved={next => { setData(d => ({ ...d, identity: next })); setSheetOpen(false); }}
        />
      )}
    </section>
  );
}
