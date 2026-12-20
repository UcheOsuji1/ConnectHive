// Format 2: a group-chat panel. Messages rise in one by one; a divider row
// marks the time jump that sets up the headline's punchline.

// Prompt 114: messages 0.6s apart, with an extra 0.3s pause before a divider.
// Returns each row's delay and when the last one starts (StoryScreen times
// the headline from it).
export function chatTimeline(messages = []) {
  const delays = [];
  let t = 0;
  messages.forEach((m, i) => {
    if (i > 0) t += 0.6;
    if (m.divider) t += 0.3;
    delays.push(Number(t.toFixed(2)));
  });
  return { delays, lastStart: delays.length ? delays[delays.length - 1] : 0 };
}

export default function ChatStory({ name, messages = [] }) {
  const { delays } = chatTimeline(messages);
  return (
    <div className="onb-story-visual onb-chat-panel" role="group" aria-label={`Example chat: ${name}`}>
      <div className="onb-chat-header">
        <span className="onb-chat-name">{name}</span>
        <span className="onb-chat-example">Example chat</span>
      </div>
      <div className="onb-chat-messages">
        {messages.map((m, i) =>
          m.divider ? (
            <div key={i} className="onb-chat-divider" style={{ animationDelay: `${delays[i]}s` }}>
              <span /><p>{m.divider}</p><span />
            </div>
          ) : (
            <div key={i} className="onb-chat-row" style={{ animationDelay: `${delays[i]}s` }}>
              <span className="onb-chat-avatar" aria-hidden="true">{m.name[0]}</span>
              <div className="onb-chat-bubble-col">
                <p className="onb-chat-sender">{m.name}</p>
                <p className="onb-chat-bubble">{m.text}</p>
              </div>
            </div>
          ),
        )}
      </div>
    </div>
  );
}
