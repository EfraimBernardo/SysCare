import { apiFetch } from './api.js';
import { getInitials, showToast } from './ui.js';

const LOGO_SVG = `
<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
</svg>`;

const ADMIN_NAV = [
  { key: 'dashboard', href: 'dashboard.html', label: 'Visão Geral', icon: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>' },
  { key: 'utilizadores', href: 'utilizadores.html', label: 'Utilizadores', icon: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/>' },
  { key: 'ordens', href: 'ordens.html', label: 'Todas as Ordens', icon: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>' },
  { key: 'logs', href: 'logs.html', label: 'Logs & Alertas', icon: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>' },
  { key: 'configuracoes', href: 'configuracoes.html', label: 'Configurações', icon: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>' },
];

export async function requireAdminSession(activeKey) {
  let user = null;
  try {
    const res = await apiFetch('/auth/me');
    user = res.user;
  } catch {
    window.location.href = 'index.html';
    return null;
  }

  if (user.perfil !== 'ADMIN') {
    window.location.href = 'index.html';
    return null;
  }

  const host = document.getElementById('app-header');
  if (host) {
    host.innerHTML = `
      <div class="topbar">
        <a href="dashboard.html" class="brand">
          <span class="brand-logo">${LOGO_SVG}</span>
          <span class="brand-name">SysCare</span>
          <span class="admin-badge">ADMIN ISOLADO</span>
          <span class="brand-divider"></span>
          <span class="brand-subtitle">Consola de Administração</span>
        </a>
        <div class="topbar-right">
          <button type="button" class="user-pill" id="admin-pill-btn" aria-expanded="false">
            <span class="user-avatar" id="admin-avatar" style="background:#DC2626;"></span>
            <span id="admin-user-name"></span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
          </button>
          <div class="user-menu" id="admin-user-menu" style="right:0;">
            <button type="button" id="admin-cp-btn">Alterar Palavra-passe</button>
            <button type="button" id="admin-logout-btn" class="danger">Terminar Sessão</button>
          </div>
        </div>
      </div>
      <nav class="subnav" aria-label="Navegação Admin">
        <div class="subnav-inner" id="admin-nav"></div>
      </nav>
    `;

    document.getElementById('admin-avatar').textContent = getInitials(user.nome);
    document.getElementById('admin-user-name').textContent = `Admin: ${user.nome}`;

    const navEl = document.getElementById('admin-nav');
    for (const item of ADMIN_NAV) {
      const a = document.createElement('a');
      a.href = item.href;
      a.className = `nav-link${item.key === activeKey ? ' active' : ''}`;
      a.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${item.icon}</svg>`;
      const span = document.createElement('span');
      span.textContent = item.label;
      a.appendChild(span);
      navEl.appendChild(a);
    }

    ensureAdminPasswordModal();
    if (user.deve_trocar_senha) {
      showToast('Por segurança, altere a palavra-passe temporária de administrador.', 'info');
    }

    const pillBtn = document.getElementById('admin-pill-btn');
    const menu = document.getElementById('admin-user-menu');
    pillBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = menu.classList.toggle('open');
      pillBtn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', () => menu.classList.remove('open'));
    document.getElementById('admin-cp-btn').addEventListener('click', () => {
      menu.classList.remove('open');
      const modal = document.getElementById('admin-cp-modal');
      if (modal) modal.classList.add('open');
    });

    document.getElementById('admin-logout-btn').addEventListener('click', async () => {
      try {
        await apiFetch('/auth/logout', { method: 'POST' });
      } catch {
        // segue para login
      }
      window.location.href = 'index.html';
    });
  }

  return user;
}

function ensureAdminPasswordModal() {
  if (document.getElementById('admin-cp-modal')) return;
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.id = 'admin-cp-modal';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.innerHTML = `
    <div class="modal" style="max-width:440px;">
      <div class="modal-header">
        <h3 class="card-title">Alterar Palavra-passe (ADMIN)</h3>
        <button type="button" class="btn btn-sm" id="acp-close-btn">Fechar</button>
      </div>
      <form id="acp-form">
        <div class="modal-body" style="display:flex;flex-direction:column;gap:12px;">
          <div class="form-group">
            <label class="form-label" for="acp-atual">Palavra-passe atual</label>
            <input class="form-input" type="password" id="acp-atual" required maxlength="128" autocomplete="current-password">
          </div>
          <div class="form-group">
            <label class="form-label" for="acp-nova">Nova palavra-passe (mín. 10, Aa1@)</label>
            <input class="form-input" type="password" id="acp-nova" required minlength="10" maxlength="128" autocomplete="new-password">
          </div>
          <div class="form-group">
            <label class="form-label" for="acp-conf">Confirmar nova palavra-passe</label>
            <input class="form-input" type="password" id="acp-conf" required minlength="10" maxlength="128" autocomplete="new-password">
          </div>
        </div>
        <div class="modal-footer">
          <button type="submit" class="btn btn-primary">Atualizar Palavra-passe</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(wrap);
  document.getElementById('acp-close-btn').addEventListener('click', () => wrap.classList.remove('open'));
  wrap.addEventListener('click', (e) => { if (e.target === wrap) wrap.classList.remove('open'); });
  document.getElementById('acp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const atual = document.getElementById('acp-atual').value;
    const nova = document.getElementById('acp-nova').value;
    const conf = document.getElementById('acp-conf').value;
    if (nova !== conf) {
      showToast('As novas palavras-passe não coincidem.', 'error');
      return;
    }
    try {
      const res = await apiFetch('/auth/change-password', {
        method: 'POST',
        body: { password_atual: atual, nova_password: nova },
      });
      showToast(res.message || 'Palavra-passe alterada.', 'success');
      setTimeout(() => { window.location.href = 'index.html'; }, 1000);
    } catch (err) {
      showToast(err.message || 'Erro ao alterar palavra-passe.', 'error');
    }
  });
}
