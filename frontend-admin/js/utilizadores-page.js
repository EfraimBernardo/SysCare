import { apiFetch } from './api.js';
import { requireAdminSession } from './layout.js';
import { createEl, formatDateTime, openModal, closeModal, showToast, setBanner } from './ui.js';

async function init() {
  const user = await requireAdminSession('utilizadores');
  if (!user) return;

  document.getElementById('new-user-btn').addEventListener('click', () => openModal('user-modal'));
  document.getElementById('user-close-btn').addEventListener('click', () => closeModal('user-modal'));
  document.getElementById('user-form').addEventListener('submit', handleCreate);

  await loadUsers();
}

async function loadUsers() {
  try {
    const res = await apiFetch('/admin/utilizadores');
    const tbody = document.getElementById('users-tbody');
    tbody.innerHTML = '';

    for (const u of res.data) {
      const tr = document.createElement('tr');
      const tdPerfil = document.createElement('td');
      tdPerfil.appendChild(createEl('span', u.perfil === 'ADMIN' ? 'badge badge-red' : 'badge badge-blue', u.perfil));

      const locked = u.bloqueado_ate && new Date(u.bloqueado_ate).getTime() > Date.now();
      const tdEstado = document.createElement('td');
      tdEstado.appendChild(
        createEl(
          'span',
          !u.ativo ? 'badge badge-slate' : locked ? 'badge badge-amber' : 'badge badge-green',
          !u.ativo ? 'Inativo' : locked ? 'Bloqueado' : 'Ativo'
        )
      );

      tr.append(
        createEl('td', 'order-num', u.nome),
        createEl('td', '', u.email),
        tdPerfil,
        tdEstado,
        createEl('td', '', u.ultimo_login_em ? formatDateTime(u.ultimo_login_em) : '-'),
        createEl('td', '', u.ultimo_login_ip || '-')
      );

      const tdAct = document.createElement('td');
      const actions = createEl('div', 'actions-row');

      if (locked) {
        const unlockBtn = createEl('button', 'btn btn-sm btn-teal', 'Desbloquear');
        unlockBtn.type = 'button';
        unlockBtn.addEventListener('click', () => patchUser(u.id, { desbloquear: true }, 'Conta desbloqueada.'));
        actions.appendChild(unlockBtn);
      }

      const toggleBtn = createEl('button', 'btn btn-sm', u.ativo ? 'Desativar' : 'Ativar');
      toggleBtn.type = 'button';
      toggleBtn.addEventListener('click', () => patchUser(u.id, { ativo: !u.ativo }, 'Estado atualizado.'));

      const revokeBtn = createEl('button', 'btn btn-sm btn-danger', 'Revogar Sessões');
      revokeBtn.type = 'button';
      revokeBtn.addEventListener('click', () => revokeSessions(u.id));

      actions.append(toggleBtn, revokeBtn);
      tdAct.appendChild(actions);
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    }
  } catch (err) {
    setBanner('users-banner', err.message, 'error');
  }
}

async function handleCreate(e) {
  e.preventDefault();
  try {
    await apiFetch('/admin/utilizadores', {
      method: 'POST',
      body: {
        nome: document.getElementById('u-nome').value.trim(),
        email: document.getElementById('u-email').value.trim(),
        perfil: document.getElementById('u-perfil').value,
        telefone: document.getElementById('u-tel').value.trim() || null,
        especialidade: document.getElementById('u-esp').value.trim() || null,
        password: document.getElementById('u-pass').value,
      },
    });
    closeModal('user-modal');
    document.getElementById('user-form').reset();
    showToast('Utilizador criado com sucesso.', 'success');
    await loadUsers();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function patchUser(id, body, successMsg) {
  try {
    await apiFetch(`/admin/utilizadores/${encodeURIComponent(id)}`, { method: 'PATCH', body });
    showToast(successMsg, 'success');
    await loadUsers();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function revokeSessions(id) {
  try {
    await apiFetch(`/admin/utilizadores/${encodeURIComponent(id)}/revogar-sessoes`, { method: 'POST' });
    showToast('Todas as sessões foram revogadas.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
