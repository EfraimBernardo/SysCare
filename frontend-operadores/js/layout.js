import { apiFetch } from './api.js';
import { ROLE_LABELS, getInitials, showToast } from './ui.js';

const LOGO_SVG = `
<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
  <path d="m14 14 7 7"/>
  <path d="m5 5 5 5"/>
</svg>`;

const NAV_ITEMS = [
  { key: 'dashboard', href: 'dashboard.html', label: 'Painel Principal', icon: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>' },
  { key: 'clientes', href: 'clientes.html', label: 'Clientes', icon: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>' },
  { key: 'nova-ordem', href: 'nova-ordem.html', label: 'Nova Ordem', icon: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>' },
  { key: 'remoto', href: 'remoto.html', label: 'Suporte Remoto', icon: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>' },
  { key: 'stock', href: 'stock.html', label: 'Stock de Peças', icon: '<path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>' },
  { key: 'relatorios', href: 'relatorios.html', label: 'Relatórios', icon: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>', roles: ['GESTOR', 'ADMIN'] },
];

export async function requireSession(activeNavKey) {
  let user = null;
  try {
    const res = await apiFetch('/auth/me');
    user = res.user;
  } catch {
    window.location.href = 'index.html';
    return null;
  }

  if (user.perfil === 'ADMIN') {
    showToast('Contas ADMIN devem utilizar o painel administrativo isolado.', 'error');
    window.location.href = 'index.html';
    return null;
  }

  renderHeader(user, activeNavKey);
  return user;
}

function renderHeader(user, activeNavKey) {
  const host = document.getElementById('app-header');
  if (!host) return;

  const filteredNav = NAV_ITEMS.filter((i) => !i.roles || i.roles.includes(user.perfil));
  const roleLabel = ROLE_LABELS[user.perfil] || user.perfil;

  host.innerHTML = `
    <div class="topbar">
      <a href="dashboard.html" class="brand">
        <span class="brand-logo">${LOGO_SVG}</span>
        <span class="brand-name">SysCare</span>
        <span class="brand-divider"></span>
        <span class="brand-subtitle">Assistência Técnica</span>
      </a>
      <div class="topbar-right">
        <button type="button" class="user-pill" id="user-pill-btn" aria-expanded="false">
          <span class="user-avatar" id="header-avatar"></span>
          <span id="header-user-label"></span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="user-menu" id="user-menu">
          <a href="qualidade-entrega.html">Qualidade &amp; Entrega</a>
          <a href="presencial-recepcao.html">Receção Presencial</a>
          <a href="tecnico-diagnostico.html">Diagnóstico Técnico</a>
          <button type="button" id="change-pass-btn">Alterar Palavra-passe</button>
          <button type="button" id="logout-btn" class="danger">Terminar Sessão</button>
        </div>
        <a href="stock.html" class="bell-btn" id="header-bell-btn" title="Alertas de Stock" aria-label="Alertas de Stock">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
          <span class="bell-dot" id="header-bell-dot" style="display:none;"></span>
        </a>
      </div>
    </div>
    <nav class="subnav" aria-label="Navegação Principal">
      <div class="subnav-inner" id="subnav-links"></div>
    </nav>
  `;

  // Modal reutilizável para alteração segura de palavra-passe
  ensureChangePasswordModal();

  // Atualiza ponto de alerta do sino de forma dinâmica
  apiFetch('/operacao/stock/alertas')
    .then((r) => {
      const count = (r && r.data ? r.data.length : 0);
      setBellAlertCount(count);
    })
    .catch(() => { /* silencioso */ });

  if (user.deve_trocar_senha) {
    showToast('Por segurança, altere a sua palavra-passe temporária.', 'info');
  }

  // Texto dinâmico inserido via textContent (seguro contra XSS)
  document.getElementById('header-avatar').textContent = getInitials(user.nome);
  document.getElementById('header-user-label').textContent = `${roleLabel}: ${user.nome}`;

  const navContainer = document.getElementById('subnav-links');
  for (const item of filteredNav) {
    const a = document.createElement('a');
    a.href = item.href;
    a.className = `nav-link${item.key === activeNavKey ? ' active' : ''}`;
    a.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${item.icon}</svg>`;
    const span = document.createElement('span');
    span.textContent = item.label;
    a.appendChild(span);
    navContainer.appendChild(a);
  }

  const pillBtn = document.getElementById('user-pill-btn');
  const menu = document.getElementById('user-menu');
  pillBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.classList.toggle('open');
    pillBtn.setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('click', () => menu.classList.remove('open'));

  document.getElementById('change-pass-btn').addEventListener('click', () => {
    menu.classList.remove('open');
    const modal = document.getElementById('change-pass-modal');
    if (modal) modal.classList.add('open');
  });

  document.getElementById('logout-btn').addEventListener('click', async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignora falha de rede ao limpar sessão local
    }
    window.location.href = 'index.html';
  });
}

export function setBellAlertCount(count) {
  const dot = document.getElementById('header-bell-dot');
  const btn = document.getElementById('header-bell-btn');
  if (!dot || !btn) return;
  if (count > 0) {
    dot.style.display = 'block';
    btn.title = `${count} alerta(s) de stock baixo`;
  } else {
    dot.style.display = 'none';
    btn.title = 'Sem alertas de stock';
  }
}

function ensureChangePasswordModal() {
  if (document.getElementById('change-pass-modal')) return;
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.id = 'change-pass-modal';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.innerHTML = `
    <div class="modal" style="max-width:440px;">
      <div class="modal-header">
        <h3 class="card-title">Alterar Palavra-passe</h3>
        <button type="button" class="btn btn-sm" id="cp-close-btn">Fechar</button>
      </div>
      <form id="cp-form">
        <div class="modal-body" style="display:flex;flex-direction:column;gap:12px;">
          <div id="cp-banner"></div>
          <div class="form-group">
            <label class="form-label" for="cp-atual">Palavra-passe atual</label>
            <input class="form-input" type="password" id="cp-atual" required maxlength="128" autocomplete="current-password">
          </div>
          <div class="form-group">
            <label class="form-label" for="cp-nova">Nova palavra-passe (mín. 10, Aa1@)</label>
            <input class="form-input" type="password" id="cp-nova" required minlength="10" maxlength="128" autocomplete="new-password">
          </div>
          <div class="form-group">
            <label class="form-label" for="cp-conf">Confirmar nova palavra-passe</label>
            <input class="form-input" type="password" id="cp-conf" required minlength="10" maxlength="128" autocomplete="new-password">
          </div>
        </div>
        <div class="modal-footer">
          <button type="submit" class="btn btn-primary">Atualizar Palavra-passe</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(wrap);
  document.getElementById('cp-close-btn').addEventListener('click', () => wrap.classList.remove('open'));
  wrap.addEventListener('click', (e) => { if (e.target === wrap) wrap.classList.remove('open'); });
  document.getElementById('cp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const atual = document.getElementById('cp-atual').value;
    const nova = document.getElementById('cp-nova').value;
    const conf = document.getElementById('cp-conf').value;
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

export function renderDonutSvg(pctPresencial, pctRemota) {
  const r = 38;
  const c = 2 * Math.PI * r;
  const presLen = (c * Math.max(0, Math.min(100, pctPresencial))) / 100;
  const remLen = c - presLen;

  return `
    <svg width="96" height="96" viewBox="0 0 100 100" aria-label="Resumo de Modalidades">
      <circle cx="50" cy="50" r="${r}" fill="none" stroke="#E2E8F0" stroke-width="14"/>
      <circle cx="50" cy="50" r="${r}" fill="none" stroke="#60A5FA" stroke-width="14"
              stroke-dasharray="${remLen} ${c}" stroke-dashoffset="-${presLen}" transform="rotate(-90 50 50)"/>
      <circle cx="50" cy="50" r="${r}" fill="none" stroke="#2563EB" stroke-width="14"
              stroke-dasharray="${presLen} ${c}" transform="rotate(-90 50 50)"/>
    </svg>
  `;
}
