import { useEffect, useState } from 'react';

export default function CopyResourceLink({ path, id, className }) {
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (id && window.location.hash === '#' + id) {
      document.getElementById(id)?.scrollIntoView({ block: 'nearest' });
    }
  }, [id]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(new URL(path + (id ? '#' + id : ''), window.location.origin).href);
      setStatus('Link copied.');
    } catch {
      setStatus('Could not copy the link.');
    }
  }

  return <span>
    <button type="button" className={className} onClick={copy}>Copy link</button>
    <span role="status">{status}</span>
  </span>;
}
