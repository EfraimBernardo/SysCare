import { apiFetch } from './api.js';
import { requireSession, renderDonutSvg, setBellAlertCount } from './layout.js';
import { createEl, renderStatusBadge, openModal, closeModal, showToast, setBanner } from './ui.js';

const ICON_EYE = '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
const ICON_EDIT = '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>';
const ICON_QR = '<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="3" height="3"/><line x1="21" y1="14" x2="21" y2="17"/><line x1="17" y1="21" x2="21" y2="21"/></svg>';

function formatShortTech(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || '';
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

function makeIconBtn(tag, className, svgMarkup, label) {
  const el = document.createElement(tag);
  el.className = className;
  el.innerHTML = svgMarkup;
  const span = document.createElement('span');
  span.textContent = label;
  el.appendChild(span);
  return el;
}

async function init() {
  const user = await requireSession('dashboard');
  if (!user) return;

  document.getElementById('qr-close-btn').addEventListener('click', () => closeModal('qr-modal'));
  document.getElementById('qr-modal').addEventListener('click', (e) => {
    if (e.target.id === 'qr-modal') closeModal('qr-modal');
  });

  await loadDashboard();
}

async function loadDashboard() {
  try {
    const res = await apiFetch('/operacao/dashboard');
    const { kpis, modalidades, alertas_stock_lista, ordens_recentes } = res.data;

    document.getElementById('kpi-ativas').textContent = String(kpis.ordens_ativas);
    document.getElementById('kpi-hoje').textContent = String(kpis.abertas_hoje);
    document.getElementById('kpi-hoje-detalhe').textContent =
      `(${kpis.abertas_hoje_presencial} Presenciais, ${kpis.abertas_hoje_remota} Remotas)`;
    document.getElementById('kpi-prontas').textContent = String(kpis.prontas_entrega);
    document.getElementById('kpi-stock').textContent = String(kpis.alertas_stock);
    setBellAlertCount(kpis.alertas_stock);

    document.getElementById('pct-presencial').textContent = `${modalidades.pct_presencial}%`;
    document.getElementById('pct-remoto').textContent = `${modalidades.pct_remota}%`;
    document.getElementById('donut-container').innerHTML = renderDonutSvg(
      modalidades.pct_presencial,
      modalidades.pct_remota
    );

    renderStockAlerts(alertas_stock_lista);
    renderOrdersTable(ordens_recentes);
  } catch (err) {
    setBanner('dashboard-banner', err.message || 'Erro ao carregar indicadores.', 'error');
  }
}

function renderStockAlerts(items) {
  const host = document.getElementById('stock-alerts-list');
  host.innerHTML = '';
  if (!items || items.length === 0) {
    host.appendChild(createEl('div', 'empty-state', 'Sem alertas de stock baixo.'));
    return;
  }
  for (const item of items) {
    const row = createEl('div', 'alert-row');
    row.appendChild(createEl('span', '', item.nome));
    const isCrit = item.quantidade_stock <= 1;
    const meta = createEl(
      'span',
      `stock-meta ${isCrit ? 'crit' : 'warn'}`,
      isCrit ? `${item.quantidade_stock} un. - Crítico` : `${item.quantidade_stock} un. - Baixo`
    );
    row.appendChild(meta);
    host.appendChild(row);
  }
}

function renderOrdersTable(orders) {
  const tbody = document.getElementById('recent-orders-body');
  tbody.innerHTML = '';
  if (!orders || orders.length === 0) {
    const tr = document.createElement('tr');
    const td = createEl('td', 'empty-state', 'Nenhuma ordem de serviço encontrada.');
    td.colSpan = 7;
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  for (const o of orders) {
    const tr = document.createElement('tr');

    const tdNum = createEl('td', 'order-num', `#${o.numero_ordem}`);
    const tdCli = createEl('td', '', o.cliente_nome);

    const tdEq = document.createElement('td');
    tdEq.textContent = `${o.equipamento_tipo}${o.marca ? ` ${o.marca}` : ''}`;
    if (o.modelo) tdEq.appendChild(createEl('span', 'cell-sub', o.modelo));

    const tdMod = document.createElement('td');
    tdMod.textContent = o.tipo === 'PRESENCIAL' ? 'Presencial' : 'Remota';
    if (o.qr_token) tdMod.appendChild(createEl('span', 'cell-sub', '(QR Code Gerado)'));

    const tdTec = document.createElement('td');
    if (o.tecnico_nome) {
      tdTec.appendChild(createEl('span', '', 'Técnico:'));
      tdTec.appendChild(createEl('span', 'cell-sub', formatShortTech(o.tecnico_nome)));
    } else {
      tdTec.appendChild(createEl('span', 'cell-sub', 'Por atribuir'));
    }

    const tdStatus = document.createElement('td');
    if (o.estado === 'AGUARDANDO_PECA') {
      const stack = createEl('div', 'badge-stack');
      stack.appendChild(createEl('span', 'badge badge-amber', 'Em Reparação'));
      stack.appendChild(createEl('span', 'badge-note', '(Aguardando Peça)'));
      tdStatus.appendChild(stack);
    } else {
      tdStatus.appendChild(renderStatusBadge(o.estado));
    }

    const tdAct = document.createElement('td');
    const actions = createEl('div', 'actions-row');

    const viewBtn = makeIconBtn('a', 'btn btn-sm', ICON_EYE, 'Ver');
    viewBtn.href = `qualidade-entrega.html?id=${encodeURIComponent(o.id)}`;

    const editBtn = makeIconBtn('a', 'btn btn-sm', ICON_EDIT, 'Editar');
    editBtn.href = o.tipo === 'REMOTA'
      ? `remoto.html?ordem_id=${encodeURIComponent(o.id)}`
      : `tecnico-diagnostico.html?id=${encodeURIComponent(o.id)}`;

    const qrBtn = makeIconBtn('button', 'btn btn-sm', ICON_QR, 'QR Code');
    qrBtn.type = 'button';
    qrBtn.addEventListener('click', () => openQrModal(o.id));

    actions.append(viewBtn, editBtn, qrBtn);
    tdAct.appendChild(actions);

    tr.append(tdNum, tdCli, tdEq, tdMod, tdTec, tdStatus, tdAct);
    tbody.appendChild(tr);
  }
}

async function openQrModal(orderId) {
  try {
    const res = await apiFetch(`/operacao/ordens/${encodeURIComponent(orderId)}/qr`);
    document.getElementById('qr-order-number').textContent = `#${res.data.numero_ordem}`;
    document.getElementById('qr-image').src = res.data.qr_data_url;
    document.getElementById('qr-tracking-link').href = `tracking.html?token=${encodeURIComponent(res.data.token)}`;
    openModal('qr-modal');
  } catch (err) {
    showToast(err.message || 'Erro ao gerar QR Code.', 'error');
  }
}

init();
