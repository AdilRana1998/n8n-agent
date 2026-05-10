import sgMail from '@sendgrid/mail';

const SENDGRID_API_KEY = process.env.SENDGRID_API_KEY;
const SIMULATE = process.env.EMAIL_SIMULATE === '1' || !SENDGRID_API_KEY;

if (SENDGRID_API_KEY) {
  sgMail.setApiKey(SENDGRID_API_KEY);
}

/**
 * Sends an email via SendGrid. If SENDGRID_API_KEY is not set OR
 * EMAIL_SIMULATE=1, the send is simulated (logged + returned as success)
 * so the POC is fully runnable without real credentials.
 */
export async function sendEmail({ from, to, subject, body }) {
  if (SIMULATE) {
    console.log('[email] SIMULATED SEND');
    console.log('  from:', from);
    console.log('  to:  ', to);
    console.log('  subj:', subject);
    console.log('  body:', body.slice(0, 120) + (body.length > 120 ? '…' : ''));
    return { simulated: true, id: `sim_${Date.now()}` };
  }

  const msg = {
    to,
    from, // NOTE: SendGrid requires the `from` address to be verified in your SendGrid account
    subject,
    text: body,
  };

  try {
    const [response] = await sgMail.send(msg);
    return {
      simulated: false,
      id: response.headers?.['x-message-id'] || `sg_${Date.now()}`,
      statusCode: response.statusCode,
    };
  } catch (err) {
    const detail = err?.response?.body || err.message;
    console.error('[email] SendGrid error:', detail);
    throw new Error(
      typeof detail === 'string' ? detail : 'SendGrid send failed (check API key & verified sender)'
    );
  }
}
