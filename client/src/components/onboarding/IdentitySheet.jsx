import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { CheckIcon } from './icons.jsx';
import { IDENTITIES } from '../../pages/onboarding/identity.js';
import '../../styles/app-onboarding.css';

// The "Change it" sheet from screen 08 (Prompt 111 §5.2), shared with the
// own-profile Universe panel (§9.3). Saves through PUT /identity, which marks
// the identity overridden so it's never rescored.
export default function IdentitySheet({ current, onClose, onSaved }) {
  const [primary, setPrimary] = useState(current.primary);
  const [secondary, setSecondary] = useState(current.secondary);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  function pickPrimary(id) {
    setPrimary(id);
    if (secondary === id) setSecondary(null);
  }

  async function save() {
    setSaving(true);
    setError('');
    try {
      const data = await api.put('/api/app-onboarding/identity', {
        primary, secondary: secondary === primary ? null : secondary,
      });
      onSaved({ primary: data.primary, secondary: data.secondary ?? null });
    } catch (err) {
      setError(err?.data?.error || 'That didn’t save. Try again.');
      setSaving(false);
    }
  }

  return (
    <div className="onb-sheet-backdrop" onClick={onClose}>
      <div className="onb-sheet" role="dialog" aria-modal="true" aria-labelledby="onb-id-sheet-title" onClick={e => e.stopPropagation()}>
        <div className="onb-sheet-head">
          <p className="onb-sheet-title" id="onb-id-sheet-title">Choose your identity</p>
          <button type="button" className="onb-text-link" onClick={onClose} autoFocus>Cancel</button>
        </div>
        <div className="onb-sheet-body">
          <section className="onb-sheet-section" aria-labelledby="onb-id-main">
            <p className="onb-sheet-cat" id="onb-id-main">Your main side</p>
            <div className="onb-id-list" role="radiogroup" aria-labelledby="onb-id-main">
              {IDENTITIES.map(i => (
                <IdentityRow key={i.id} identity={i} selected={primary === i.id} onPick={() => pickPrimary(i.id)} />
              ))}
            </div>
          </section>
          <section className="onb-sheet-section" aria-labelledby="onb-id-second">
            <p className="onb-sheet-cat" id="onb-id-second">A second side (optional)</p>
            <div className="onb-id-list" role="radiogroup" aria-labelledby="onb-id-second">
              <IdentityRow identity={{ id: null, name: 'No second side', phrase: 'Keep it to one' }} selected={!secondary} onPick={() => setSecondary(null)} />
              {IDENTITIES.filter(i => i.id !== primary).map(i => (
                <IdentityRow key={i.id} identity={i} selected={secondary === i.id} onPick={() => setSecondary(i.id)} />
              ))}
            </div>
          </section>
          {error && <p className="onb-field-error" role="alert">{error}</p>}
          <button type="button" className="onb-primary-btn onb-id-save" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}

function IdentityRow({ identity, selected, onPick }) {
  return (
    <button type="button" role="radio" aria-checked={selected} className={`onb-id-row${selected ? ' is-selected' : ''}`} onClick={onPick}>
      <span className="onb-id-ring" aria-hidden="true">{selected && <CheckIcon size={12} />}</span>
      <span className="onb-id-text">
        <span className="onb-id-name">{identity.name}</span>
        <span className="onb-id-phrase">{identity.phrase}</span>
      </span>
    </button>
  );
}
