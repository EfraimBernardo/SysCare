import { apiFetch } from './api.js';
import { requireSession } from './layout.js';
import { createEl, formatMoney, formatDateTime, renderStatusBadge, getQueryParam, setBanner, showToast } from './ui.js';

let currentOrderId = null;
let currentUser = null;

async function init() {
  currentUser = await requireSession('dashboard');
  if (!currentUser) return;

  const sel = document.getElementById('ordem-selector');
  sel.addEventListener('change', () => { if (sel.value) loadOrder(sel.value); });

  document.getElementById('qc-form').addEventListener('submit', (e) => {
    e.preventDefault();
    submitQc(true);
  });
  document.getElementById('qc-reprovar-btn').addEventListener('click', () => submitQc(false));
  document.getElementById('entrega-form').addEventListener('submit', handleEntrega);

  if (!['ADMIN', 'GESTOR', 'ATENDENTE'].includes(currentUser.perfil)) {
    document.getElementById('entrega-btn').disabled = true;
  }

  try {
    const res = await apiFetch('/operacao/ordens');
    sel.innerHTML = '';
    if (!res.data || res.data.length === 0) {
      setBanner('qc-banner', 'Nenhuma ordem disponível.', 'warn');
      return;
    }
    for (const o of res.data) {
      const opt = document.createElement('option');
      opt.value = o.id;
      opt.textContent = `#${o.numero_ordem} — ${o.cliente_nome}`;
      sel.appendChild(opt);
    }
    const pre = getQueryParam('id');
    currentOrderId = pre && res.data.some((x) => String(x.id) === String(pre)) ? pre : res.data[0].id;
    sel.value = currentOrderId;
    await loadOrder(currentOrderId);
  } catch (err) {
    setBanner('qc-banner', err.message, 'error');
  }
}

async function loadOrder(id) {
  currentOrderId = id;
  try {
    const [ordRes, qrRes] = await Promise.all([
      apiFetch(`/operacao/ordens/${encodeURIComponent(id)}`),
      apiFetch(`/operacao/ordens/${encodeURIComponent(id)}/qr`),
    ]);
    const o = ordRes.data;
    document.getElementById('qc-content').style.display = 'grid';
    document.getElementById('qc-ord-title').textContent = `#${o.numero_ordem}`;
    const stHost = document.getElementById('qc-ord-status');
    stHost.innerHTML = '';
    stHost.appendChild(renderStatusBadge(o.estado));

    document.getElementById('qc-cliente').textContent = o.cliente_nome;
    document.getElementById('qc-equipamento').textContent = `${o.equipamento_tipo} ${o.marca || ''} ${o.modelo || ''}`.trim();
    document.getElementById('qc-total').textContent = formatMoney(o.total_final);

    const pagoHost = document.getElementById('qc-pago');
    pagoHost.innerHTML = '';
    pagoHost.appendChild(createEl('span', o.pago ? 'badge badge-green' : 'badge badge-amber', o.pago ? 'Pago' : 'Pendente'));

    document.getElementById('qc-qr-img').src = qrRes.data.qr_data_url;
    document.getElementById('qc-qr-link').href = `tracking.html?token=${encodeURIComponent(qrRes.data.token)}`;

    const tl = document.getElementById('qc-timeline');
    tl.innerHTML = '';
    for (const h of o.historico || []) {
      const item = createEl('div', 'timeline-item');
      item.append(
        createEl('strong', '', h.estado_novo),
        createEl('span', 'cell-sub', `${formatDateTime(h.criado_em)} — ${h.utilizador_nome || 'Sistema'}`),
        createEl('div', '', h.observacoes || '')
      );
      tl.appendChild(item);
    }
  } catch (err) {
    setBanner('qc-banner', err.message, 'error');
  }
}

async function submitQc(aprovado) {
  try {
    await apiFetch(`/operacao/ordens/${encodeURIComponent(currentOrderId)}/qc`, {
      method: 'POST',
      body: {
        itens: {
          liga_corretamente: document.getElementById('qc-liga').checked,
          sistema_estavel: document.getElementById('qc-estavel').checked,
          temperatura_ok: document.getElementById('qc-temp').checked,
          limpeza_efetuada: document.getElementById('qc-limpeza').checked,
          dados_preservados: document.getElementById('qc-dados').checked,
          carregamento_testado: document.getElementById('qc-carga').checked,
        },
        aprovado,
        observacoes: document.getElementById('qc-obs').value.trim() || null,
      },
    });
    showToast(aprovado ? 'Controlo de qualidade aprovado!' : 'Reprovação QC registada.', aprovado ? 'success' : 'info');
    await loadOrder(currentOrderId);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleEntrega(e) {
  e.preventDefault();
  try {
    await apiFetch(`/operacao/ordens/${encodeURIComponent(currentOrderId)}/estado`, {
      method: 'PATCH',
      body: {
        estado: 'ENTREGUE',
        recebido_por_nome: document.getElementById('recebido-por').value.trim(),
        observacoes: 'Equipamento entregue ao cliente.',
      },
    });
    showToast('Entrega concluída com sucesso!', 'success');
    await loadOrder(currentOrderId);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
