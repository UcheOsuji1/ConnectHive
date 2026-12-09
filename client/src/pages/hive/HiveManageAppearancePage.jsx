import ManageChatAssets from '../../components/chat/ManageChatAssets.jsx';
import { useEffect, useState } from 'react';
import { useOutletContext, Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { CHAT_APPEARANCE_DEFAULTS, chatAppearanceAttributes } from '../../components/chat/chatAppearance.js';
import { useChatWallpaper } from '../../components/chat/useChatWallpaper.js';
import '../../styles/hive-workspace.css';
import '../../styles/hive-chat-redesign.css';

const chatBackgrounds = { classic: 'Classic', 'gold-glow': 'Gold glow', noir: 'Noir' };

// Cover, logo, tagline and pinned goal (spec §10) — the same fields the
// identity rail and Settings already edit separately, gathered in one place.
export default function HiveManageAppearancePage() {
  const {
    hive, hiveId, isOwner, refreshHive,
    onEditCover, onEditLogo, uploading, uploadError,
  } = useOutletContext();

  const [tagline, setTagline] = useState(hive.tagline ?? '');
  const [pinnedGoal, setPinnedGoal] = useState(hive.pinned_goal ?? '');
  const [chatBackground, setChatBackground] = useState(hive.chat_background ?? 'classic');
  const [appearance, setAppearance] = useState({ ...CHAT_APPEARANCE_DEFAULTS, ...hive.chat_appearance });
  const [previewTheme, setPreviewTheme] = useState('light');
  const changeAppearance = (key, value) => setAppearance(previous => ({ ...previous, [key]: value }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);
  const [imageFile, setImageFile] = useState(null);
  const [localPreview, setLocalPreview] = useState(null);
  const [wallpaperBusy, setWallpaperBusy] = useState(false);
  const [wallpaperError, setWallpaperError] = useState(null);
  const [resetWallpaper, setResetWallpaper] = useState(false);
  const { wallpaper, path: wallpaperPath, reload: reloadWallpaper } = useChatWallpaper(hiveId, isOwner);
  useEffect(() => {
    if (!imageFile) {
      setLocalPreview(null);
      return;
    }
    const url = URL.createObjectURL(imageFile);
    setLocalPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  if (!isOwner) {
    return (
      <div className="hw-settings">
        <div className="hw-overview-header">
          <h2 className="hw-overview-title">Appearance</h2>
          <p className="hw-overview-sub">Only owners and admins can view this.</p>
        </div>
        <Link to={`/hive/${hiveId}`} className="hw-action-link">← Back to Hive</Link>
      </div>
    );
  }

  async function handleSave(e) {
    e.preventDefault();
    const t = tagline.trim();
    if (t && (t.length < 1 || t.length > 90)) return setError('Tagline must be 1–90 characters.');
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      const result = await api.patch(`/api/hives/${hiveId}`, {
        tagline: t || null,
        pinned_goal: pinnedGoal.trim() || null,
        chat_background: chatBackground,
        chat_appearance: appearance,
        remove_chat_wallpaper: resetWallpaper,
      });
      refreshHive(result.hive);
      if (resetWallpaper) {
        await reloadWallpaper();
        setResetWallpaper(false);
      }
      setSuccess(true);
      setTimeout(() => setSuccess(false), 4000);
    } catch (err) {
      setError(err.data?.error ?? 'Save failed. Try again.');
    } finally {
      setSaving(false);
    }
  }

  async function changeWallpaper(remove) {
    setWallpaperBusy(true);
    setWallpaperError(null);
    try {
      if (remove) await api.delete(wallpaperPath);
      else await api.put(wallpaperPath, imageFile);
      setResetWallpaper(false);
      setImageFile(null);
      await reloadWallpaper();
    } catch (error) {
      setWallpaperError(error.message);
    } finally {
      setWallpaperBusy(false);
    }
  }

  return (
    <div className="hw-settings hc-appearance-editor">
      <div className="hw-overview-header">
        <h2 className="hw-overview-title">Appearance</h2>
        <p className="hw-overview-sub">Manage your Hive identity and default chat appearance.</p>
      </div>

      <div className="hw-settings-card">
        <div className="hw-card-label">Cover Image</div>
        <div style={{
          height: 140, borderRadius: 10, backgroundSize: 'cover', backgroundPosition: 'center',
          // dm-fixed: photo-placeholder background behind the cover image, same fixed
          // dark-photo-placeholder family (#2d2415/#1e1b18/#3a2a10/#241a08/#17120a) used
          // elsewhere for cover/logo placeholders — stays fixed regardless of theme.
          backgroundColor: '#241a08',
          backgroundImage: hive.banner_url ? `url(${hive.banner_url})` : undefined,
          display: 'flex', alignItems: 'flex-end', padding: 10,
        }}>
          <button type="button" className="hw-leave-cancel-btn" onClick={onEditCover} disabled={uploading !== null}>
            {uploading === 'banner' ? 'Uploading…' : 'Change cover'}
          </button>
        </div>

        <div className="hw-card-label" style={{ marginTop: 14 }}>Logo</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{
            width: 56, height: 56, borderRadius: 14, backgroundSize: 'cover', backgroundPosition: 'center',
            // dm-fixed: photo-placeholder background behind the logo image, same fixed family as above.
            backgroundColor: '#241a08', flexShrink: 0,
            backgroundImage: hive.logo_url ? `url(${hive.logo_url})` : undefined,
          }} />
          <button type="button" className="hw-leave-cancel-btn" onClick={onEditLogo} disabled={uploading !== null}>
            {uploading === 'logo' ? 'Uploading…' : 'Change logo'}
          </button>
        </div>
        {uploadError && <div className="hw-settings-error">{uploadError}</div>}
      </div>

      <form className="hw-settings-form" onSubmit={handleSave}>
        <div className="hw-settings-card hc-appearance-layout">
          <div className="hw-settings-field">
            <label className="hw-settings-label" htmlFor="hive-chat-background">Chat background</label>
            <select id="hive-chat-background" className="hw-settings-input" value={chatBackground}
              onChange={event => setChatBackground(event.target.value)}>
              {Object.entries(chatBackgrounds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <label className="hw-settings-label" htmlFor="hive-chat-pattern">Pattern</label>
            <select id="hive-chat-pattern" className="hw-settings-input" value={appearance.pattern}
              onChange={event => changeAppearance('pattern', event.target.value)}>
              <option value="none">None</option><option value="honeycomb">Honeycomb</option>
            </select>
            <p className="hw-settings-hint">Individual rooms can choose their own background preset in Rooms.</p>
            <label className="hw-settings-label" htmlFor="hive-chat-wallpaper">Chat wallpaper</label>
            <input id="hive-chat-wallpaper" type="file" accept="image/jpeg,image/png,image/webp"
              disabled={saving || wallpaperBusy} onChange={event => {
                const file = event.target.files[0];
                event.target.value = '';
                if (!file) return;
                if (file.size > 2 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
                  setWallpaperError('Choose a JPEG, PNG, or WebP up to 2 MiB.');
                  return;
                }
                setWallpaperError(null);
                setResetWallpaper(false);
                setImageFile(file);
              }} />
            <div className="hc-wallpaper-actions">
              <button type="button" className="hw-leave-cancel-btn" disabled={!imageFile || wallpaperBusy || saving}
                onClick={() => changeWallpaper(false)}>Save wallpaper</button>
              {imageFile && <button type="button" className="hw-leave-cancel-btn" disabled={wallpaperBusy}
                onClick={() => setImageFile(null)}>Cancel selection</button>}
              {wallpaper && <button type="button" className="hw-leave-cancel-btn" disabled={wallpaperBusy || saving}
                onClick={() => changeWallpaper(true)}>Remove wallpaper</button>}
            </div>
            {imageFile && <div className="hw-settings-hint" role="status">Selected {imageFile.name}</div>}
            {resetWallpaper && wallpaper && <div className="hw-settings-hint" role="status">Saving the reset will remove the wallpaper.</div>}
            {wallpaperError && <div className="hw-settings-error" role="alert">{wallpaperError}</div>}
            <label className="hw-settings-label" htmlFor="hive-chat-accent">Chat accent</label>
            <input id="hive-chat-accent" type="color" value={appearance.accent}
              onChange={event => changeAppearance('accent', event.target.value)} />
            {[
              ['opacity', 'Background opacity', 0, 100, '%'],
              ['blur', 'Background blur', 0, 16, 'px'],
              ['scale', 'Background scaling', 100, 200, '%'],
            ].map(([key, label, min, max, unit]) => (
              <div key={key} className="hw-settings-label hc-appearance-range">
                <label htmlFor={`hive-chat-${key}`}>{label}</label>
                <output aria-hidden="true">{appearance[key]}{unit}</output>
                <input id={`hive-chat-${key}`} type="range" min={min} max={max} value={appearance[key]}
                  onChange={event => changeAppearance(key, event.target.valueAsNumber)} />
              </div>
            ))}
            <label className="hw-settings-label" htmlFor="hive-chat-position">Background positioning</label>
            <select id="hive-chat-position" className="hw-settings-input" value={appearance.position}
              onChange={event => changeAppearance('position', event.target.value)}>
              <option value="top">Top</option><option value="center">Center</option><option value="bottom">Bottom</option>
            </select>
            <label className="hw-settings-label" htmlFor="hive-chat-banner">Chat welcome banner</label>
            <input id="hive-chat-banner" className="hw-settings-input" maxLength={140} value={appearance.banner}
              onChange={event => changeAppearance('banner', event.target.value)} />
          </div>
          <div className="hw-settings-field hc-appearance-preview-panel">
            <label className="hw-settings-label" htmlFor="hive-chat-preview-theme">Preview theme</label>
            <select id="hive-chat-preview-theme" className="hw-settings-input" value={previewTheme}
              onChange={event => setPreviewTheme(event.target.value)}>
              <option value="light">Light</option><option value="dark">Dark</option>
            </select>
            <section aria-label="Chat appearance preview" className="hc-background-preview hc-appearance-surface"
              data-preview-theme={previewTheme}
              {...chatAppearanceAttributes(appearance, chatBackground, resetWallpaper ? null : localPreview ?? wallpaper)}>
              <div className="hc-appearance-banner">{appearance.banner || 'General'}</div>
              <p><strong>Alex</strong><br />Welcome to {hive.hive_name}!</p>
            </section>
            <button type="button" className="hw-leave-cancel-btn" disabled={saving || wallpaperBusy} onClick={() => {
              setChatBackground('classic');
              setAppearance({ ...CHAT_APPEARANCE_DEFAULTS });
              setImageFile(null);
              setResetWallpaper(true);
            }}>Reset chat appearance</button>
          </div>
        </div>
        <div className="hw-settings-card">
          <div className="hw-settings-field">
            <div className="hw-settings-field-head">
              <label className="hw-settings-label" htmlFor="hive-appearance-tagline">Tagline</label>
              <span className={['hw-settings-charcount', tagline.length > 90 ? 'hw-settings-charcount--over' : ''].filter(Boolean).join(' ')}>
                {tagline.length}/90
              </span>
            </div>
            <div className="hw-settings-hint">One line under your Hive's name</div>
            <input id="hive-appearance-tagline" type="text" className="hw-settings-input" value={tagline} maxLength={90}
                   onChange={e => setTagline(e.target.value)} placeholder="A short line that captures your Hive" />
          </div>

          <div className="hw-settings-field">
            <label className="hw-settings-label" htmlFor="hive-appearance-goal">Pinned Goal</label>
            <div className="hw-settings-hint">Shown on Hive Home</div>
            <textarea id="hive-appearance-goal" className="hw-settings-textarea" rows={2} value={pinnedGoal}
                      onChange={e => setPinnedGoal(e.target.value)}
                      placeholder="What is this Hive working toward?" />
          </div>
        </div>

        <div className="hw-settings-footer">
          {error && <div className="hw-settings-error">{error}</div>}
          {success && <div className="hw-settings-success">Changes saved.</div>}
          <button type="button" className="hw-leave-cancel-btn" disabled={saving} onClick={() => {
            setChatBackground(hive.chat_background ?? 'classic');
            setAppearance({ ...CHAT_APPEARANCE_DEFAULTS, ...hive.chat_appearance });
            setTagline(hive.tagline ?? '');
            setPinnedGoal(hive.pinned_goal ?? '');
            setImageFile(null);
            setResetWallpaper(false);
            setError(null);
            setSuccess(false);
          }}>Cancel edits</button>
          <button type="submit" className="hw-settings-save-btn" disabled={saving || wallpaperBusy}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
      <ManageChatAssets hiveId={hiveId} />
    </div>
  );
}
