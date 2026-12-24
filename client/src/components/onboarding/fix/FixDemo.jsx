// Prompt 120: the live mini demo on screen 'fix'. Each one acts out the Hive
// feature that handles what the member said gets in the way. Everything
// rises in after the screen is ready (.onb-ready) and holds still under
// reduced motion. The people, Hives and places are examples, and say so.

const d = s => ({ '--d': `${s}s` });

function Hex() { return <span className="onb-fix-hex" aria-hidden="true" />; }
function Avatars({ letters }) {
  return (
    <span className="onb-fix-avatars" aria-hidden="true">
      {letters.split('').map((l, i) => <span key={i} className="onb-fix-av">{l}</span>)}
    </span>
  );
}
function Head({ title, sub }) {
  return (
    <div className="onb-fix-head">
      <Hex />
      <div className="onb-fix-head-text"><b>{title}</b><small>{sub}</small></div>
      <span className="onb-example-badge">Example</span>
    </div>
  );
}
function Check() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function ChatDemo() {
  return (
    <>
      <Head title="Sunrise Run Club" sub="14 members" />
      <div className="onb-fix-plan onb-fix-slide" style={d(0.3)}>
        <span className="onb-fix-tag">Plan · pinned</span>
        <b className="onb-fix-plan-time">Saturday, 8:00 AM</b>
        <span className="onb-fix-muted">Beach loop · 5K, easy pace</span>
        <div className="onb-fix-plan-foot">
          <Avatars letters="MJLA" /><span className="onb-fix-going">5 going</span>
          <span className="onb-fix-in onb-fix-pop" style={d(2.6)}>I’m in</span>
        </div>
      </div>
      <div className="onb-fix-msg onb-fix-rise" style={d(1.0)}>
        <span className="onb-fix-av">M</span><span className="onb-fix-bub"><small>Maya</small>Anyone up for breakfast after?</span>
      </div>
      <div className="onb-fix-msg onb-fix-rise" style={d(1.6)}>
        <span className="onb-fix-av">L</span><span className="onb-fix-bub"><small>Leo</small>Always. The taco place by the pier 🌮</span>
      </div>
      <div className="onb-fix-msg onb-fix-me onb-fix-rise" style={d(3.0)}>
        <span className="onb-fix-bub"><small>You</small>I’m in for Saturday. Pancakes for me.</span>
      </div>
    </>
  );
}

const POLL = [['Thu', '7:00 PM', 2], ['Fri', '6:00 PM', 1], ['Sat', '10:00 AM', 5], ['Sun', '4:00 PM', 3]];
function PollDemo() {
  return (
    <>
      <Head title="When works this week?" sub="Tap every time you can make" />
      {POLL.map(([day, time, n], i) => (
        <div key={day} className={`onb-fix-poll${n === 5 ? ' is-best' : ''}`}>
          <span className="onb-fix-poll-day"><b>{day}</b> {time}</span>
          <span className="onb-fix-bar"><i style={{ width: `${n * 18}%`, ...d(0.4 + i * 0.15) }} /></span>
          <span className="onb-fix-poll-n">{n}</span>
        </div>
      ))}
      <div className="onb-fix-win onb-fix-pop" style={d(1.7)}><Check /> Saturday, 10 AM wins · 5 can make it</div>
    </>
  );
}

const TIMELINE = [
  ['Monday', 'Plan posted · Trivia night, Thursday 7 PM'],
  ['Monday', '6 people tap “I’m in”'],
  ['Wednesday', 'Reminder sent to everyone going'],
  ['Thursday', '6 of 6 showed up'],
];
function TimelineDemo() {
  return (
    <>
      <Head title="Trivia Night Crew" sub="9 members" />
      <div className="onb-fix-plan onb-fix-slide" style={d(0.3)}>
        <span className="onb-fix-tag">Plan</span>
        <b className="onb-fix-plan-time">Thursday, 7:00 PM</b>
        <span className="onb-fix-muted">Trivia at The Corner Pub</span>
        <div className="onb-fix-plan-foot"><Avatars letters="SMJKD" /><span className="onb-fix-going">6 going</span></div>
      </div>
      <ol className="onb-fix-tl">
        {TIMELINE.map(([day, text], i) => (
          <li key={i} className="onb-fix-rise" style={d(0.9 + i * 0.45)}>
            <span className={`onb-fix-dot${i === TIMELINE.length - 1 ? ' is-done' : ''}`} aria-hidden="true" />
            <small>{day}</small>{text}
          </li>
        ))}
      </ol>
    </>
  );
}

const PLANS = [
  ['Sat', '8:00 AM', 'Sunrise run', 'Beach path, north lot'],
  ['Thu', '7:00 PM', 'Trivia night', 'The Corner Pub'],
  ['Sun', '11:00 AM', 'Brunch club', 'Lou’s Café'],
];
function PlansDemo() {
  return (
    <>
      <Head title="Coming up in your Hives" sub="Every plan has a time and a place" />
      {PLANS.map(([day, time, what, where], i) => (
        <div key={what} className="onb-fix-row onb-fix-slide" style={d(0.3 + i * 0.35)}>
          <span className="onb-fix-date"><b>{day}</b><small>{time}</small></span>
          <span className="onb-fix-row-text"><b>{what}</b>
            <span className="onb-fix-place onb-fix-pop" style={d(0.9 + i * 0.35)}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.4" /></svg>
              {where}
            </span>
          </span>
        </div>
      ))}
      <div className="onb-fix-win onb-fix-pop" style={d(2.0)}><Check /> All you decide is “I’m in”</div>
    </>
  );
}

const PINS = [[25, 22, 'Sunrise Run Club', '1.2 mi'], [75, 38, 'Startup Coffee', '3.4 mi'], [24, 72, 'Board Game Night', '5.0 mi'], [76, 82, 'Weekend Hikers', '6.1 mi']];
function MapDemo() {
  return (
    <div className="onb-fix-map">
      <svg className="onb-fix-map-bg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d="M-5 54 C25 50 40 59 105 45" className="onb-fix-road" />
        <path d="M46 -5 C45 25 54 54 50 105" className="onb-fix-road" />
        <path d="M-5 25 L105 32" className="onb-fix-street" />
        <path d="M-5 79 L105 71" className="onb-fix-street" />
        <path d="M20 -5 L25 105" className="onb-fix-street" />
        <path d="M79 -5 L75 105" className="onb-fix-street" />
      </svg>
      <span className="onb-example-badge onb-fix-map-badge">Example</span>
      <span className="onb-fix-ring" style={d(0.2)} aria-hidden="true" />
      <span className="onb-fix-ring" style={d(1.1)} aria-hidden="true" />
      <span className="onb-fix-ring" style={d(2.0)} aria-hidden="true" />
      <span className="onb-fix-you">You</span>
      {PINS.map(([x, y, name, dist], i) => (
        <span key={name} className="onb-fix-pin onb-fix-pop" style={{ left: `${x}%`, top: `${y}%`, ...d(0.6 + i * 0.3) }}>
          <b>{name}</b><small>{dist}</small>
        </span>
      ))}
    </div>
  );
}

function MatchDemo({ career }) {
  const mine = career ? ['Product design', 'Startups', 'Fintech', 'Mentoring'] : ['Running', 'Hip-Hop', 'Indie films', 'Startups'];
  const theirs = career ? ['Product design', 'Startups', 'UX research', 'Mentoring'] : ['Running', 'Hip-Hop', 'Coffee', 'Indie films'];
  const hive = career ? 'Product People' : 'Sunrise Run Club';
  const shared = mine.filter(x => theirs.includes(x)).length;
  const col = (list, other) => list.map((x, i) => (
    <span key={x} className={`onb-fix-chip${other.includes(x) ? ' is-match' : ''}`} style={d(1.0 + i * 0.25)}>{x}</span>
  ));
  return (
    <>
      <div className="onb-fix-head onb-fix-head-plain"><span className="onb-example-badge">Example</span></div>
      <div className="onb-fix-cols">
        <div><span className="onb-fix-tag">You</span>{col(mine, theirs)}</div>
        <div><span className="onb-fix-tag">{hive}</span>{col(theirs, mine)}</div>
      </div>
      <div className="onb-fix-shared onb-fix-pop" style={d(2.2)}><b>{shared}</b> {career ? 'things' : 'interests'} in common</div>
    </>
  );
}

export default function FixDemo({ demo }) {
  let body;
  if (demo === 'poll') body = <PollDemo />;
  else if (demo === 'timeline') body = <TimelineDemo />;
  else if (demo === 'plans') body = <PlansDemo />;
  else if (demo === 'map') return <div className="onb-fix-panel onb-fix-panel-map" role="img" aria-label="Example map: four Hives between 1.2 and 6.1 miles from you"><MapDemo /></div>;
  else if (demo === 'match') body = <MatchDemo />;
  else if (demo === 'career') body = <MatchDemo career />;
  else body = <ChatDemo />;
  return <div className={`onb-fix-panel onb-fix-panel-${demo}`} role="group" aria-label="Example of a Hive">{body}</div>;
}
