document.addEventListener('DOMContentLoaded', () => {
  // already signed in? go to the app
  fetch('/api/auth/me').then(r => { if (r.ok) location.href = '/app'; }).catch(() => {});

  const form = document.getElementById('login-form');
  const errBox = document.getElementById('login-error');
  const btn = document.getElementById('login-btn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    btn.disabled = true;
    btn.textContent = 'Signing in...';
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: document.getElementById('username').value.trim(),
          password: document.getElementById('password').value
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Login failed.');
      location.href = '/app';
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
      btn.disabled = false;
      btn.textContent = 'Sign in';
    }
  });

  document.querySelectorAll('.demo-btn').forEach(b => {
    b.addEventListener('click', () => {
      document.getElementById('username').value = b.dataset.u;
      document.getElementById('password').value = b.dataset.p;
      form.dispatchEvent(new Event('submit', { cancelable: true }));
    });
  });
});