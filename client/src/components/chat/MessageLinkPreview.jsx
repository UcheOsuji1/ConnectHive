import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { socket } from '../../lib/socket.js';

const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const resources = [
  ['/events/', '/plans/', 'Plan', data => data.plan, 'headline'],
  ['/tools/docs/', '/tools/docs/docs/', 'Hive document', data => data.doc, 'title'],
  ['/tools/find_time/', '/tools/find_time/polls/', 'Availability poll', data => data.poll, 'question'],
  ['/tools/split_costs/', '/tools/split_costs/groups', 'Split costs', (data, id) =>
    data.groups?.find(item => item.group_id === id), 'title', true, true],
  ['/tools/goals/', '/tools/goals/goals', 'Goal', (data, id) => data.goals?.find(item => item.goal_id === id), 'title', true],
  ['/tools/ideas/', '/tools/ideas/ideas', 'Idea', (data, id) =>
    [...(data.ideas ?? []), ...(data.done ?? [])].find(item => item.idea_id === id), 'title', true],
  ['/tools/signups/', '/tools/signups/lists/', 'Sign-up list', data => data.list, 'title'],
];

function messageLink(text) {
  const value = text?.match(/https?:\/\/[^\s<>"']{1,1000}|(?:^|\s)(\/hive\/[^\s<>"']{1,220})/i);
  if (!value) return null;
  try {
    const url = new URL((value[1] ?? value[0]).replace(/[.,;!?)]*$/, ''), window.location.origin);
    if (url.origin === window.location.origin) {
      for (const [page, apiPath, type, item, field, useList, deepLink] of resources) {
        const anchor = url.pathname + '/' + url.hash.slice(1);
        const pattern = new RegExp('^/hive/(' + uuid + ')' + page + '(' + uuid + ')/?$', 'i');
        const hashMatch = url.hash && useList && !deepLink ? pattern.exec(anchor) : null;
        const match = hashMatch || pattern.exec(url.pathname);
        if (match) return {
          path: hashMatch ? url.pathname + url.hash : useList && !deepLink ? url.pathname.slice(0, url.pathname.lastIndexOf(match[2]) - 1) : url.pathname,
          endpoint: '/api/hives/' + match[1] + apiPath + (useList ? '' : match[2]),
          type, item, field, id: match[2].toLowerCase(),
        };
      }
      return null;
    }
    return { path: url.href };
  } catch { return null; }
}

export default function MessageLinkPreview({ message }) {
  const target = messageLink(message.message_text);
  const previewPath = message.hive_id
    ? '/api/hives/' + message.hive_id + '/messages/' + message.message_id + '/link-preview'
    : '/api/dm/conversations/' + message.conversation_id + '/messages/' + message.message_id + '/link-preview';
  const [status, setStatus] = useState(null);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const clear = () => setShow(false);
    socket.on('hive_access_revoked', clear);
    socket.on('room_access_changed', clear);
    return () => {
      socket.off('hive_access_revoked', clear);
      socket.off('room_access_changed', clear);
    };
  }, []);

  useEffect(() => {
    if (!show || !target) return;
    let active = true;
    setStatus('loading');
    const read = target.endpoint
      ? api.get(target.endpoint).then(data => {
        const resource = target.item(data, target.id);
        const title = resource?.[target.field];
        return title && !resource.archived_at ? { title, label: target.type, url: target.path } : null;
      })
      : api.get(previewPath)
        .then(data => data.preview && { ...data.preview, label: data.preview.domain });
    read.then(data => { if (active) setStatus(data ?? 'unavailable'); })
      .catch(() => { if (active) setStatus('unavailable'); });
    return () => { active = false; };
  }, [show, target?.path, target?.id, previewPath]);

  if (!target) return null;
  if (!show) return <button type="button" className="hc-link-preview-toggle" onClick={() => { setStatus('loading'); setShow(true); }}>
    {target.type ? 'Preview ' + target.type.toLowerCase() : 'Preview external link'}
  </button>;
  return <aside className="hc-link-preview" aria-label="Link preview">
    <button type="button" className="hc-link-preview-toggle" onClick={() => setShow(false)}>Hide preview</button>
    {status === 'loading' && <span role="status">Loading preview</span>}
    {status === 'unavailable' && <span role="status">Preview unavailable</span>}
    {status && typeof status === 'object' && <>
      <small>{status.label}</small>
      <a href={status.url} target="_blank" rel="noopener noreferrer">{status.title}</a>
      {status.thumbnail && <img src={status.thumbnail} alt="" className="hc-link-thumbnail" />}
      {status.description && <p>{status.description}</p>}
    </>}
  </aside>;
}
