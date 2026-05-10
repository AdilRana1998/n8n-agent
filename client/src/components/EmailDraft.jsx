export default function EmailDraft({ draft, onApprove, onReject, disabled }) {
  return (
    <div className="email-draft">
      <div className="email-draft-header">
        <span className="email-pill">DRAFT</span>
        <span>Awaiting your approval</span>
      </div>
      <div className="email-fields">
        <div className="field">
          <label>From</label>
          <span>{draft.from}</span>
        </div>
        <div className="field">
          <label>To</label>
          <span>{draft.to}</span>
        </div>
        <div className="field">
          <label>Subject</label>
          <span>{draft.subject}</span>
        </div>
      </div>
      <pre className="email-body">{draft.body}</pre>
      <div className="email-actions">
        <button
          type="button"
          className="primary-btn"
          onClick={() => onApprove(draft.requestId)}
          disabled={disabled}
        >
          Approve & send
        </button>
        <button
          type="button"
          className="ghost-btn"
          onClick={() => onReject(draft.requestId)}
          disabled={disabled}
        >
          Reject
        </button>
        <span className="hint">
          You can also type <code>edit</code> to request changes, or <code>cancel</code> to discard.
        </span>
      </div>
    </div>
  );
}
