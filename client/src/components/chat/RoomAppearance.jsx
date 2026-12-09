import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useChatWallpaper } from './useChatWallpaper.js';
import { socket } from '../../lib/socket.js';
import { CHAT_APPEARANCE_DEFAULTS, chatAppearanceAttributes } from './chatAppearance.js';

export function useRoomAppearance(hiveId, roomId, showImage = true) {
  const path = '/api/hives/' + hiveId + '/channels/' + roomId + '/appearance';
  const [asset, setAsset] = useState(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!hiveId || !roomId) return;
    const controller = new AbortController();
    let url;
    const load = async () => {
      try {
        const settings = await api.get(path);
        if (controller.signal.aborted) return;
        const image = settings.wallpaper && showImage
          ? await api.getImage(path + '?image=1', controller.signal) : null;
        if (controller.signal.aborted) return;
        url = image?.type === 'image/webp' ? URL.createObjectURL(image) : null;
        setAsset({ path, ...settings, url });
      } catch { if (!controller.signal.aborted) setAsset(null); }
    };
    const refresh = event => {
      if (!event || (event.hive_id === hiveId && (!event.channel_id || event.channel_id === roomId))) {
        setRevision(value => value + 1);
      }
    };
    const revoke = event => {
      if (event.hive_id === hiveId && (!event.channel_id || event.channel_id === roomId)) {
        controller.abort();
        if (url) URL.revokeObjectURL(url);
        setAsset(null);
        refresh(event);
      }
    };
    socket.on('hive_room_appearance_updated', refresh);
    socket.on('room_access_changed', revoke);
    socket.on('hive_access_revoked', revoke);
    socket.on('connect', refresh);
    void load();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
      socket.off('hive_room_appearance_updated', refresh);
      socket.off('room_access_changed', revoke);
      socket.off('hive_access_revoked', revoke);
      socket.off('connect', refresh);
    };
  }, [hiveId, roomId, path, showImage, revision]);
  return {
    appearance: roomId && asset?.path === path ? { ...asset, url: showImage ? asset.url : null } : null,
    path,
    reload: () => setRevision(value => value + 1),
  };
}

export default function RoomAppearance({ hiveId, room, shared }) {
  const { appearance, path, reload } = useRoomAppearance(hiveId, room.channel_id);
  const [settings, setSettings] = useState(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [remove, setRemove] = useState(false);
  const [theme, setTheme] = useState('dark');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const { wallpaper: inheritedWallpaper } = useChatWallpaper(hiveId, Boolean(appearance) && (!appearance.wallpaper || remove));
  const draft = settings ?? {
    ...(appearance?.legacy_preset && { preset: appearance.legacy_preset }),
    ...appearance?.settings,
  };
  const values = { ...CHAT_APPEARANCE_DEFAULTS, ...shared.chat_appearance, ...draft };
  const set = (key, value) => {
    const next = { ...draft };
    if (value === '') delete next[key];
    else next[key] = value;
    setSettings(next);
  };

  async function save(reset = false) {
    setSaving(true);
    setFeedback('');
    try {
      if (reset) await api.delete(path);
      else {
        if (file) await api.put(path + '?' + new URLSearchParams({ settings: JSON.stringify(draft) }), file);
        else await api.patch(path, { settings: draft, remove_wallpaper: remove });
      }
      setSettings(null);
      setFile(null);
      setRemove(false);
      reload();
      setFeedback(reset ? 'Room appearance now inherits the Hive.' : 'Room appearance saved.');
    } catch (error) { setFeedback(error.message); }
    finally { setSaving(false); }
  }

  return <details className="hc-custom-settings">
    <summary>Room appearance</summary>
    <fieldset disabled={saving || !appearance}>
      <legend>Shared room appearance</legend>
      <label>Preset <select value={draft.preset ?? ''} onChange={event => set('preset', event.target.value)}>
        <option value="">Inherit Hive preset</option>
        <option value="classic">Classic</option><option value="gold-glow">Gold glow</option><option value="noir">Noir</option>
      </select></label>
      <label>Accent <input type="color" value={values.accent} onChange={event => set('accent', event.target.value)} /></label>
      {['opacity', 'blur', 'scale'].map(key => <label key={key}>{key === 'scale' ? 'Scale' : key === 'blur' ? 'Blur' : 'Opacity'}
        <input type="range" min={key === 'scale' ? 100 : 0} max={key === 'scale' ? 200 : key === 'blur' ? 20 : 100}
          value={values[key]} onChange={event => set(key, event.target.valueAsNumber)} /></label>)}
      <label>Position <select value={values.position} onChange={event => set('position', event.target.value)}>
        {['center', 'top', 'bottom', 'left', 'right', 'center top', 'center bottom', 'left center', 'right center'].map(position =>
          <option key={position}>{position}</option>)}
      </select></label>
      <label>Room wallpaper <input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => {
        setFile(event.target.files[0] ?? null);
        setRemove(false);
      }} /></label>
      {(file || appearance?.wallpaper) && <button type="button" onClick={() => { setFile(null); setRemove(true); }}>Remove room wallpaper</button>}
      <label>Preview theme <select value={theme} onChange={event => setTheme(event.target.value)}>
        <option value="light">Light</option><option value="dark">Dark</option>
      </select></label>
      <section className="hc-background-preview hc-appearance-surface hc-custom-preview"
        aria-label="Room appearance preview" data-preview-theme={theme}
        {...chatAppearanceAttributes(values, draft.preset ?? shared.chat_background,
          remove ? inheritedWallpaper : preview ?? appearance?.url ?? inheritedWallpaper)}>
        <p>Room message preview</p>
      </section>
      <button type="button" onClick={() => save()}>Save appearance</button>
      <button type="button" onClick={() => { setSettings(null); setFile(null); setRemove(false); setFeedback(''); }}>Cancel appearance edits</button>
      <button type="button" onClick={() => {
        if (window.confirm('Reset this room to the Hive appearance?')) save(true);
      }}>Reset to Hive appearance</button>
    </fieldset>
    <p role="status">{feedback}</p>
  </details>;
}
