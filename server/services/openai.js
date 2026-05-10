import OpenAI from 'openai';

const apiKey = process.env.OPENAI_API_KEY;
const client = apiKey ? new OpenAI({ apiKey }) : null;

const MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';

/**
 * Drafts a polite medical-records request email body and subject.
 * Falls back to a deterministic template if OPENAI_API_KEY is not set.
 */
export async function draftMedicalRecordEmail({
  patientName,
  fromEmail,
  toEmail,
  requesterName,
}) {
  if (!client) {
    return fallbackDraft({ patientName, fromEmail, toEmail, requesterName });
  }

  const prompt = `You are a healthcare administrative assistant. Draft a polite, professional email
requesting medical records for a patient. The email will be sent to a treating physician.

Patient name: ${patientName}
Requester (sender): ${requesterName || 'the patient'}
Sender email: ${fromEmail}
Recipient (Doctor) email: ${toEmail}

Return STRICT JSON only with keys "subject" and "body". The body should:
- be 4-7 short sentences
- briefly explain the request (medical records for the named patient)
- offer to provide signed authorization / HIPAA release if needed
- include a polite closing that mentions the sender's email for reply
- NOT invent a phone number or address
- NOT use markdown
`;

  try {
    const completion = await client.chat.completions.create({
      model: MODEL,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'You output strict JSON only.' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.4,
    });
    const text = completion.choices?.[0]?.message?.content || '{}';
    const parsed = JSON.parse(text);
    if (!parsed.subject || !parsed.body) throw new Error('LLM returned incomplete draft');
    return { subject: parsed.subject, body: parsed.body };
  } catch (err) {
    console.warn('[openai] draft failed, using fallback:', err.message);
    return fallbackDraft({ patientName, fromEmail, toEmail, requesterName });
  }
}

/**
 * Drafts a soft, friendly reminder email referencing the original request.
 */
export async function draftReminderEmail({ patientName, originalSubject, daysSince }) {
  if (!client) {
    return fallbackReminder({ patientName, originalSubject, daysSince });
  }
  const prompt = `Draft a soft, friendly follow-up reminder email to a doctor regarding a previously
sent medical records request. Tone: warm, brief, no pressure.

Patient: ${patientName}
Original subject: ${originalSubject}
Days since original email: ${daysSince}

Return STRICT JSON with keys "subject" and "body". Body 3-5 short sentences.`;

  try {
    const completion = await client.chat.completions.create({
      model: MODEL,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'You output strict JSON only.' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.4,
    });
    const text = completion.choices?.[0]?.message?.content || '{}';
    const parsed = JSON.parse(text);
    if (!parsed.subject || !parsed.body) throw new Error('LLM reminder draft incomplete');
    return { subject: parsed.subject, body: parsed.body };
  } catch (err) {
    console.warn('[openai] reminder failed, using fallback:', err.message);
    return fallbackReminder({ patientName, originalSubject, daysSince });
  }
}

function fallbackDraft({ patientName, fromEmail, requesterName }) {
  const subject = `Medical Records Request — ${patientName}`;
  const body = `Dear Dr. Yashar,

I hope this message finds you well. I am writing to formally request a copy of the medical records for ${patientName}. The records are needed for continuity of care and personal reference.

If a signed authorization or HIPAA release form is required, please let me know and I will provide it promptly. I'm happy to receive the records by secure email or any other method that is convenient for your office.

Please feel free to reply to this email at ${fromEmail} if you need any further information.

Thank you for your time and assistance.

Best regards,
${requesterName || patientName}`;
  return { subject, body };
}

function fallbackReminder({ patientName, originalSubject, daysSince }) {
  const subject = `Friendly reminder: ${originalSubject}`;
  const body = `Dear Dr. Yashar,

I hope you are doing well. I wanted to gently follow up on my previous email from ${daysSince} days ago regarding the medical records request for ${patientName}.

I completely understand things get busy — please let me know if you need any additional information or paperwork from my side.

Thank you again for your time.

Best regards`;
  return { subject, body };
}
