import { createContext, useContext, useEffect, useState } from 'react';
import { api, apiUrl } from '../../lib/api.js';
import { socket } from '../../lib/socket.js';

export const ChatAssetContext = createContext(null);
const tokenPattern = /(:hive-(?:emoji|sticker)-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}:)/gi;
export const assetToken = asset => ':hive-' + asset.kind + '-' + asset.asset_id + ':';
export const assetUrl = (hiveId, asset, manage = false) =>
  apiUrl('/api/hives/' + hiveId + '/chat-assets/' + asset.asset_id +
    '?version=' + encodeURIComponent(asset.version ?? '') + (manage ? '&manage=1' : ''));

export function useChatAssets(hiveId, enabled, manage = false) {
  const [collection, setCollection] = useState(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled || !hiveId) return;
    let active = true;
    api.get('/api/hives/' + hiveId + '/chat-assets' + (manage ? '?manage=1' : '')).then(value => {
      if (active) setCollection({ ...value, hiveId });
    }).catch(() => { if (active) setCollection(null); });
    return () => { active = false; };
  }, [hiveId, enabled, manage, revision]);
  useEffect(() => {
    if (!enabled) return;
    const reload = data => { if (!data || data.hive_id === hiveId) setRevision(value => value + 1); };
    const revoke = data => { if (data.hive_id === hiveId) setCollection(null); };
    socket.on('hive_chat_assets_updated', reload);
    socket.on('hive_access_revoked', revoke);
    socket.on('connect', reload);
    return () => {
      socket.off('hive_chat_assets_updated', reload);
      socket.off('hive_access_revoked', revoke);
      socket.off('connect', reload);
    };
  }, [enabled, hiveId]);
  return { collection: enabled && collection?.hiveId === hiveId ? collection : null, reload: () => setRevision(value => value + 1) };
}

function visual(hiveId, asset) {
  return {
    src: assetUrl(hiveId, asset),
    alt: asset.name + ' ' + asset.kind,
    className: 'hc-custom-' + asset.kind,
  };
}
function replacement(token, collection) {
  return collection.assets.find(asset => assetToken(asset) === token.toLowerCase());
}

export function ChatAssetText({ text }) {
  const collection = useContext(ChatAssetContext);
  if (!collection || !text) return text;
  return text.split(tokenPattern).map((part, index) => {
    if (index % 2 === 0) return part;
    const asset = replacement(part, collection);
    return asset ? <img key={index} {...visual(collection.hiveId, asset)} /> : '[Unavailable Hive asset]';
  });
}

export function useFormattedChatAssets(html) {
  const collection = useContext(ChatAssetContext);
  if (!collection || !html.includes(':hive-')) return html;
  const template = document.createElement('template');
  template.innerHTML = html;
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    if (node.parentElement?.closest('code, a')) continue;
    const parts = node.nodeValue.split(tokenPattern);
    if (parts.length === 1) continue;
    node.replaceWith(...parts.map((part, index) => {
      if (index % 2 === 0) return part;
      const asset = replacement(part, collection);
      if (!asset) return '[Unavailable Hive asset]';
      const image = document.createElement('img');
      Object.assign(image, visual(collection.hiveId, asset));
      return image;
    }));
  }
  return template.innerHTML;
}
