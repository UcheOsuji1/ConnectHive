import ResourceActions from './ResourceActions.jsx';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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

function parseLink(source) {
  try {
    const url = new URL(source, window.location.origin);
    if (url.origin !== window.location.origin) return url.protocol.startsWith('http') ? { path: url.href } : null;
    if (url.username || url.password) return null;
    for (const [page, type, kind, event, useAnchor] of resources) {
      const path = url.pathname.replace(/\/$/, '');
      const pattern = new RegExp('^/hive/(' + uuid + ')' + page + '(' + uuid + ')$', 'i');
      const match = pattern.exec(path) || pattern.exec(path + '/' + url.hash.slice(1));
      if (!match) continue;
      const href = useAnchor ? path.split(page)[0] + page.slice(0, -1) + '#' + match[2] : path + url.hash;
      return { path: path + url.hash, href, source, type, kind, event,
        hiveId: match[1].toLowerCase(), id: match[2].toLowerCase() };
    }
  } catch { /* Malformed text stays in the message. */ }
  return null;
}

function messageLinks(text) {
  return Array.from((text ?? '').matchAll(/https?:\/\/[^\s<>"'\x60]{1,1000}|(?<![\w/])\/hive\/[^\s<>"'\x60]{1,220}/gi),
    match => {
      const link = parseLink(match[0].replace(/[.,;!?)*~_\]]+$/, ''));
      return link && { ...link, index: match.index };
    });
}

export function compactResourceText(text) {
  return messageLinks(text).filter(link => link?.kind).reverse().reduce(
    (body, { index, source, type }) => body.slice(0, index) + type + body.slice(index + source.length), text);
}

export function compactResourceHtml(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.parentElement?.closest('code, pre')) node.data = compactResourceText(node.data);
  }
  return template.innerHTML;
}

export default function MessageLinkPreview({ message }) {
  const links = messageLinks(message.message_text);
  const internal = new Map(links.filter(link => link?.kind).map(link => [link.href, link]));
  const targets = [...internal.values()];
  // The existing external endpoint authorizes and fetches only the first link.
  if (links[0] && !links[0].kind) targets.push(links[0]);
  return targets.map(target => <ResourcePreview key={target.href ?? target.path} message={message} target={target} />);
}

function ResourcePreview({ message, target }) {
  const previewPath = message.hive_id
    ? '/api/hives/' + message.hive_id + '/messages/' + message.message_id + '/link-preview'
    : '/api/dm/conversations/' + message.conversation_id + '/messages/' + message.message_id + '/link-preview';
  const [status, setStatus] = useState(null);
  const [copyStatus, setCopyStatus] = useState('');
  const [show, setShow] = useState(false);
  const [revision, setRevision] = useState(0);
  const toggleRef = useRef(null);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    toggleRef.current?.focus({ preventScroll: true });
  }, [show]);
  const resourcePath = previewPath.replace('/link-preview', '/resource') + '?' +
    new URLSearchParams({ path: target?.path ?? '' });
  useEffect(() => {
    if (!show || !target?.event) return;
    const reload = update => {
      const resourceId = update?.post_id ?? update?.poll_id ?? update?.list_id ??
        update?.goal_id ?? update?.idea_id ?? update?.doc_id ?? update?.group_id;
      if (!update || (update.hive_id === target.hiveId && (!resourceId || resourceId === target.id))) {
        setStatus('loading');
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
    const clear = () => { setStatus(null); setShow(false); setCopyStatus(''); };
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
      .catch(error => { if (active) setStatus(!error.status || error.status >= 500 ? 'error' : 'unavailable'); });
    return () => { active = false; };
  }, [show, target?.path, previewPath, revision]);

  if (!target) return null;
  if (!show) return <button type="button" className="hc-link-preview-toggle" data-resource-kind={target.kind} ref={toggleRef} onClick={() => {
    restoreFocus.current = true;
    setStatus('loading');
    setCopyStatus('');
    setShow(true);
  }}>
    {target.type ? 'Preview ' + target.type.toLowerCase() : 'Preview external link'}
  </button>;
  return <aside className="hc-link-preview" data-resource-kind={target.kind} aria-label="Link preview">
    <button type="button" className="hc-link-preview-toggle" ref={toggleRef} onClick={() => {
      restoreFocus.current = true;
      setShow(false);
    }}>Hide preview</button>
    {status === 'loading' && <span role="status">Loading preview</span>}
    {status === 'error' && <div><span role="status">Preview could not load.</span> <button type="button" onClick={() => {
      toggleRef.current?.focus({ preventScroll: true });
      setStatus('loading');
      setRevision(value => value + 1);
    }}>Retry preview</button></div>}
    {status === 'unavailable' && <span role="status">Preview unavailable</span>}
    {status && typeof status === 'object' && <>
      <small>{status.challenge ? 'Challenge' : status.label}</small>
      <a href={status.url} target="_blank" rel="noopener noreferrer">{status.title}</a>
      {status.thumbnail && <img src={status.thumbnail} alt="" className="hc-link-thumbnail" />}
      {status.description && <p>{status.description}</p>}
      {target.kind && <div className="hc-resource-links">
        <button type="button" onClick={async () => {
          try {
            await navigator.clipboard.writeText(new URL(status.url, window.location.origin).href);
            setCopyStatus('Link copied');
          } catch {
            setCopyStatus('Could not copy link');
          }
        }}>Copy link</button>
        <span role="status">{copyStatus}</span>
      </div>}
      {target.kind && <ResourceActions kind={target.kind} card={status} path={resourcePath}
        onSaved={() => setRevision(value => value + 1)} />}
    </>}
  </aside>;
}
