import { apiFetch } from './api.js';
import { getQueryParam, setBanner } from './ui.js';

const loginForm = document.getElementById('login-form');
const forgotForm = document.getElementById('forgot-form');
const resetForm = document.getElementById('reset-form');
const heading = document.getElementById('auth-heading');
const subtitle = document.getElementById('auth-subtitle');

function showView(view) {
  setBanner('auth-banner', '');
  loginForm.style.display = view === 'login' ? 'block' : 'none';
  forgotForm.style.display = view === 'forgot' ? 'block' : 'none';
  resetForm.style.display = view === 'reset' ? 'block' : 'none';

  if (view === 'login') {
    heading.textContent = 'Portal de Assistência Técnica';
    subtitle.textContent = 'Acesso reservado a Gestores, Atendentes e Técnicos.';
  } else if (view === 'forgot') {
    heading.textContent = 'Recuperar Palavra-passe';
    subtitle.textContent = 'O link de redefinição expira em poucos minutos e só pode ser usado uma vez.';
  } else {
    heading.textContent = 'Definir Nova Palavra-passe';
    subtitle.textContent = 'Use pelo menos 10 caracteres com maiúscula, minúscula, número e símbolo.';
  }
}

const resetToken = getQueryParam('reset_token');
if (resetToken) {
  showView('reset');
}

document.getElementById('show-forgot-btn').addEventListener('click', () => showView('forgot'));
document.getElementById('back-to-login-1').addEventListener('click', () => showView('login'));
document.getElementById('back-to-login-2').addEventListener('click', () => {
  window.history.replaceState({}, document.title, 'index.html');
  showView('login');
});

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  setBanner('auth-banner', '');
  const btn = document.getElementById('login-submit');
  btn.disabled = true;

  try {
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    await apiFetch('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    window.location.href = 'dashboard.html';
  } catch (err) {
    setBanner('auth-banner', err.message || 'Falha ao iniciar sessão.', 'error');
  } finally {
    btn.disabled = false;
  }
});

forgotForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  setBanner('auth-banner', '');
  try {
    const email = document.getElementById('forgot-email').value.trim();
    const res = await apiFetch('/auth/forgot-password', {
      method: 'POST',
      body: { email },
    });
    setBanner('auth-banner', res.message, 'success');
  } catch (err) {
    setBanner('auth-banner', err.message, 'error');
  }
});

resetForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  setBanner('auth-banner', '');
  const p1 = document.getElementById('new-password').value;
  const p2 = document.getElementById('confirm-password').value;
  if (p1 !== p2) {
    setBanner('auth-banner', 'As palavras-passe não coincidem.', 'error');
    return;
  }
  try {
    const res = await apiFetch('/auth/reset-password', {
      method: 'POST',
      body: { token: resetToken, nova_password: p1 },
    });
    window.history.replaceState({}, document.title, 'index.html');
    showView('login');
    setBanner('auth-banner', res.message, 'success');
  } catch (err) {
    setBanner('auth-banner', err.message, 'error');
  }
});
