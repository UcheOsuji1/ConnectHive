import { useState } from 'react';
import { Link } from 'react-router-dom';
import Avatar from '../Avatar.jsx';
import PlusBadge from '../billing/PlusBadge.jsx';
import { searchSettings, settingsCategories } from './settingsCatalog.js';
import '../../styles/settings-nav.css';

const icons = {
  person: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  lock: 'M6 10h12v11H6z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  hive: 'm12 2 9 5v10l-9 5-9-5V7z',
  message: 'M3 3h13v10H8l-5 4z M19 7h2v13l-4-3h-5',
  bell: 'M18 9a6 6 0 0 0-12 0c0 5-2 7-2 7h16s-2-2-2-7 M10 20h4',
  wallet: 'M19 8V4H4v16h15v-4 M22 8h-8v8h8z M16 12h1',
  shield: 'm12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6z',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
  gear: 'm10 2-1 3-3 1-3 5 2 2v3l4 4 3-1 3 1 4-4v-3l2-2-3-5-3-1-1-3z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M9 9a3 3 0 1 1 4 3c-1 .5-1 1.5-1 2 M12 17h.01',
  chevron: 'm9 6 6 6-6 6',
  search: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0m-2 4 6 6',
};

export function SettingsIcon({ name }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>;
}

export default function SettingsNav({ active, user, plus }) {
  const [query, setQuery] = useState('');
  const results = searchSettings(query);
  const searching = Boolean(query.trim());

  return (
    <aside className="stn-sidebar" aria-label="Settings navigation">
      <div className="stn-heading">Settings</div>
      <div className="stn-account">
        <Avatar name={user?.fullName || 'TrueHive member'} src={user?.profilePhotoUrl} size={42} />
        <div>
          <div className="stn-name">{user?.fullName || 'My account'} {plus && <PlusBadge />}</div>
          <Link to="/profile">View profile</Link>
        </div>
      </div>
      <label className="stn-search">
        <SettingsIcon name="search" />
        <input type="search" aria-label="Search settings" placeholder="Search settings" value={query}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === 'Escape') setQuery(''); }} />
      </label>
      {searching ? (
        <nav className="stn-nav" aria-label="Settings search results">
          <span className="stn-results-count" role="status">
            {results.length ? `${results.length} ${results.length === 1 ? 'result' : 'results'}` : 'No matching settings'}
          </span>
          {results.map(result => (
            <Link className="stn-result" key={result.id} to={result.to} onClick={() => setQuery('')}>
              <strong>{result.title}</strong>
              <span>{result.category}</span>
              <small>{result.description}</small>
            </Link>
          ))}
        </nav>
      ) : (
        <nav className="stn-nav" aria-label="Settings categories">
          {Object.entries(settingsCategories).map(([key, category]) => (
            <Link key={key} to={`/settings/${key}`} aria-current={active === key ? 'page' : undefined} className="stn-item">
              <SettingsIcon name={category.icon} />
              {category.title}
            </Link>
          ))}
        </nav>
      )}
    </aside>
  );
}
