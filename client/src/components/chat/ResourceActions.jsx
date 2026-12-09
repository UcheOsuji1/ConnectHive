import { useState } from 'react';
import { api } from '../../lib/api.js';

const dateTime = value => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function ResourceActions({ kind, card, path, onSaved }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [personal, setPersonal] = useState('');
  const closed = card.closed || (card.deadline && ['poll', 'signup'].includes(kind) && Date.parse(card.deadline) <= Date.now());
  const planEnd = card.end ? Date.parse(card.end) : Date.parse(card.date) + 3 * 3600000;
  async function act(action, value, slotId) {
    setPending(true);
    setError('');
    try {
      await api.post(path, { action, value, slotId });
      setProgress('');
      setPersonal('');
      onSaved();
    } catch (failure) { setError(failure.message); }
    finally { setPending(false); }
  }
  return <div className="hc-resource-actions">
    {card.date && <time dateTime={card.date}>{dateTime(card.date)}</time>}
    {card.deadline && <small>{kind === 'goal' ? 'Deadline ' + card.deadline : 'Closes ' + dateTime(card.deadline)}</small>}
    {card.updated && <small>Updated {dateTime(card.updated)}</small>}
    {card.location && <p>{card.location}</p>}
    {card.image?.startsWith('https://res.cloudinary.com/') &&
      <img className="hc-link-thumbnail" src={card.image} alt="" loading="lazy" referrerPolicy="no-referrer" />}
    {kind === 'plan' && <>
      <small>{card.count} going</small>
      {card.mine && <small>Your RSVP is {card.mine.replace('_', ' ')}.</small>}
      {!closed && !(planEnd < Date.now()) && <div className="hc-format-controls">
        {[['going','Going'], ['maybe','Maybe'], ['not_going','Not going'], ['clear','Clear RSVP']].map(([value, label]) =>
          <button key={value} type="button" disabled={pending || (value === 'clear' && !card.mine)}
            aria-pressed={card.mine === value} onClick={() => act('rsvp', value)}>{label}</button>)}
      </div>}
    </>}
    {['poll','signup'].includes(kind) && card.slots.length === 0 && <p>{kind === 'poll' ? 'No times have been added.' : 'No sign-up slots have been added.'}</p>}
    {['poll','signup'].includes(kind) && card.slots.length > 0 && <ul>
      {card.slots.map(slot => <li key={slot.id}>
        {kind === 'poll' ? <>
          <label>{dateTime(slot.date)} &middot; {slot.count} available
            <select value={slot.mine ?? 'clear'} onChange={event => act('answer', event.target.value, slot.id)} disabled={pending || closed}>
              <option value="clear">No answer</option><option value="works">Works</option>
              <option value="if_needed">If needed</option><option value="cant">Unavailable</option>
            </select>
          </label>
        </> : <>
          <span>{slot.title} &middot; {slot.count}/{slot.capacity} claimed</span>
          <button type="button" disabled={pending || (!slot.mine && (closed || slot.count >= slot.capacity))}
            onClick={() => act(slot.mine ? 'release' : 'claim', null, slot.id)}>{slot.mine ? 'Release slot' : 'Claim slot'}</button>
        </>}
      </li>)}
    </ul>}
    {kind === 'idea' && <>
      <small>{card.count} votes</small>
      {!closed && <button type="button" disabled={pending} aria-pressed={card.mine}
        onClick={() => act(card.mine ? 'unvote' : 'vote')}>{card.mine ? 'Remove vote' : 'Vote for idea'}</button>}
    </>}
    {kind === 'goal' && <>
      <progress aria-label="Goal progress" value={card.progress} max={100} />
      <small>{card.progress}% complete</small>
      {card.challenge && <>
        <small>{card.participants} participating</small>
        {card.joined && <small>Your private progress is {card.personal ?? 0}/{card.target}.</small>}
        {card.joined && !closed && <form onSubmit={event => {
          event.preventDefault(); act('personal', Number(personal));
        }}>
          <label>Your progress <input type="number" min="0" max={card.target} step="1" required
            value={personal} onChange={event => setPersonal(event.target.value)} /></label>
          <button type="submit" disabled={pending}>Save private progress</button>
        </form>}
        {(!closed || card.joined) && <button type="button" disabled={pending}
          onClick={() => act(card.joined ? 'leave' : 'join')}>{card.joined ? 'Leave challenge' : 'Join challenge'}</button>}
      </>}
      {card.manager && card.manual && !closed && <form onSubmit={event => {
        event.preventDefault(); act('progress', Number(progress));
      }}>
        <label>Progress <input type="number" min="0" step="1" required value={progress} onChange={event => setProgress(event.target.value)} /></label>
        <button type="submit" disabled={pending}>Update progress</button>
      </form>}
    </>}
    {kind === 'cost' && <CostSummary card={card} />}
    {closed && <span>Closed</span>}
    {error && <span role="alert">{error}</span>}
  </div>;
}


function CostSummary({ card }) {
  const cash = new Intl.NumberFormat(undefined, { style: 'currency', currency: card.currency });
  return <>
    {card.amount != null && <small>Total {cash.format(card.amount / 100)}</small>}
    {card.personalShare != null && <small>Your share {cash.format(card.personalShare / 100)}</small>}
    <small>Your recorded group balance {cash.format(card.personalBalance / 100)}</small>
  </>;
}
