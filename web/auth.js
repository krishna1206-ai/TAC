// Shared helpers for the sign-up and log-in pages. Accounts live on the server (/api/auth).
const isEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
const isPhone = v => /^\+?[\d\s-]{10,15}$/.test(v.trim());

function setError(name, msg) {
  const field = document.querySelector(`[data-field="${name}"]`);
  if (!field) return;
  field.classList.toggle('invalid', !!msg);
  const err = field.querySelector('.err') || document.querySelector(`[data-err="${name}"]`);
  if (err) err.textContent = msg || '';
}

function showNotice(msg) {
  const n = document.getElementById('notice');
  n.textContent = msg;
  n.hidden = !msg;
}

// Show / Hide password toggles
document.querySelectorAll('.toggle').forEach(btn => {
  btn.addEventListener('click', () => {
    const input = btn.parentElement.querySelector('input');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.textContent = show ? 'Hide' : 'Show';
    btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });
});

// Sends { action, ...data } to /api/auth with a spinner on the button.
// Shows field errors (422/409) and messages; calls done() when signed in.
const SERVER_DOWN = "Can't reach the server. Check your connection and try again.";
async function submitAuth(button, label, body, done) {
  button.disabled = true;
  button.innerHTML = '<span class="spinner" aria-label="Loading"></span>';
  try {
    const res = await fetch('/api/auth', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    let data = {};
    try { data = await res.json(); } catch {}
    if (res.ok) return done(data);
    if (data.fields) Object.entries(data.fields).forEach(([k, v]) => setError(k, v));
    if (res.status === 401) showNotice('Email/phone or password is incorrect.');
    else if (data.error === 'otp_off') showNotice("Log in with OTP isn't available yet. Please use your password, or Forgot password?");
    else if (data.error === 'reset_off') showNotice("Password reset by SMS isn't available yet. Please contact TAC to reset your password.");
    else if (res.status === 503) showNotice("Accounts aren't set up on the server yet. Please try again later.");
    else if (!data.fields) showNotice('Something went wrong. Please try again.');
  } catch {
    showNotice(SERVER_DOWN);
  } finally {
    button.disabled = false;
    button.textContent = typeof label === 'function' ? label() : label; // a function: the label for the new state
  }
}
