import { apiFetch } from './api.js';
import { requireAdminSession } from './layout.js';
import { createEl, formatDateTime, showToast, setBanner } from './ui.js';

async function init() {
  const user = await requireAdminSession('logs');
  if (!user) return;

  document.getElementById('sev-filter').addEventListener('change', loadLogs);
  await Promise.all([loadAlertas(), loadLogs()]);
}

async function loadAlertas() {
  try {
    const res = await apiFetch('/admin/alertas');
    const tbody = document.getElementById('alertas-tbody');
    tbody.innerHTML = '';
    if (!res.data || res.data.length === 0) {
      const tr = document.createElement('tr');
      const td = createEl('td', 'empty-state', 'Sem alertas registados.');
      td.colSpan = 7;
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    for (const a of res.data) {
      const tr = document.createElement('tr');
      const tdSt = document.createElement('td');
      tdSt.appendChild(createEl('span', a.resolvido ? 'badge badge-green' : 'badge badge-red', a.resolvido ? 'Resolvido' : 'Aberto'));

      tr.append(
        createEl('td', '', formatDateTime(a.criado_em)),
        createEl('td', 'order-num', a.tipo),
        createEl('td', '', a.email_tentativa || a.utilizador_nome || '-'),
        createEl('td', '', a.ip_address || '-'),
        createEl('td', '', a.descricao),
        tdSt
      );

      const tdAct = document.createElement('td');
      if (!a.resolvido) {
        const btn = createEl('button', 'btn btn-sm btn-teal', 'Marcar Resolvido');
        btn.type = 'button';
        btn.addEventListener('click', () => resolveAlert(a.id));
        tdAct.appendChild(btn);
      } else {
        tdAct.textContent = '-';
      }
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    }
  } catch (err) {
    setBanner('logs-banner', err.message, 'error');
  }
}

async function loadLogs() {
  try {
    const sev = document.getElementById('sev-filter').value;
    const res = await apiFetch(`/admin/logs${sev ? `?severidade=${encodeURIComponent(sev)}` : ''}`);
    const tbody = document.getElementById('logs-tbody');
    tbody.innerHTML = '';

    for (const l of res.data) {
      const tr = document.createElement('tr');
      const sevCls = l.severidade === 'CRITICAL' ? 'badge-red' : l.severidade === 'WARNING' ? 'badge-amber' : 'badge-slate';
      const tdSev = document.createElement('td');
      tdSev.appendChild(createEl('span', `badge ${sevCls}`, l.severidade));

      tr.append(
        createEl('td', '', formatDateTime(l.criado_em)),
        createEl('td', 'order-num', l.acao),
        createEl('td', '', l.utilizador_nome || l.perfil || '-'),
        createEl('td', '', l.entidade ? `${l.entidade} #${l.entidade_id || ''}` : '-'),
        createEl('td', '', l.ip_address || '-'),
        tdSev
      );
      tbody.appendChild(tr);
    }
  } catch (err) {
    setBanner('logs-banner', err.message, 'error');
  }
}

async function resolveAlert(id) {
  try {
    await apiFetch(`/admin/alertas/${encodeURIComponent(id)}/resolver`, { method: 'PATCH' });
    showToast('Alerta marcado como resolvido.', 'success');
    await loadAlertas();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
