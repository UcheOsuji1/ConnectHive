// Format 2: a group-chat panel. Messages rise in one by one; a divider row
// marks the time jump that sets up the headline's punchline.
export default function ChatStory({ name, messages = [] }) {
  return (
    <div className="onb-story-visual onb-chat-panel" role="group" aria-label={`Example chat: ${name}`}>
      <div className="onb-chat-header">
        <span className="onb-chat-name">{name}</span>
        <span className="onb-chat-example">Example chat</span>
      </div>
      <div className="onb-chat-messages">
        {messages.map((m, i) =>
          m.divider ? (
            <div key={i} className="onb-chat-divider" style={{ animationDelay: `${0.4 + i * 0.45}s` }}>
              <span /><p>{m.divider}</p><span />
            </div>
          ) : (
            <div key={i} className="onb-chat-row" style={{ animationDelay: `${0.4 + i * 0.45}s` }}>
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
