import { apiFetch } from './api.js';
import { requireAdminSession } from './layout.js';
import { createEl, formatMoney, renderStatusBadge, showToast, setBanner } from './ui.js';

async function init() {
  const user = await requireAdminSession('ordens');
  if (!user) return;

  let timer = null;
  document.getElementById('ord-q').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(loadOrdens, 250);
  });
  document.getElementById('ord-tipo').addEventListener('change', loadOrdens);

  await loadOrdens();
}

async function loadOrdens() {
  try {
    const params = new URLSearchParams();
    const q = document.getElementById('ord-q').value.trim();
    const tipo = document.getElementById('ord-tipo').value;
    if (q) params.set('q', q);
    if (tipo) params.set('tipo', tipo);

    const res = await apiFetch(`/admin/ordens${params.toString() ? `?${params.toString()}` : ''}`);
    const tbody = document.getElementById('adm-ordens-tbody');
    tbody.innerHTML = '';

    for (const o of res.data) {
      const tr = document.createElement('tr');
      const tdSt = document.createElement('td');
      tdSt.appendChild(renderStatusBadge(o.estado));

      const tdPago = document.createElement('td');
      tdPago.appendChild(createEl('span', o.pago ? 'badge badge-green' : 'badge badge-amber', o.pago ? 'Pago' : 'Pendente'));

      tr.append(
        createEl('td', 'order-num', `#${o.numero_ordem}`),
        createEl('td', '', o.cliente_nome),
        createEl('td', '', `${o.equipamento_tipo} ${o.marca || ''}`.trim()),
        createEl('td', '', o.tipo),
        createEl('td', '', o.tecnico_nome || 'Por atribuir'),
        tdSt,
        createEl('td', 'order-num', formatMoney(o.total_final)),
        tdPago
      );

      const tdAct = document.createElement('td');
      if (!['ENTREGUE', 'CANCELADA'].includes(o.estado)) {
        const cancelBtn = createEl('button', 'btn btn-sm btn-danger', 'Cancelar');
        cancelBtn.type = 'button';
        cancelBtn.addEventListener('click', () => cancelOrder(o.id));
        tdAct.appendChild(cancelBtn);
      } else {
        tdAct.textContent = '-';
      }
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    }
  } catch (err) {
    setBanner('ord-banner', err.message, 'error');
  }
}

async function cancelOrder(id) {
  try {
    await apiFetch(`/admin/ordens/${encodeURIComponent(id)}/estado`, {
      method: 'PATCH',
      body: { estado: 'CANCELADA', observacoes: 'Cancelada pela administração.' },
    });
    showToast('Ordem cancelada e registada em auditoria.', 'success');
    await loadOrdens();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
