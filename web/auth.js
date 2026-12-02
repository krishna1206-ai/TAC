// Shared helpers for the sign-up and log-in pages (no backend yet: submits are simulated).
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

// Simulated request with a spinner on the submit button.
function fakeSubmit(button, label, done) {
  button.disabled = true;
  button.innerHTML = '<span class="spinner" aria-label="Loading"></span>';
  setTimeout(() => {
    button.disabled = false;
    button.textContent = label;
    done();
  }, 900);
}
