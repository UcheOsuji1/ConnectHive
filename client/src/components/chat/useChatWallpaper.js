import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { socket } from '../../lib/socket.js';

export function useChatWallpaper(hiveId, enabled = true) {
  const path = '/api/hives/' + hiveId + '/chat-wallpaper';
  const [asset, setAsset] = useState(null);
  const refresh = useRef(null);

  useEffect(() => {
    if (!hiveId || !enabled) return;
    let request;
    let url;
    const load = async () => {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      const blob = await api.getImage(path, controller.signal).catch(() => null);
      if (controller.signal.aborted) return;
      if (url) URL.revokeObjectURL(url);
      url = blob?.type === 'image/webp' ? URL.createObjectURL(blob) : null;
      setAsset({ hiveId, url });
    };
    const onUpdate = update => { if (update.hive_id === hiveId) load(); };
    refresh.current = load;
    socket.on('hive_chat_wallpaper_updated', onUpdate);
    socket.on('connect', load);
    load();
    return () => {
      refresh.current = null;
      socket.off('hive_chat_wallpaper_updated', onUpdate);
      socket.off('connect', load);
      request?.abort();
      if (url) URL.revokeObjectURL(url);
      setAsset(null);
    };
  }, [enabled, hiveId, path]);

  return {
    wallpaper: enabled && asset?.hiveId === hiveId ? asset.url : null,
    path,
    reload: () => refresh.current?.(),
  };
}
