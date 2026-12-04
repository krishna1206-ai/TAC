// Booking SMS (and password reset codes) to clients through MSG91 (India, DLT-approved templates).
//
// Switched on by Vercel environment variables (never commit them):
//   MSG91_AUTH_KEY              your MSG91 auth key
//   MSG91_TEMPLATE_ACCEPTED     MSG91 template ids, one per message. A message whose
//   MSG91_TEMPLATE_DRIVER       template id is missing is simply not sent.
//   MSG91_TEMPLATE_PICKED
//   MSG91_TEMPLATE_DELIVERED
//   MSG91_TEMPLATE_CANCELLED
//   MSG91_TEMPLATE_RESET        forgot-password code for clients
//   MSG91_TEMPLATE_LOGIN        log-in code (Log in with OTP)
//   MSG91_API_URL               optional; default https://control.msg91.com/api/v5/flow
//
// Each template uses the variables named below (##id##, ##when## ...). In MSG91 the
// template text must match the DLT-approved text exactly. See README for the texts.
const DEFAULT_URL = 'https://control.msg91.com/api/v5/flow';

const EVENTS = {
  accepted: 'MSG91_TEMPLATE_ACCEPTED', // vars: id, when
  driver: 'MSG91_TEMPLATE_DRIVER', // vars: id, driver, phone
  picked: 'MSG91_TEMPLATE_PICKED', // vars: id, to
  delivered: 'MSG91_TEMPLATE_DELIVERED', // vars: id
  cancelled: 'MSG91_TEMPLATE_CANCELLED', // vars: id, reason
  reset: 'MSG91_TEMPLATE_RESET', // vars: otp
  login: 'MSG91_TEMPLATE_LOGIN', // vars: otp
};

/** "919876543210" for an Indian mobile in any common format, else ''. */
function smsNumber(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  return /^[6-9]\d{9}$/.test(d) ? '91' + d : '';
}

/** Which SMS settings are present (names only), for the admin panel. */
function smsStatus(env = process.env) {
  const key = Boolean((env.MSG91_AUTH_KEY || '').trim());
  const on = Object.keys(EVENTS).filter(e => key && (env[EVENTS[e]] || '').trim());
  return { configured: key, events: on };
}

/**
 * Sends one booking SMS. Never throws: returns 'sent', 'failed', 'off' (not set up
 * for this event) or 'no_number' (no valid Indian mobile for the client).
 */
async function sendSms(event, phone, vars, { env = process.env, fetchImpl = global.fetch } = {}) {
  const key = (env.MSG91_AUTH_KEY || '').trim();
  const template = (env[EVENTS[event]] || '').trim();
  if (!key || !template) return 'off';
  const mobiles = smsNumber(phone);
  if (!mobiles) return 'no_number';
  // DLT variables are short; keep each to 30 characters of plain text.
  const clean = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)]));
  try {
    const r = await fetchImpl((env.MSG91_API_URL || '').trim() || DEFAULT_URL, {
      method: 'POST',
      headers: { authkey: key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ template_id: template, short_url: '0', recipients: [{ mobiles, ...clean }] }),
      signal: AbortSignal.timeout(5000),
    });
    const data = await r.json().catch(() => ({}));
    if (r.ok && data.type !== 'error') return 'sent';
    console.error(`MSG91 ${event} SMS failed: HTTP ${r.status} ${String(data.message || '').slice(0, 200)}`);
    return 'failed';
  } catch (e) {
    console.error(`MSG91 ${event} SMS failed: ${e.name}`);
    return 'failed';
  }
}

module.exports = { sendSms, smsNumber, smsStatus, EVENTS };
