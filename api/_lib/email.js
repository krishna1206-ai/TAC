// Emails to clients through Resend (https://resend.com): password reset and log-in codes.
//
// Switched on by Vercel environment variables (never commit them):
//   RESEND_API_KEY   your Resend API key
//   EMAIL_FROM       sender, e.g. "TAC Logistics <no-reply@your-domain.in>" (a domain verified in Resend)
//   RESEND_API_URL   optional; default https://api.resend.com/emails
const DEFAULT_URL = 'https://api.resend.com/emails';

const isAddress = v => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(v || '').trim());

/** Whether email is set up (names only), for the admin panel. */
function emailStatus(env = process.env) {
  return { configured: Boolean((env.RESEND_API_KEY || '').trim() && (env.EMAIL_FROM || '').trim()) };
}

/** Sends one email. Never throws: returns 'sent', 'failed', 'off' or 'no_address'. */
async function sendEmail(to, subject, text, { env = process.env, fetchImpl = global.fetch } = {}) {
  const key = (env.RESEND_API_KEY || '').trim();
  const from = (env.EMAIL_FROM || '').trim();
  if (!key || !from) return 'off';
  if (!isAddress(to)) return 'no_address';
  try {
    const r = await fetchImpl((env.RESEND_API_URL || '').trim() || DEFAULT_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: [String(to).trim()], subject, text }),
      signal: AbortSignal.timeout(5000),
    });
    if (r.ok) return 'sent';
    const data = await r.json().catch(() => ({}));
    console.error(`Email failed: HTTP ${r.status} ${String(data.message || '').slice(0, 200)}`);
    return 'failed';
  } catch (e) {
    console.error(`Email failed: ${e.name}`);
    return 'failed';
  }
}

/** The password reset email. */
function resetEmail(code, minutes) {
  return {
    subject: `${code} is your TAC password reset code`,
    text: `Hello,\n\nYour TAC Logistics password reset code is ${code}. It is valid for ${minutes} minutes.\n\n`
      + "If you didn't ask to reset your password, you can ignore this email; your password stays the same.\n\n"
      + 'Do not share this code with anyone. TAC will never ask you for it.\n\nTAC Logistics',
  };
}

/** The log-in code email. */
function loginEmail(code, minutes) {
  return {
    subject: `${code} is your TAC log-in code`,
    text: `Hello,\n\nYour TAC Logistics log-in code is ${code}. It is valid for ${minutes} minutes.\n\n`
      + "If you didn't try to log in, you can ignore this email. Someone may have typed your email by mistake.\n\n"
      + 'Do not share this code with anyone. TAC will never ask you for it.\n\nTAC Logistics',
  };
}

module.exports = { sendEmail, emailStatus, resetEmail, loginEmail, isAddress };
