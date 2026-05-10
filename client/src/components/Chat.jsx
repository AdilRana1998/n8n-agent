import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Message from './Message.jsx';

export default function Chat({ user, onLogout }) {
  const [messages, setMessages] = useState([]);
  const [conversation, setConversation] = useState(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [showRequests, setShowRequests] = useState(false);
  const [requests, setRequests] = useState([]);
  const scrollRef = useRef(null);

  async function loadState() {
    try {
      const data = await api.state();
      setMessages(data.messages || []);
      setConversation(data.conversation);
    } catch (err) {
      setError(err.message);
    }
  }

  async function loadRequests() {
    try {
      const data = await api.requests();
      setRequests(data.requests || []);
    } catch (err) {
      console.error(err);
    }
  }

  useEffect(() => {
    loadState();
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  async function send() {
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    setError('');
    setInput('');
    // Optimistic append
    setMessages((m) => [
      ...m,
      { id: `tmp_${Date.now()}`, role: 'user', content: text, created_at: new Date().toISOString() },
    ]);
    try {
      const data = await api.send(text);
      setMessages(data.messages || []);
      setConversation(data.conversation);
    } catch (err) {
      setError(err.message);
      // re-load to be safe
      loadState();
    } finally {
      setSending(false);
    }
  }

  function onKey(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  async function approve(requestId) {
    setSending(true);
    try {
      const data = await api.approve(requestId);
      setMessages(data.messages || []);
      await loadState();
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  async function reject(requestId) {
    setSending(true);
    try {
      const data = await api.reject(requestId);
      setMessages(data.messages || []);
      await loadState();
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  async function runReminders() {
    setSending(true);
    try {
      await api.runReminders();
      await loadState();
      await loadRequests();
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  async function markReplied(id) {
    setSending(true);
    try {
      await api.markReplied(id);
      await loadState();
      await loadRequests();
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="chat-shell">
      <header className="chat-header">
        <div className="chat-title">
          <div className="chat-logo">MR</div>
          <div>
            <h2>Medical Records Agent</h2>
            <p className="chat-sub">
              Signed in as {user.name || user.email}
              {conversation?.state ? ` · state: ${conversation.state}` : ''}
            </p>
          </div>
        </div>
        <div className="chat-actions">
          <button
            type="button"
            className="ghost-btn"
            onClick={() => {
              setShowRequests((v) => !v);
              if (!showRequests) loadRequests();
            }}
          >
            {showRequests ? 'Hide requests' : 'My requests'}
          </button>
          <button type="button" className="ghost-btn" onClick={runReminders}>
            Check reminders
          </button>
          <button type="button" className="ghost-btn" onClick={onLogout}>
            Sign out
          </button>
        </div>
      </header>

      {showRequests && (
        <div className="requests-panel">
          <h3>Email requests</h3>
          {requests.length === 0 ? (
            <p className="muted">No requests yet.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Patient</th>
                  <th>To</th>
                  <th>Status</th>
                  <th>Sent</th>
                  <th>Reminder</th>
                  <th>Replied</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td>{r.id}</td>
                    <td>{r.patient_name}</td>
                    <td>{r.to_email}</td>
                    <td>
                      <span className={`badge badge-${r.status}`}>{r.status}</span>
                    </td>
                    <td>{r.sent_at ? new Date(r.sent_at + 'Z').toLocaleString() : '—'}</td>
                    <td>
                      {r.reminder_sent_at
                        ? new Date(r.reminder_sent_at + 'Z').toLocaleString()
                        : '—'}
                    </td>
                    <td>
                      {r.replied_at ? new Date(r.replied_at + 'Z').toLocaleString() : '—'}
                    </td>
                    <td>
                      {!r.replied_at && r.status !== 'draft' && r.status !== 'rejected' && (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => markReplied(r.id)}
                        >
                          Mark replied
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <main className="chat-main" ref={scrollRef}>
        {messages.map((m) => (
          <Message
            key={m.id}
            message={m}
            onApprove={approve}
            onReject={reject}
            disabled={sending}
          />
        ))}
        {sending && (
          <div className="message message-assistant">
            <div className="bubble"><em>Thinking…</em></div>
          </div>
        )}
        {error && <div className="chat-error">{error}</div>}
      </main>

      <footer className="chat-footer">
        <textarea
          rows={2}
          placeholder='Try: "Request medical record for Adil Rana"'
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKey}
          disabled={sending}
        />
        <button
          type="button"
          className="primary-btn"
          onClick={send}
          disabled={sending || !input.trim()}
        >
          Send
        </button>
      </footer>
    </div>
  );
}
