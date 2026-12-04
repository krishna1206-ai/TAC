// Emails to clients: password reset and log-in codes. Through Brevo (https://www.brevo.com, free,
// no domain needed) or Resend (https://resend.com, needs your own domain).
//
// Switched on by Vercel environment variables (never commit them):
//   BREVO_API_KEY    your Brevo API key (used if set), or
//   RESEND_API_KEY   your Resend API key
//   EMAIL_FROM       sender, e.g. "TAC Logistics <you@gmail.com>": for Brevo a sender verified there;
//                    for Resend an address on a domain verified there
//   BREVO_API_URL, RESEND_API_URL   optional overrides (for tests)
const DEFAULT_URL = 'https://api.resend.com/emails';
const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

const isAddress = v => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(v || '').trim());

/** Brevo if its key is set, else Resend, else none. */
const provider = env => ((env.BREVO_API_KEY || '').trim() ? 'brevo' : (env.RESEND_API_KEY || '').trim() ? 'resend' : '');

/** Whether email is set up (names only), for the admin panel. */
function emailStatus(env = process.env) {
  const p = provider(env);
  return { configured: Boolean(p && (env.EMAIL_FROM || '').trim()), ...(p ? { provider: p } : {}) };
}

/** "TAC Logistics <a@b.in>" -> { name: 'TAC Logistics', email: 'a@b.in' }; a bare address works too. */
function parseFrom(from) {
  const m = from.match(/^\s*(.*?)\s*<([^<>]+)>\s*$/);
  return m ? { name: m[1].replace(/^"|"$/g, '') || 'TAC Logistics', email: m[2].trim() } : { name: 'TAC Logistics', email: from.trim() };
}

/** The HTTP request for each provider. */
function request(p, env, from, to, subject, text) {
  if (p === 'brevo') {
    return [(env.BREVO_API_URL || '').trim() || BREVO_URL, {
      headers: { 'api-key': env.BREVO_API_KEY.trim(), 'content-type': 'application/json', accept: 'application/json' },
      body: { sender: parseFrom(from), to: [{ email: to }], subject, textContent: text },
    }];
  }
  return [(env.RESEND_API_URL || '').trim() || DEFAULT_URL, {
    headers: { authorization: `Bearer ${env.RESEND_API_KEY.trim()}`, 'content-type': 'application/json' },
    body: { from, to: [to], subject, text },
  }];
}

/** Sends one email. Never throws: returns 'sent', 'failed', 'off' or 'no_address'. */
async function sendEmail(to, subject, text, { env = process.env, fetchImpl = global.fetch } = {}) {
  const p = provider(env);
  const from = (env.EMAIL_FROM || '').trim();
  if (!p || !from) return 'off';
  if (!isAddress(to)) return 'no_address';
  try {
    const [url, { headers, body }] = request(p, env, from, String(to).trim(), subject, text);
    const r = await fetchImpl(url, {
      method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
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
