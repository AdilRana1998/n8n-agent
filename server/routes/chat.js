import { Router } from 'express';
import db from '../db.js';
import { requireAuth } from '../auth.js';
import { handleUserMessage } from '../services/agent.js';
import { sendEmail } from '../services/email.js';
import { processDueReminders } from '../services/scheduler.js';

const router = Router();

router.use(requireAuth);

function getOrCreateActiveConversation(userId) {
  const existing = db
    .prepare(
      `SELECT * FROM conversations
       WHERE user_id = ?
       ORDER BY id DESC LIMIT 1`
    )
    .get(userId);
  if (existing) return existing;
  const result = db
    .prepare(`INSERT INTO conversations (user_id, state, context) VALUES (?, 'greeting', '{}')`)
    .run(userId);
  return db.prepare('SELECT * FROM conversations WHERE id = ?').get(result.lastInsertRowid);
}

function pushMessage(conversationId, role, content, meta) {
  return db
    .prepare(
      `INSERT INTO messages (conversation_id, role, content, meta) VALUES (?, ?, ?, ?)`
    )
    .run(conversationId, role, content, meta ? JSON.stringify(meta) : null);
}

function listMessages(conversationId) {
  return db
    .prepare(
      `SELECT id, role, content, meta, created_at
         FROM messages
        WHERE conversation_id = ?
        ORDER BY id ASC`
    )
    .all(conversationId)
    .map((m) => ({ ...m, meta: m.meta ? JSON.parse(m.meta) : null }));
}

// ---------- Routes ----------

router.get('/state', (req, res) => {
  const conv = getOrCreateActiveConversation(req.user.id);
  const messages = listMessages(conv.id);

  // Seed greeting if conversation is brand new
  if (messages.length === 0) {
    pushMessage(
      conv.id,
      'assistant',
      "Hi! I'm your medical-records assistant. How can I help you?"
    );
  }

  const finalMessages = listMessages(conv.id);
  res.json({
    conversation: {
      id: conv.id,
      state: conv.state,
      context: JSON.parse(conv.context || '{}'),
    },
    messages: finalMessages,
    user: req.user,
  });
});

router.post('/message', async (req, res) => {
  const { content } = req.body || {};
  if (!content || typeof content !== 'string') {
    return res.status(400).json({ error: 'content required' });
  }
  const conv = getOrCreateActiveConversation(req.user.id);
  pushMessage(conv.id, 'user', content);

  const result = await handleUserMessage({
    conversation: conv,
    user: req.user,
    message: content,
  });

  // Persist updated state/context
  db.prepare(
    `UPDATE conversations SET state = ?, context = ? WHERE id = ?`
  ).run(result.newState, JSON.stringify(result.newContext || {}), conv.id);

  // If a draft is ready, save it as a pending email_request and attach to assistant message
  let draftAction = null;
  if (result.action?.type === 'draft_ready') {
    const p = result.action.payload;
    // Replace any existing draft for this conversation
    db.prepare(
      `DELETE FROM email_requests WHERE conversation_id = ? AND status = 'draft'`
    ).run(conv.id);
    const ins = db
      .prepare(
        `INSERT INTO email_requests
           (conversation_id, user_id, patient_name, from_email, to_email, subject, body, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'draft')`
      )
      .run(
        conv.id,
        req.user.id,
        p.patientName,
        p.from,
        p.to,
        p.subject,
        p.body
      );
    draftAction = {
      type: 'draft_ready',
      requestId: ins.lastInsertRowid,
      from: p.from,
      to: p.to,
      subject: p.subject,
      body: p.body,
      patientName: p.patientName,
    };
  }

  const assistantMeta = draftAction ? { draft: draftAction } : null;
  pushMessage(conv.id, 'assistant', result.reply, assistantMeta);

  // Approve-send action
  if (result.action?.type === 'approve_send') {
    const draft = db
      .prepare(
        `SELECT * FROM email_requests
          WHERE conversation_id = ? AND status = 'draft'
          ORDER BY id DESC LIMIT 1`
      )
      .get(conv.id);
    if (!draft) {
      pushMessage(
        conv.id,
        'assistant',
        "I couldn't find a pending draft to send. Please start a new request."
      );
    } else {
      try {
        const sendResult = await sendEmail({
          from: draft.from_email,
          to: draft.to_email,
          subject: draft.subject,
          body: draft.body,
        });
        db.prepare(
          `UPDATE email_requests
              SET status = 'sent', sent_at = CURRENT_TIMESTAMP
            WHERE id = ?`
        ).run(draft.id);

        // Move conversation to 'sent' state and remember last request id
        const nextCtx = JSON.parse(conv.context || '{}');
        nextCtx.lastRequestId = draft.id;
        db.prepare(
          `UPDATE conversations SET state = 'sent', context = ? WHERE id = ?`
        ).run(JSON.stringify(nextCtx), conv.id);

        pushMessage(
          conv.id,
          'assistant',
          `Email sent to **Dr. Yashar** at ${draft.to_email}.${
            sendResult.simulated ? ' (simulated send — no SendGrid key)' : ''
          } I'll automatically send a soft reminder if there is no reply within the configured window.`,
          { event: 'email_sent', requestId: draft.id, emailId: sendResult.id }
        );
      } catch (err) {
        pushMessage(
          conv.id,
          'assistant',
          `Sorry — sending failed: ${err.message}. The draft is preserved; reply 'approve' to retry.`
        );
        // keep conversation in awaiting_approval
        db.prepare(
          `UPDATE conversations SET state = 'awaiting_approval' WHERE id = ?`
        ).run(conv.id);
      }
    }
  }

  // Mark replied action
  if (result.action?.type === 'mark_replied') {
    const requestId = result.action.payload?.requestId;
    if (requestId) {
      db.prepare(
        `UPDATE email_requests SET replied_at = CURRENT_TIMESTAMP WHERE id = ?`
      ).run(requestId);
    }
  }

  // Always return the latest snapshot
  const finalConv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(conv.id);
  res.json({
    conversation: {
      id: finalConv.id,
      state: finalConv.state,
      context: JSON.parse(finalConv.context || '{}'),
    },
    messages: listMessages(conv.id),
  });
});

// Approve via dedicated button (alternative to typing 'approve')
router.post('/approve/:requestId', async (req, res) => {
  const requestId = parseInt(req.params.requestId, 10);
  const draft = db
    .prepare(`SELECT * FROM email_requests WHERE id = ? AND user_id = ?`)
    .get(requestId, req.user.id);
  if (!draft) return res.status(404).json({ error: 'Draft not found' });
  if (draft.status !== 'draft')
    return res.status(400).json({ error: `Draft is in status: ${draft.status}` });

  try {
    const sendResult = await sendEmail({
      from: draft.from_email,
      to: draft.to_email,
      subject: draft.subject,
      body: draft.body,
    });
    db.prepare(
      `UPDATE email_requests SET status = 'sent', sent_at = CURRENT_TIMESTAMP WHERE id = ?`
    ).run(draft.id);

    const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(draft.conversation_id);
    const ctx = JSON.parse(conv.context || '{}');
    ctx.lastRequestId = draft.id;
    db.prepare(`UPDATE conversations SET state = 'sent', context = ? WHERE id = ?`).run(
      JSON.stringify(ctx),
      conv.id
    );

    pushMessage(
      draft.conversation_id,
      'assistant',
      `Email sent to **Dr. Yashar** at ${draft.to_email}.${
        sendResult.simulated ? ' (simulated send — no SendGrid key)' : ''
      } I'll automatically send a soft reminder if there is no reply within the configured window.`,
      { event: 'email_sent', requestId: draft.id, emailId: sendResult.id }
    );

    res.json({
      ok: true,
      simulated: sendResult.simulated,
      messages: listMessages(draft.conversation_id),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Reject draft via button
router.post('/reject/:requestId', (req, res) => {
  const requestId = parseInt(req.params.requestId, 10);
  const draft = db
    .prepare(`SELECT * FROM email_requests WHERE id = ? AND user_id = ?`)
    .get(requestId, req.user.id);
  if (!draft) return res.status(404).json({ error: 'Draft not found' });
  db.prepare(`UPDATE email_requests SET status = 'rejected' WHERE id = ?`).run(draft.id);
  db.prepare(`UPDATE conversations SET state = 'greeting', context = '{}' WHERE id = ?`).run(
    draft.conversation_id
  );
  pushMessage(
    draft.conversation_id,
    'assistant',
    "Okay, I've discarded that draft. How can I help you next?"
  );
  res.json({ ok: true, messages: listMessages(draft.conversation_id) });
});

// Mark a sent request as replied (so it won't trigger a reminder)
router.post('/mark-replied/:requestId', (req, res) => {
  const requestId = parseInt(req.params.requestId, 10);
  const row = db
    .prepare(`SELECT * FROM email_requests WHERE id = ? AND user_id = ?`)
    .get(requestId, req.user.id);
  if (!row) return res.status(404).json({ error: 'Request not found' });
  db.prepare(`UPDATE email_requests SET replied_at = CURRENT_TIMESTAMP WHERE id = ?`).run(row.id);
  pushMessage(
    row.conversation_id,
    'system',
    `Request #${row.id} marked as replied — no reminder will be sent.`
  );
  res.json({ ok: true });
});

// Manual trigger to fire any due reminders (handy for demos)
router.post('/run-reminders', async (req, res) => {
  await processDueReminders();
  res.json({ ok: true });
});

// List all email requests for current user
router.get('/requests', (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, patient_name, to_email, status, sent_at, reminder_sent_at, replied_at, created_at
         FROM email_requests WHERE user_id = ? ORDER BY id DESC`
    )
    .all(req.user.id);
  res.json({ requests: rows });
});

export default router;
