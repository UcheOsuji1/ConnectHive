import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { assetUrl, useChatAssets } from './ChatAssets.jsx';

const accepted = 'image/png,image/jpeg,image/webp';

export default function ManageChatAssets({ hiveId }) {
  const { collection, reload } = useChatAssets(hiveId, true, true);
  const [kind, setKind] = useState('emoji');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [search, setSearch] = useState('');
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const path = '/api/hives/' + hiveId + '/chat-assets';
  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function change(action) {
    setBusy(true);
    setFeedback('');
    try {
      await action();
      reload();
      setFeedback('Hive collection updated.');
    } catch (error) { setFeedback(error.message); }
    finally { setBusy(false); }
  }

  const all = collection?.assets.filter(asset => asset.kind === kind) ?? [];
  return <section id="chat-assets" className="hw-settings-shell hc-custom-settings" aria-label="Custom Hive emojis and stickers">
    <h3>Hive emojis and stickers</h3>
    <label>Collection <select value={kind} onChange={event => { setKind(event.target.value); setEditing(null); }}>
      <option value="emoji">Emojis</option><option value="sticker">Stickers</option>
    </select></label>
    {collection && <p>{all.length} of {collection.limits[kind]} used</p>}
    <form onSubmit={event => {
      event.preventDefault();
      if (!file) return;
      const fields = new URLSearchParams({ kind, name, description });
      change(async () => {
        await api.post(path + '?' + fields, file);
        setName(''); setDescription(''); setFile(null);
      });
    }}>
      <label>Name <input required pattern="[a-z0-9][a-z0-9_-]{1,31}" value={name}
        onChange={event => setName(event.target.value)} maxLength={32} /></label>
      {kind === 'sticker' && <label>Description <input value={description} maxLength={160}
        onChange={event => setDescription(event.target.value)} /></label>}
      <label>Image <input type="file" accept={accepted} onChange={event => setFile(event.target.files[0] ?? null)} /></label>
      {preview && <img src={preview} alt="Upload preview" className={'hc-custom-' + kind} />}
      <button type="submit" disabled={busy || !file}>Upload {kind}</button>
    </form>
    <label>Search collection <input value={search} onChange={event => setSearch(event.target.value)} /></label>
    <ul>{all.filter(asset => asset.name.includes(search.toLowerCase())).map(asset => <li key={asset.asset_id}>
      <img src={assetUrl(hiveId, asset, true)} alt="" className={'hc-custom-' + kind} />
      {editing?.asset_id === asset.asset_id ? <>
        <label>Name <input value={editing.name} onChange={event => setEditing({ ...editing, name: event.target.value })} /></label>
        {kind === 'sticker' && <label>Description <input maxLength={160} value={editing.description}
          onChange={event => setEditing({ ...editing, description: event.target.value })} /></label>}
        <button type="button" disabled={busy} onClick={() => change(async () => {
          await api.patch(path + '/' + asset.asset_id, editing); setEditing(null);
        })}>Save details</button>
        <button type="button" onClick={() => setEditing(null)}>Cancel</button>
      </> : <><strong>{asset.name}</strong><button type="button" onClick={() => setEditing(asset)}>Edit details</button></>}
      <label>Replace image <input type="file" accept={accepted} disabled={busy} onChange={event => {
        const next = event.target.files[0];
        if (next) change(() => api.put(path + '/' + asset.asset_id, next));
      }} /></label>
      <button type="button" disabled={busy} onClick={() => change(() =>
        api.patch(path + '/' + asset.asset_id, { ...asset, enabled: !asset.enabled }))}>{asset.enabled ? 'Disable' : 'Enable'}</button>
      <button type="button" disabled={busy} onClick={() => {
        if (window.confirm('Remove ' + asset.name + ' from this Hive collection?')) change(() => api.delete(path + '/' + asset.asset_id));
      }}>Remove</button>
    </li>)}</ul>
    <p role="status">{feedback}</p>
  </section>;
}
