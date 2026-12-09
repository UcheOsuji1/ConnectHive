import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { ChatAssetContext, assetToken, assetUrl } from './chat/ChatAssets.jsx';
import { useState, useRef, useEffect, useContext } from 'react';

const EMOJIS = [
  '😊','😂','❤️','🔥','👍','🎉','🙌','😍','🤔','💯',
  '😅','🙏','✨','🚀','💪','😎','🥳','😢','💀','🤣',
  '😭','👏','🌟','💡','❓','💬','🎯','🤝','💼','📍',
  '🗓','⭐','🏆','📣','🎈','🙈','😬','💔','🫡','🤩',
];

const EMOJI_NAMES = [
  'smile','laugh','heart','fire','thumbs up','party popper','raised hands','heart eyes','thinking','hundred',
  'nervous laugh','folded hands','sparkles','rocket','strong','sunglasses','party face','sad','skull','rolling laughter',
  'crying','clap','glowing star','light bulb','question','speech bubble','target','handshake','briefcase','pin',
  'calendar','star','trophy','megaphone','balloon','see no evil','grimace','broken heart','salute','star eyes',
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

export default function EmojiPicker({ onSelect, stickers = false, onSticker, manageUrl, disabled = false }) {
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
  const [kind, setKind] = useState('emoji');
  const query = search.trim().toLowerCase();
  const [selectedSticker, setSelectedSticker] = useState(null);
  const [open, setOpen]   = useState(false);
  const [dropDown, setDropDown] = useState(false);
  const wrapRef           = useRef(null);

  useEffect(() => {
    if (!open) return;
    function handler(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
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
      setKind('emoji');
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
        disabled={disabled}
        aria-expanded={open && !disabled}
        aria-label="Emoji picker"
      >
        😊
      </button>
      {open && !disabled && (
        <div className={`ep-grid${dropDown ? ' ep-grid--down' : ''}`} role="group" aria-label="Emoji choices" onKeyDown={event => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            setOpen(false);
            wrapRef.current?.querySelector('button')?.focus();
          }
        }}>
          {collection && stickers && <div className="ep-custom ep-asset-tabs" aria-label="Asset type">
            {['emoji', 'sticker'].map(value => <button type="button" key={value}
              aria-pressed={kind === value} onClick={() => { setKind(value); setSelectedSticker(null); }}>
              {value === 'emoji' ? 'Emoji' : 'Stickers'}
            </button>)}
          </div>}
          {manageUrl && <Link className="ep-custom ep-manage" to={manageUrl}>Manage Hive assets</Link>}
          <input className="ep-search" aria-label="Search Hive emojis and stickers"
            value={search} onChange={event => setSearch(event.target.value)} placeholder="Search emojis and stickers" />
          {kind === 'emoji' && !search && recent.some(available) && <div className="ep-custom">
            <strong>Recently used</strong>
            <div>{recent.filter(available).map(value => {
              const asset = collection?.assets.find(item => assetToken(item) === value);
              return <button key={value} type="button" className="ep-emoji" onClick={() => select(value)}
                aria-label={(asset?.name ?? value) + ' recent emoji'}>
                {asset ? <PickerAsset src={assetUrl(collection.hiveId, asset)} /> : value}
              </button>;
            })}</div>
          </div>}
          {kind === 'emoji' && [
            ['Faces & people', EMOJIS.slice(0, 20)],
            ['Celebration & activities', EMOJIS.slice(20)],
          ].map(([label, values]) => [label, values.filter(emoji =>
            emoji.includes(query) || EMOJI_NAMES[EMOJIS.indexOf(emoji)].includes(query))])
            .filter(([, values]) => values.length).map(([label, values]) => <div key={label} className="ep-custom">
            <strong>{label}</strong>
            <div>{values.map(emoji => <button key={emoji} type="button" className="ep-emoji"
              onClick={() => select(emoji)} aria-label={emoji}>{emoji}</button>)}</div>
          </div>)}
          {collection && (() => {
            const choices = collection.assets.filter(asset => asset.kind === kind && asset.enabled &&
              (asset.name.toLowerCase().includes(query) || (asset.description ?? '').toLowerCase().includes(query)));
            if (!choices.length) return <p className="ep-custom">{search ? 'No matching Hive assets.' :
              kind === 'sticker' ? 'No Hive stickers yet.' : 'No custom Hive emojis yet.'}</p>;
            return <div key={kind} className="ep-custom">
              <strong>{kind === 'emoji' ? 'Hive emojis' : 'Hive stickers'}</strong>
              <div>{choices.map(asset => <button type="button" key={asset.asset_id} className="ep-emoji"
                aria-label={asset.name + ' ' + kind} onClick={() => {
                  if (kind === 'sticker') setSelectedSticker(asset);
                  else select(assetToken(asset));
                }}><PickerAsset src={assetUrl(collection.hiveId, asset)} /></button>)}</div>
            </div>;
          })()}
          {selectedSticker && stickers && <div className="ep-custom">
            <PickerAsset key={selectedSticker.asset_id} className="ep-sticker-preview" src={assetUrl(collection.hiveId, selectedSticker)} alt={selectedSticker.name} />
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


function PickerAsset({ src, alt = '', className = '' }) {
  const [status, setStatus] = useState('loading');
  return <span className={`ep-asset-frame ${className}`}>
    {status === 'missing' ? <span role={alt ? 'img' : undefined} aria-label={alt ? 'Image unavailable' : undefined}>?</span>
      : <img src={src} alt={alt} onLoad={() => setStatus('ready')} onError={() => setStatus('missing')} />}
    {status === 'loading' && <span className="ep-asset-placeholder" aria-hidden="true" />}
  </span>;
}
