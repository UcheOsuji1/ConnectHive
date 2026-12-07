import { useAuth } from '../context/AuthContext.jsx';
import { ChatAssetContext, assetToken, assetUrl } from './chat/ChatAssets.jsx';
import { useState, useRef, useEffect, useContext } from 'react';

const EMOJIS = [
  '😊','😂','❤️','🔥','👍','🎉','🙌','😍','🤔','💯',
  '😅','🙏','✨','🚀','💪','😎','🥳','😢','💀','🤣',
  '😭','👏','🌟','💡','❓','💬','🎯','🤝','💼','📍',
  '🗓','⭐','🏆','📣','🎈','🙈','😬','💔','🫡','🤩',
];

// The grid opens upward by default (anchored to its trigger's bottom). The
// trigger usually sits inside a scrollable list (the message list, with its
// own overflow:auto), not the bare browser viewport — a reaction picker on
// one of the first messages has plenty of *viewport* room above it, but the
// scrollable ancestor's own overflow still clips anything the picker draws
// above that ancestor's own top edge, same as it already clips a picker
// drawn too far left (see the comment on .hc-reactions .ep-grid in
// hive-chat-redesign.css). So the measurement at open time is against the
// nearest scrollable ancestor's top, not the window's.
const PICKER_HEIGHT_PX = 200; // ~5 rows + padding, plus a safety margin

function nearestScrollParent(el) {
  let node = el?.parentElement;
  while (node && node !== document.body) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
    node = node.parentElement;
  }
  return null;
}

export default function EmojiPicker({ onSelect, stickers = false, onSticker }) {
  const collection = useContext(ChatAssetContext);
  const { user } = useAuth() ?? {};
  const historyKey = user?.userId ? 'truehive-emoji-history:' + user.userId : null;
  const [recent, setRecent] = useState([]);
  const available = value => EMOJIS.includes(value) || collection?.assets.some(asset =>
    asset.kind === 'emoji' && asset.enabled && assetToken(asset) === value);
  function select(value) {
    if (historyKey) {
      setRecent(items => {
        const next = [value, ...items.filter(item => item !== value)].slice(0, 12);
        try { localStorage.setItem(historyKey, JSON.stringify(next)); } catch { /* Session state remains available. */ }
        return next;
      });
    }
    onSelect(value);
    setOpen(false);
  }
  const [search, setSearch] = useState('');
  const [selectedSticker, setSelectedSticker] = useState(null);
  const [open, setOpen]   = useState(false);
  const [dropDown, setDropDown] = useState(false);
  const wrapRef           = useRef(null);

  useEffect(() => {
    if (!open) return;
    function handler(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  function toggleOpen() {
    if (!open && wrapRef.current) {
      const rect = wrapRef.current.getBoundingClientRect();
      const scrollParent = nearestScrollParent(wrapRef.current);
      const topBoundary = scrollParent ? scrollParent.getBoundingClientRect().top : 0;
      setDropDown(rect.top - topBoundary < PICKER_HEIGHT_PX);
    }
    if (!open) {
      setSearch('');
      setSelectedSticker(null);
      let stored;
      try { stored = historyKey && JSON.parse(localStorage.getItem(historyKey) ?? '[]'); }
      catch { stored = []; }
      setRecent(Array.isArray(stored) ? stored.filter(item => typeof item === 'string').slice(0, 12) : []);
    }
    setOpen(v => !v);
  }

  return (
    <div className="ep-wrap" ref={wrapRef}>
      <button
        type="button"
        className="ep-trigger"
        onClick={toggleOpen}
        title="Add emoji"
        aria-expanded={open}
        aria-label="Emoji picker"
      >
        😊
      </button>
      {open && (
        <div className={`ep-grid${dropDown ? ' ep-grid--down' : ''}`} role="group" aria-label="Emoji choices" onKeyDown={event => {
          if (event.key === 'Escape') {
            setOpen(false);
            wrapRef.current?.querySelector('button')?.focus();
          }
        }}>
          {collection && <input className="ep-search" aria-label="Search Hive emojis and stickers"
            value={search} onChange={event => setSearch(event.target.value)} placeholder="Search Hive assets" />}
          {!search && recent.some(available) && <div className="ep-custom">
            <strong>Recently used</strong>
            <div>{recent.filter(available).map(value => {
              const asset = collection?.assets.find(item => assetToken(item) === value);
              return <button key={value} type="button" className="ep-emoji" onClick={() => select(value)}
                aria-label={(asset?.name ?? value) + ' recent emoji'}>
                {asset ? <img src={assetUrl(collection.hiveId, asset)} alt="" /> : value}
              </button>;
            })}</div>
          </div>}
          {collection && <strong className="ep-custom">Standard emojis</strong>}
          {EMOJIS.map(emoji => (
            <button
              key={emoji}
              type="button"
              className="ep-emoji"
              onClick={() => select(emoji)}
              aria-label={emoji}
            >
              {emoji}
            </button>
          ))}
          {collection && ['emoji', ...(stickers ? ['sticker'] : [])].map(kind => {
            const choices = collection.assets.filter(asset => asset.kind === kind && asset.enabled &&
              (asset.name.includes(search.toLowerCase()) || asset.description.toLowerCase().includes(search.toLowerCase())));
            if (!choices.length) return null;
            return <div key={kind} className="ep-custom">
              <strong>{kind === 'emoji' ? 'Hive emojis' : 'Hive stickers'}</strong>
              <div>{choices.map(asset => <button type="button" key={asset.asset_id} className="ep-emoji"
                aria-label={asset.name + ' ' + kind} onClick={() => {
                  if (kind === 'sticker') setSelectedSticker(asset);
                  else select(assetToken(asset));
                }}><img src={assetUrl(collection.hiveId, asset)} alt="" /></button>)}</div>
            </div>;
          })}
          {selectedSticker && stickers && <div className="ep-custom">
            <img className="hc-custom-sticker" src={assetUrl(collection.hiveId, selectedSticker)} alt={selectedSticker.name} />
            <button type="button" onClick={() => {
              onSticker(assetToken(selectedSticker));
              setSelectedSticker(null);
              setOpen(false);
            }}>Add sticker to message</button>
          </div>}
        </div>
      )}
    </div>
  );
}
