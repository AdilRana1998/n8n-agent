import cron from 'node-cron';
import db from '../db.js';
import { sendEmail } from './email.js';
import { draftReminderEmail } from './openai.js';

/**
 * Reminder window. In production set REMINDER_DAYS=30. For demo you can
 * set REMINDER_MINUTES=1 to fire reminders 1 minute after a send.
 */
const REMINDER_DAYS = parseInt(process.env.REMINDER_DAYS || '30', 10);
const REMINDER_MINUTES = parseInt(process.env.REMINDER_MINUTES || '0', 10);
const CRON_EXPR = process.env.REMINDER_CRON || '*/1 * * * *'; // every minute

function reminderThresholdMs() {
  if (REMINDER_MINUTES > 0) return REMINDER_MINUTES * 60 * 1000;
  return REMINDER_DAYS * 24 * 60 * 60 * 1000;
}

async function processDueReminders() {
  const now = Date.now();
  const threshold = reminderThresholdMs();

  const candidates = db
    .prepare(
      `SELECT * FROM email_requests
       WHERE status = 'sent'
         AND reminder_sent_at IS NULL
         AND replied_at IS NULL
         AND sent_at IS NOT NULL`
    )
    .all();

  for (const row of candidates) {
    const sentAt = new Date(row.sent_at + 'Z').getTime();
    if (Number.isNaN(sentAt)) continue;
    if (now - sentAt < threshold) continue;

    const daysSince = Math.max(1, Math.round((now - sentAt) / (24 * 60 * 60 * 1000)));
    try {
      const draft = await draftReminderEmail({
        patientName: row.patient_name,
        originalSubject: row.subject,
        daysSince,
      });
      const result = await sendEmail({
        from: row.from_email,
        to: row.to_email,
        subject: draft.subject,
        body: draft.body,
      });

      db.prepare(
        `UPDATE email_requests
            SET reminder_sent_at = CURRENT_TIMESTAMP,
                status = 'reminder_sent'
          WHERE id = ?`
      ).run(row.id);

      // log a system message in the conversation so the chat shows it on next refresh
      db.prepare(
        `INSERT INTO messages (conversation_id, role, content, meta)
         VALUES (?, 'system', ?, ?)`
      ).run(
        row.conversation_id,
        `Soft reminder sent to ${row.to_email} (no reply after ${daysSince} day${
          daysSince === 1 ? '' : 's'
        }).`,
        JSON.stringify({ event: 'reminder_sent', requestId: row.id, emailId: result.id })
      );

      console.log(`[scheduler] Reminder sent for request #${row.id}`);
    } catch (err) {
      console.error(`[scheduler] Failed reminder for request #${row.id}:`, err.message);
    }
  }
}

export function startScheduler() {
  if (REMINDER_MINUTES > 0) {
    console.log(`[scheduler] Reminder window: ${REMINDER_MINUTES} minute(s) (DEMO MODE)`);
  } else {
    console.log(`[scheduler] Reminder window: ${REMINDER_DAYS} day(s)`);
  }
  console.log(`[scheduler] Cron expression: ${CRON_EXPR}`);

  cron.schedule(CRON_EXPR, () => {
    processDueReminders().catch((err) =>
      console.error('[scheduler] tick error:', err.message)
    );
  });
}

// Allow manual trigger via API for "check now" demo
export { processDueReminders };
