/**
 * Conversation state machine for the medical-records agent.
 *
 * States:
 *   greeting        -> waiting for the user's initial request
 *   awaiting_from   -> agent asked which sender email to use
 *   awaiting_to     -> agent asked for Dr. Yashar's email
 *   awaiting_approval -> draft created, waiting for approve/edit/cancel
 *   awaiting_edit   -> user asked to edit, waiting for new instructions
 *   sent            -> email sent; waiting for follow-ups (mark replied, etc.)
 */

import { draftMedicalRecordEmail } from './openai.js';

const PATIENT_REGEX = /(?:medical\s+record(?:s)?\s+(?:for|of)\s+)([a-zA-Z][a-zA-Z\s\.\-']{1,60})/i;
const EMAIL_REGEX = /[\w._%+-]+@[\w.-]+\.[A-Za-z]{2,}/;

function extractPatient(text) {
  const m = text.match(PATIENT_REGEX);
  if (m) return m[1].trim().replace(/[.?!,]+$/, '');
  return null;
}

function extractEmail(text) {
  const m = text.match(EMAIL_REGEX);
  return m ? m[0] : null;
}

/**
 * Process a single user message in a conversation.
 *
 * @param {object} ctx
 * @param {object} ctx.conversation - row from `conversations`
 * @param {object} ctx.user - {id, email, name}
 * @param {string} ctx.message - latest user message text
 * @returns {Promise<{reply: string, newState: string, newContext: object,
 *   action?: {type: string, payload: any}}>}
 */
export async function handleUserMessage({ conversation, user, message }) {
  const state = conversation.state;
  const context = JSON.parse(conversation.context || '{}');
  const text = (message || '').trim();
  const lower = text.toLowerCase();

  // Universal: cancel command
  if (['cancel', 'reset', 'start over', 'restart'].includes(lower)) {
    return {
      reply:
        "Okay, I've reset our conversation. How can I help you? (Try: \"Request medical record for Adil Rana\")",
      newState: 'greeting',
      newContext: {},
    };
  }

  switch (state) {
    case 'greeting':
    case undefined:
    case null: {
      const patient = extractPatient(text);
      if (!patient) {
        if (lower.includes('medical') || lower.includes('record') || lower.includes('request')) {
          return {
            reply:
              'Sure — whose medical records should I request? Please reply in the form: "Request medical record for <patient name>".',
            newState: 'greeting',
            newContext: context,
          };
        }
        return {
          reply:
            "Hi! I'm your medical-records assistant. I can request medical records from a doctor on your behalf. Try: \"Request medical record for Adil Rana\".",
          newState: 'greeting',
          newContext: context,
        };
      }
      return {
        reply: `Got it — request medical records for **${patient}**. Which email address would you like me to send the request from? (e.g. your Gmail address)`,
        newState: 'awaiting_from',
        newContext: { ...context, patientName: patient },
      };
    }

    case 'awaiting_from': {
      const fromEmail = extractEmail(text);
      if (!fromEmail) {
        return {
          reply:
            "I couldn't spot a valid email address in that message. Please send the email address you'd like to use as the sender (e.g. you@gmail.com).",
          newState: 'awaiting_from',
          newContext: context,
        };
      }
      return {
        reply: `Thanks — I'll send it from **${fromEmail}**. What is Dr. Yashar's email address?`,
        newState: 'awaiting_to',
        newContext: { ...context, fromEmail },
      };
    }

    case 'awaiting_to': {
      const toEmail = extractEmail(text);
      if (!toEmail) {
        return {
          reply:
            "I couldn't read an email address there. Please share Dr. Yashar's email (e.g. dr.yashar@clinic.com).",
          newState: 'awaiting_to',
          newContext: context,
        };
      }

      const draft = await draftMedicalRecordEmail({
        patientName: context.patientName,
        fromEmail: context.fromEmail,
        toEmail,
        requesterName: user.name || user.email,
      });

      const newContext = {
        ...context,
        toEmail,
        draftSubject: draft.subject,
        draftBody: draft.body,
      };

      return {
        reply:
          "Here's the draft I've prepared. Please review and approve before I send it.",
        newState: 'awaiting_approval',
        newContext,
        action: {
          type: 'draft_ready',
          payload: {
            from: context.fromEmail,
            to: toEmail,
            subject: draft.subject,
            body: draft.body,
            patientName: context.patientName,
          },
        },
      };
    }

    case 'awaiting_approval': {
      if (['approve', 'approved', 'send', 'send it', 'yes', 'confirm', 'ok'].includes(lower)) {
        return {
          reply: 'Sending now…',
          newState: 'awaiting_approval',
          newContext: context,
          action: { type: 'approve_send', payload: {} },
        };
      }
      if (lower.startsWith('edit') || lower === 'change' || lower === 'modify') {
        return {
          reply:
            'Sure — what would you like to change? Tell me what to update (tone, content, recipient, etc.) and I will redraft.',
          newState: 'awaiting_edit',
          newContext: context,
        };
      }
      if (['reject', 'cancel send', 'no', 'decline'].includes(lower)) {
        return {
          reply:
            "Okay, I won't send that draft. You can say 'restart' to begin a new request.",
          newState: 'greeting',
          newContext: {},
        };
      }
      return {
        reply:
          "Please reply with **approve** to send, **edit** to make changes, or **cancel** to discard.",
        newState: 'awaiting_approval',
        newContext: context,
      };
    }

    case 'awaiting_edit': {
      // Lightweight edit: append the user's instruction note and redraft.
      const note = text;
      const draft = await draftMedicalRecordEmail({
        patientName: context.patientName,
        fromEmail: context.fromEmail,
        toEmail: context.toEmail,
        requesterName: (user.name || user.email) + ` (note from sender: ${note})`,
      });
      return {
        reply: 'Updated draft below — please review.',
        newState: 'awaiting_approval',
        newContext: {
          ...context,
          draftSubject: draft.subject,
          draftBody: draft.body,
        },
        action: {
          type: 'draft_ready',
          payload: {
            from: context.fromEmail,
            to: context.toEmail,
            subject: draft.subject,
            body: draft.body,
            patientName: context.patientName,
          },
        },
      };
    }

    case 'sent': {
      if (lower.startsWith('replied') || lower === 'mark replied' || lower === 'got reply') {
        return {
          reply:
            'Marked as replied — I will not send a reminder for this request.',
          newState: 'sent',
          newContext: context,
          action: { type: 'mark_replied', payload: { requestId: context.lastRequestId } },
        };
      }
      if (lower.startsWith('new') || lower.startsWith('another')) {
        return {
          reply: 'Sure — How can I help you with the next request?',
          newState: 'greeting',
          newContext: {},
        };
      }
      return {
        reply:
          "I've already sent that request. You can say **'mark replied'** if Dr. Yashar has responded, or **'new request'** to start another one.",
        newState: 'sent',
        newContext: context,
      };
    }

    default:
      return {
        reply: 'Let me restart. How can I help you?',
        newState: 'greeting',
        newContext: {},
      };
  }
}
