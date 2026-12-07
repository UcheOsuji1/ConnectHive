import ResourceActions from './ResourceActions.jsx';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { socket } from '../../lib/socket.js';

const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const resources = [
  ['/events/', 'Plan', 'plan', 'plan_rsvp_updated'],
  ['/tools/docs/', 'Hive document', 'doc', 'doc_updated'],
  ['/tools/find_time/', 'Availability poll', 'poll', 'time_poll_updated'],
  ['/tools/split_costs/', 'Split costs', 'cost', 'cost_group_updated'],
  ['/tools/goals/', 'Goal', 'goal', 'goal_updated', true],
  ['/tools/ideas/', 'Idea', 'idea', 'idea_updated', true],
  ['/tools/signups/', 'Sign-up list', 'signup', 'signup_updated'],
];

function messageLink(text) {
  const value = text?.match(/https?:\/\/[^\s<>"']{1,1000}|(?:^|\s)(\/hive\/[^\s<>"']{1,220})/i);
  if (!value) return null;
  try {
    const url = new URL((value[1] ?? value[0]).replace(/[.,;!?)]*$/, ''), window.location.origin);
    if (url.origin === window.location.origin) {
      for (const [page, type, kind, event, useAnchor] of resources) {
        const anchor = url.pathname + '/' + url.hash.slice(1);
        const pattern = new RegExp('^/hive/(' + uuid + ')' + page + '(' + uuid + ')/?$', 'i');
        const hashMatch = url.hash && useAnchor ? pattern.exec(anchor) : null;
        const match = hashMatch || pattern.exec(url.pathname);
        if (match) return {
          path: url.pathname + url.hash, href: useAnchor && !hashMatch ? url.pathname.replace(/\/$/, '').replace('/' + match[2], '#' + match[2]) : url.pathname + url.hash,
          type, kind, event, hiveId: match[1].toLowerCase(), id: match[2].toLowerCase(),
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
  const [revision, setRevision] = useState(0);
  const resourcePath = previewPath.replace('/link-preview', '/resource') + '?' +
    new URLSearchParams({ path: target?.path ?? '' });
  useEffect(() => {
    if (!show || !target?.event) return;
    const reload = update => {
      const resourceId = update?.post_id ?? update?.poll_id ?? update?.list_id ??
        update?.goal_id ?? update?.idea_id ?? update?.doc_id ?? update?.group_id;
      if (!update || (update.hive_id === target.hiveId && (!resourceId || resourceId === target.id))) {
        setRevision(value => value + 1);
      }
    };
    socket.on(target.event, reload);
    if (target.kind === 'plan') socket.on('plan_resource_updated', reload);
    socket.on('connect', reload);
    const focused = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', focused);
    return () => {
      socket.off(target.event, reload);
      if (target.kind === 'plan') socket.off('plan_resource_updated', reload);
      socket.off('connect', reload);
      document.removeEventListener('visibilitychange', focused);
    };
  }, [show, target?.event, target?.hiveId, target?.id]);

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
    const read = target.kind
      ? api.get(resourcePath).then(data => data.card && { ...data.card, label: target.type, url: target.href })
      : api.get(previewPath)
        .then(data => data.preview && { ...data.preview, label: data.preview.domain });
    read.then(data => { if (active) setStatus(data ?? 'unavailable'); })
      .catch(() => { if (active) setStatus('unavailable'); });
    return () => { active = false; };
  }, [show, target?.path, previewPath, revision]);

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
      {target.kind && <ResourceActions kind={target.kind} card={status} path={resourcePath}
        onSaved={() => setRevision(value => value + 1)} />}
    </>}
  </aside>;
}
