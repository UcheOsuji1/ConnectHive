import { DEDICATED_ROOM_TYPES, isDedicatedRoom } from '../../lib/liveRoomTypes.js';
import { roomDisplayName } from '../../lib/roomDisplayName.js';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useOutletContext, Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import '../../styles/hive-workspace.css';
import '../../styles/hive-manage-rooms.css';

const DEFAULT_ACCESS = { access_mode: 'all', access_member_ids: [], access_role_ids: [] };
const ACCESS_LABELS = { all: 'All active members', members: 'Selected members', roles: 'Selected roles', staff: 'Owners and admins' };

function RoomAccessFields({ access, onChange, audience, disabled = false, label }) {
  const field = access.access_mode === 'members' ? 'access_member_ids' : 'access_role_ids';
  const items = access.access_mode === 'members' ? audience.members : audience.roles;
  return <fieldset className="hmr-access" disabled={disabled}>
    <legend>Room visibility</legend>
    <label>{label}
      <select className="hw-settings-input" value={access.access_mode}
        onChange={event => onChange({ ...DEFAULT_ACCESS, access_mode: event.target.value })}>
        {Object.entries(ACCESS_LABELS).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
      </select>
    </label>
    {['members', 'roles'].includes(access.access_mode) && (
      <div className="hmr-access-options">
        {items.length === 0 && <small>No eligible choices are available.</small>}
        {items.map(item => <label key={item.id}>
          <input type="checkbox" checked={access[field].includes(item.id)} onChange={event => onChange({
            ...access, [field]: event.target.checked ? [...access[field], item.id] : access[field].filter(id => id !== item.id),
          })} /> {item.name}
        </label>)}
      </div>
    )}
    {access.access_mode !== 'all' && <small>Owners and admins retain access. Restricted conversation rooms accept private images, TXT, CSV, and PCM WAV files.</small>}
  </fieldset>;
}

export default function HiveManageRoomsPage() {
  const { hiveId, isOwner, liveEnabled } = useOutletContext();

  const [rooms, setRooms] = useState(null);
  const [error, setError] = useState(null);
  const [suggested, setSuggested] = useState([]);
  const [suggestedLabel, setSuggestedLabel] = useState(null);
  const [addingSuggested, setAddingSuggested] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newType, setNewType] = useState('text');
  const [newIcon, setNewIcon] = useState('');
  const [newSection, setNewSection] = useState('');
  const [newAccess, setNewAccess] = useState(DEFAULT_ACCESS);
  const [editAccess, setEditAccess] = useState(DEFAULT_ACCESS);
  const [audience, setAudience] = useState({ members: [], roles: [] });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editSection, setEditSection] = useState('');
  const [editBackground, setEditBackground] = useState('');
  const [editIcon, setEditIcon] = useState('');
  const [staffPostsOnly, setStaffPostsOnly] = useState(false);
  const [attachmentsDisabled, setAttachmentsDisabled] = useState(false);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const dragIdx = useRef(null);
  const [dragOver, setDragOver] = useState(null);

  const load = useCallback(() => {
    setError(null);
    api.get(`/api/hives/${hiveId}/channels?includeArchived=true`)
      .then(d => setRooms(d.channels ?? []))
      .catch(e => setError(e?.data?.error ?? 'Could not load rooms.'));
  }, [hiveId]);

  const loadSuggested = useCallback(() => {
    api.get(`/api/hives/${hiveId}/channels/suggested`)
      .then(d => { setSuggested(d.suggested ?? []); setSuggestedLabel(d.label ?? null); })
      .catch(() => {});
  }, [hiveId]);

  useEffect(() => { load(); loadSuggested(); }, [load, loadSuggested]);
  useEffect(() => {
    if (!isOwner) return;
    let active = true;
    Promise.all([api.get(`/api/hives/${hiveId}/members`), api.get(`/api/hives/${hiveId}/collab`)])
      .then(([members, collab]) => { if (active) setAudience({
        members: (members.members ?? []).map(member => ({ id: member.user_id, name: member.full_name || 'Hive member' })),
        roles: (collab.roles ?? []).map(role => ({ id: role.role_id, name: role.title })),
      }); }).catch(() => {});
    return () => { active = false; };
  }, [hiveId, isOwner]);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  function flash(msg) {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2500);
  }

  if (!isOwner) {
    return (
      <div className="hmr-wrap">
        <h2 className="hw-overview-title">Rooms</h2>
        <p className="hw-overview-sub">Only owners and admins can view this.</p>
        <Link to={`/hive/${hiveId}`} className="hw-action-link">← Back to Hive</Link>
      </div>
    );
  }

  const live = (rooms ?? []).filter(r => !r.archived_at);
  const archived = (rooms ?? []).filter(r => r.archived_at);

  async function handleAddSuggested() {
    setAddingSuggested(true);
    try {
      const d = await api.post(`/api/hives/${hiveId}/channels/suggested`, {});
      setRooms(d.channels ?? []);
      setSuggested([]);
      flash(`Added ${d.added.length} room${d.added.length === 1 ? '' : 's'}.`);
    } catch (e) {
      flash(e?.data?.error ?? 'Could not add suggested rooms.');
    } finally {
      setAddingSuggested(false);
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return setCreateError('Room name is required.');
    setCreating(true);
    setCreateError(null);
    try {
      await api.post(`/api/hives/${hiveId}/channels`, {
        name, description: newDesc.trim() || null, channel_type: newType,
        icon: newIcon.trim() || null, room_section: newSection.trim() || null, ...newAccess,
      });
      setNewName(''); setNewDesc(''); setNewType('text'); setNewIcon(''); setNewSection(''); setNewAccess(DEFAULT_ACCESS);
      load();
      flash(`${name} created.`);
    } catch (e) {
      setCreateError(e?.data?.error ?? 'Could not create the room.');
    } finally {
      setCreating(false);
    }
  }

  function startEdit(r) {
    setEditingId(r.channel_id);
    setEditName(r.name);
    setEditDesc(r.description ?? '');
    setEditSection(r.room_section ?? '');
    setEditBackground(r.background_preset ?? '');
    setEditIcon(r.icon ?? '');
    setStaffPostsOnly(r.staff_posts_only === true);
    setAttachmentsDisabled(r.attachments_disabled === true);
    setEditAccess({
      access_mode: r.access_mode ?? 'all', access_member_ids: r.access_member_ids ?? [], access_role_ids: r.access_role_ids ?? [],
    });
  }

  async function saveEdit(room) {
    if (room.access_mode === 'all' && editAccess.access_mode !== 'all' &&
        !window.confirm('Only rooms without public message history can become restricted. Previous disclosures cannot be recalled. You can also create a new restricted room. Continue?')) return;
    try {
      await api.patch(`/api/hives/${hiveId}/channels/${room.channel_id}`, {
        name: editName.trim(), description: editDesc.trim() || null, room_section: editSection.trim() || null,
        background_preset: editBackground || null, icon: editIcon.trim() || null,
        ...(!isDedicatedRoom(room) && { staff_posts_only: staffPostsOnly, attachments_disabled: attachmentsDisabled }),
        ...editAccess,
      });
      setEditingId(null);
      load();
      flash('Room updated.');
    } catch (e) {
      flash(e?.data?.error ?? 'Could not update the room.');
    }
  }

  async function handleArchive(r) {
    try {
      await api.delete(`/api/hives/${hiveId}/channels/${r.channel_id}`);
      load();
      flash(`${roomDisplayName(r)} archived.`);
    } catch (e) {
      flash(e?.data?.error ?? 'Could not archive that room.');
    }
  }

  async function handleRestore(r) {
    try {
      await api.post(`/api/hives/${hiveId}/channels/${r.channel_id}/restore`, {});
      load();
      flash(`${roomDisplayName(r)} restored.`);
    } catch (e) {
      flash(e?.data?.error ?? 'Could not restore that room.');
    }
  }

  async function reorder(nextOrderIds) {
    try {
      const d = await api.post(`/api/hives/${hiveId}/channels/reorder`, { order: nextOrderIds });
      setRooms(prev => [...d.channels, ...prev.filter(r => r.archived_at)]);
    } catch {
      load();
    }
  }

  function move(idx, delta) {
    const to = idx + delta;
    if (to < 0 || to >= live.length) return;
    const next = [...live];
    [next[idx], next[to]] = [next[to], next[idx]];
    reorder(next.map(r => r.channel_id));
  }

  function onDrop(idx) {
    if (dragIdx.current === null || dragIdx.current === idx) { setDragOver(null); return; }
    const next = [...live];
    const [moved] = next.splice(dragIdx.current, 1);
    next.splice(idx, 0, moved);
    dragIdx.current = null;
    setDragOver(null);
    reorder(next.map(r => r.channel_id));
  }

  return (
    <div className="hmr-wrap">
      <div className="hw-overview-header">
        <h2 className="hw-overview-title">Rooms</h2>
        <p className="hw-overview-sub">Create, rename, reorder and archive the rooms members chat in.</p>
      </div>

      {toast && <div className="hw-settings-success" role="status">{toast}</div>}

      {suggested.length > 0 && (
        <div className="hmr-suggest-card">
          <div>
            <div className="hw-card-label">{suggestedLabel ? `Add suggested rooms for ${suggestedLabel}` : 'Suggested rooms'}</div>
            <p className="hw-overview-sub" style={{ margin: '4px 0 0' }}>
              {suggested.map(s => `#${s}`).join(', ')}
            </p>
          </div>
          <button type="button" className="hw-settings-save-btn" onClick={handleAddSuggested} disabled={addingSuggested}>
            {addingSuggested ? 'Adding…' : 'Add suggested rooms'}
          </button>
        </div>
      )}

      {error && (
        <div className="hmv-error">
          {error} <button type="button" className="hw-action-link" onClick={load}>Retry</button>
        </div>
      )}

      {rooms === null && !error ? (
        <div className="hw-feed-skel">
          {[1, 2, 3].map(i => <div key={i} className="hw-skel-card" style={{ height: 56 }} />)}
        </div>
      ) : (
        <div className="hmr-list">
          {live.map((r, idx) => (
            <div key={r.channel_id}
                 className={['hmr-row', dragOver === idx ? 'hmr-row--over' : ''].filter(Boolean).join(' ')}
                 draggable
                 onDragStart={() => { dragIdx.current = idx; }}
                 onDragOver={e => { e.preventDefault(); setDragOver(idx); }}
                 onDragLeave={() => setDragOver(o => (o === idx ? null : o))}
                 onDrop={() => onDrop(idx)}
                 onDragEnd={() => { dragIdx.current = null; setDragOver(null); }}>
              <span className="hmr-drag" aria-hidden="true">⠿</span>
              <div className="hmr-move-btns">
                <button type="button" className="hmr-move-btn" disabled={idx === 0}
                        aria-label={`Move ${roomDisplayName(r)} up`} onClick={() => move(idx, -1)}>↑</button>
                <button type="button" className="hmr-move-btn" disabled={idx === live.length - 1}
                        aria-label={`Move ${roomDisplayName(r)} down`} onClick={() => move(idx, 1)}>↓</button>
              </div>

              {editingId === r.channel_id ? (
                <div className="hmr-edit-form">
                  <input className="hw-settings-input" value={editName} onChange={e => setEditName(e.target.value)}
                         maxLength={32} aria-label="Room name" />
                  <input className="hw-settings-input" value={editDesc} onChange={e => setEditDesc(e.target.value)}
                         maxLength={500} placeholder="Description (optional)" aria-label="Room description" />
                  <input className="hw-settings-input" value={editSection} onChange={e => setEditSection(e.target.value)}
                         placeholder="Section (optional)" aria-label="Room section" maxLength={36} />
                  <input className="hw-settings-input" value={editIcon} onChange={e => setEditIcon(e.target.value)}
                         placeholder="Icon or emoji (optional)" aria-label="Room icon" maxLength={16} />
                  <select className="hw-settings-input" value={editBackground} onChange={e => setEditBackground(e.target.value)} aria-label="Room background">
                    <option value="">Inherit Hive background</option>
                    <option value="classic">Classic</option><option value="gold-glow">Gold glow</option><option value="noir">Noir</option>
                  </select>
                  <RoomAccessFields access={editAccess} onChange={setEditAccess} audience={audience}
                    disabled={r.is_default} label="Existing room access" />
                  <div className="hmr-edit-actions">
                    <button type="button" className="hw-leave-cancel-btn" onClick={() => setEditingId(null)}>Cancel</button>
                    {!isDedicatedRoom(r) && <>
                    <label><input type="checkbox" checked={r.channel_type === 'announcement' || staffPostsOnly}
                      disabled={r.channel_type === 'announcement'} onChange={event => setStaffPostsOnly(event.target.checked)} />
                      Only owners and admins can post
                    </label>
                    <label><input type="checkbox" checked={attachmentsDisabled}
                      onChange={event => setAttachmentsDisabled(event.target.checked)} /> Turn off attachments
                    </label>
                    </>}
                    <button type="button" className="hw-settings-save-btn" onClick={() => saveEdit(r)}>Save</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="hmr-identity">
                    <span className="hmr-name">{roomDisplayName(r)}{r.is_default && <span className="hmr-default-tag">default</span>}</span>
                    <small>{isDedicatedRoom(r) && DEDICATED_ROOM_TYPES.find(type => type.value === r.channel_type).label + ' / '}
                      {ACCESS_LABELS[r.access_mode ?? 'all']}</small>
                    {r.description && <span className="hmr-desc">{r.description}</span>}
                  </div>
                  <div className="hmr-actions">
                    <button type="button" className="hw-leave-cancel-btn" onClick={() => startEdit(r)}>Edit</button>
                    {!r.is_default && (
                      <button type="button" className="hw-settings-danger-btn" onClick={() => handleArchive(r)}>Archive</button>
                    )}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      <form className="hmr-create-form" onSubmit={handleCreate}>
        <div className="hw-card-label">Create a room</div>
        {liveEnabled && <label>Room type <select className="hw-settings-input" value={newType} onChange={e => setNewType(e.target.value)}>
          <option value="text">Conversation</option>
          {DEDICATED_ROOM_TYPES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select></label>}
        {liveEnabled && isDedicatedRoom({ channel_type: newType }) && <div className="hmr-create-row">
          <input className="hw-settings-input" value={newIcon} onChange={e => setNewIcon(e.target.value)}
            maxLength={8} placeholder="Default media icon" aria-label="New room icon" />
          <input className="hw-settings-input" value={newSection} onChange={e => setNewSection(e.target.value)}
            maxLength={36} list="hmr-room-sections" placeholder="Live Rooms" aria-label="New room section" />
          <datalist id="hmr-room-sections">
            {[...new Set(live.map(room => room.room_section).filter(Boolean))].map(section => <option key={section} value={section} />)}
          </datalist>
        </div>}
        <div className="hmr-create-row">
          <input className="hw-settings-input" value={newName} onChange={e => setNewName(e.target.value)}
                 placeholder="room-name" maxLength={32} aria-label="New room name" />
          <input className="hw-settings-input" value={newDesc} onChange={e => setNewDesc(e.target.value)}
                 placeholder="Description (optional)" maxLength={500} aria-label="New room description" />
          <button type="submit" className="hw-settings-save-btn" disabled={creating}>
            {creating ? 'Creating…' : 'Create'}
          </button>
        </div>
        <RoomAccessFields access={newAccess} onChange={setNewAccess} audience={audience} label="New room access" />
        {createError && <div className="hw-settings-error">{createError}</div>}
      </form>

      {archived.length > 0 && (
        <div className="hmr-archived">
          <div className="hw-card-label">Archived rooms</div>
          <div className="hmr-list">
            {archived.map(r => (
              <div key={r.channel_id} className="hmr-row hmr-row--archived">
                <div className="hmr-identity">
                  <span className="hmr-name">{roomDisplayName(r)}</span>
                </div>
                <div className="hmr-actions">
                  <button type="button" className="hw-leave-cancel-btn" onClick={() => handleRestore(r)}>Restore</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
