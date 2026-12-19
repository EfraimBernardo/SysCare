import { apiFetch } from './api.js';
import { setBanner } from './ui.js';

document.getElementById('admin-login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  setBanner('admin-login-banner', '');
  const btn = document.getElementById('admin-login-submit');
  btn.disabled = true;

  try {
    await apiFetch('/auth/login', {
      method: 'POST',
      body: {
        email: document.getElementById('email').value.trim(),
        password: document.getElementById('password').value,
      },
    });
    window.location.href = 'dashboard.html';
  } catch (err) {
    setBanner('admin-login-banner', err.message || 'Acesso negado.', 'error');
  } finally {
    btn.disabled = false;
  }
});
