import { apiFetch } from './api.js';
import { requireAdminSession } from './layout.js';
import { createEl, formatDateTime, formatMoney, setBanner } from './ui.js';

async function init() {
  const user = await requireAdminSession('dashboard');
  if (!user) return;

  try {
    const res = await apiFetch('/admin/overview');
    const { ordens, utilizadores, stock, seguranca, alertas_recentes, logs_recentes } = res.data;

    document.getElementById('adm-ativas').textContent = String(ordens.ordens_ativas || 0);
    document.getElementById('adm-total-ordens').textContent = `Total: ${ordens.total_ordens || 0}`;
    document.getElementById('adm-receita').textContent = formatMoney(ordens.receita_paga || 0);
    document.getElementById('adm-users').textContent = String(utilizadores.utilizadores_ativos || 0);
    document.getElementById('adm-bloqueados').textContent = `Bloqueados: ${utilizadores.contas_bloqueadas || 0}`;
    document.getElementById('adm-alertas').textContent = String(seguranca.alertas_seguranca_abertos || 0);
    document.getElementById('adm-stock').textContent = `Stock baixo: ${stock.alertas_stock || 0}`;

    const logsBody = document.getElementById('adm-logs-body');
    logsBody.innerHTML = '';
    for (const l of logs_recentes || []) {
      const tr = document.createElement('tr');
      const sevCls = l.severidade === 'CRITICAL' ? 'badge-red' : l.severidade === 'WARNING' ? 'badge-amber' : 'badge-slate';
      const tdSev = document.createElement('td');
      tdSev.appendChild(createEl('span', `badge ${sevCls}`, l.severidade));
      tr.append(
        createEl('td', '', formatDateTime(l.criado_em)),
        createEl('td', 'order-num', l.acao),
        createEl('td', '', l.utilizador_nome || l.perfil || '-'),
        createEl('td', '', l.ip_address || '-'),
        tdSev
      );
      logsBody.appendChild(tr);
    }

    const alertsHost = document.getElementById('adm-alerts-list');
    alertsHost.innerHTML = '';
    if (!alertas_recentes || alertas_recentes.length === 0) {
      alertsHost.appendChild(createEl('div', 'empty-state', 'Sem alertas de segurança.'));
    } else {
      for (const a of alertas_recentes) {
        const row = createEl('div', 'alert-row');
        const left = document.createElement('div');
        left.append(
          createEl('strong', '', a.tipo),
          createEl('span', 'cell-sub', `${a.ip_address || '-'} — ${a.descricao}`)
        );
        const badge = createEl('span', a.resolvido ? 'badge badge-green' : 'badge badge-red', a.resolvido ? 'OK' : 'Aberto');
        row.append(left, badge);
        alertsHost.appendChild(row);
      }
    }
  } catch (err) {
    setBanner('admin-dash-banner', err.message, 'error');
  }
}

init();
