// Prompt 125 — the "@" and "#" picker, shared by the composer and the edit box.
// Reuses the existing .hc-mention-menu / .hc-mention-item styles. Keyboard
// handling stays with the text box (it owns focus); this renders the listbox
// and keeps focus in the text box on mouse and touch.
import { useEffect, useRef } from 'react';
import Avatar from '../Avatar.jsx';
import { groupKey } from '../../lib/chatMentions.js';

const GROUP_ICONS = { everyone: '📣', here: '🟢', admins: '🛡', role: '🏷' };

// Items for one trigger. members: the Hive's members; options: the server's
// mention-options for this room (null while loading); rooms: rooms the viewer
// can see; restricted: the room isn't open to the whole Hive.
export function mentionMenuItems({ trigger, members, options, rooms, userId, restricted, matchesQuery }) {
  if (!trigger) return [];
  if (trigger.kind === '#') {
    return [...(rooms?.values() ?? [])]
      .filter(room => matchesQuery(room.name, trigger.query))
      .slice(0, 8)
      .map(room => {
        const locked = room.access_mode && room.access_mode !== 'all';
        return { key: 'room:' + room.channel_id, type: 'room', room, label: '#' + room.name,
          description: locked ? 'Private room' : 'Room', icon: locked ? '🔒' : '#' };
      });
  }
  const groups = (options?.groups ?? []).filter(group => matchesQuery(group.label, trigger.query));
  const ordered = [...groups.filter(group => group.kind !== 'role'), ...groups.filter(group => group.kind === 'role')];
  // Until the room's list arrives, a restricted room offers nobody rather
  // than someone who can't see it.
  const people = (members ?? []).filter(member => member.user_id !== userId && member.full_name &&
    (options ? options.people.has(member.user_id) : !restricted) && matchesQuery(member.full_name, trigger.query));
  return [
    ...ordered.map(group => ({ key: groupKey(group), type: 'group', group, label: '@' + group.label,
      description: `${group.description} · ${group.count}`, icon: GROUP_ICONS[group.kind] })),
    ...people.slice(0, 6).map(member => ({ key: member.user_id, type: 'person', member, label: member.full_name })),
  ].slice(0, 10);
}

export default function MentionMenu({ id, kind, items, activeIndex, onHover, onPick }) {
  const list = useRef(null);
  useEffect(() => {
    list.current?.querySelector(`#${CSS.escape(`${id}-${activeIndex}`)}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [id, activeIndex]);
  if (!items.length) return null;
  return (
    <div className="hc-mention-menu" role="listbox" id={id} ref={list}
      aria-label={kind === '#' ? 'Link a room' : 'Mention someone'}>
      {items.map((item, index) => (
        <button
          key={item.key}
          id={`${id}-${index}`}
          type="button"
          role="option"
          tabIndex={-1}
          aria-selected={index === activeIndex}
          className={`hc-mention-item${index === activeIndex ? ' hc-mention-item--on' : ''}`}
          onMouseEnter={() => onHover(index)}
          // Keep focus (and the phone keyboard) in the text box.
          onMouseDown={event => event.preventDefault()}
          onClick={() => onPick(item)}
        >
          {item.type === 'person'
            ? <Avatar name={item.member.full_name} src={item.member.profile_photo_url} size={24} />
            : <span className="hc-mention-icon" aria-hidden="true">{item.icon}</span>}
          <span className="hc-mention-text">
            <span className="hc-mention-label">{item.label}</span>
            {item.description && <span className="hc-mention-desc">{item.description}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
