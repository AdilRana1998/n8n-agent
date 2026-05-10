import EmailDraft from './EmailDraft.jsx';

function renderMarkdownLite(text) {
  // Very small subset: **bold** support
  const parts = [];
  const re = /\*\*(.+?)\*\*/g;
  let lastIndex = 0;
  let match;
  let i = 0;
  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index));
    parts.push(<strong key={`b${i++}`}>{match[1]}</strong>);
    lastIndex = re.lastIndex;
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
}

export default function Message({ message, onApprove, onReject, disabled }) {
  const role = message.role;
  const klass =
    role === 'user'
      ? 'message message-user'
      : role === 'system'
      ? 'message message-system'
      : 'message message-assistant';
  const draft = message.meta?.draft;

  return (
    <div className={klass}>
      <div className="bubble">
        <div className="bubble-text">
          {message.content.split('\n').map((line, idx) => (
            <p key={idx}>{renderMarkdownLite(line)}</p>
          ))}
        </div>
        {draft && draft.type === 'draft_ready' && (
          <EmailDraft
            draft={draft}
            onApprove={onApprove}
            onReject={onReject}
            disabled={disabled}
          />
        )}
      </div>
    </div>
  );
}
