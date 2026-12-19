import { apiFetch } from './api.js';
import { requireSession } from './layout.js';
import { createEl, formatMoney, renderStatusBadge, getQueryParam, setBanner, showToast } from './ui.js';

let currentOrderId = null;
let currentUser = null;

async function init() {
  currentUser = await requireSession('dashboard');
  if (!currentUser) return;

  const sel = document.getElementById('ordem-selector');
  sel.addEventListener('change', () => { if (sel.value) loadOrder(sel.value); });
  document.getElementById('diag-form').addEventListener('submit', handleSaveDiag);
  document.getElementById('add-peca-form').addEventListener('submit', handleAddPeca);

  try {
    const [ordRes, pecasRes] = await Promise.all([
      apiFetch('/operacao/ordens'),
      apiFetch('/operacao/stock'),
    ]);

    const pecaSel = document.getElementById('peca-select');
    pecaSel.innerHTML = '';
    for (const p of pecasRes.data) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.nome} — ${formatMoney(p.preco_venda)} (stock: ${p.quantidade_stock})`;
      pecaSel.appendChild(opt);
    }

    sel.innerHTML = '';
    if (!ordRes.data || ordRes.data.length === 0) {
      setBanner('diag-banner', 'Nenhuma ordem atribuída disponível.', 'warn');
      return;
    }
    for (const o of ordRes.data) {
      const opt = document.createElement('option');
      opt.value = o.id;
      opt.textContent = `#${o.numero_ordem} — ${o.cliente_nome}`;
      sel.appendChild(opt);
    }
    const pre = getQueryParam('id');
    currentOrderId = pre && ordRes.data.some((x) => String(x.id) === String(pre)) ? pre : ordRes.data[0].id;
    sel.value = currentOrderId;
    await loadOrder(currentOrderId);
  } catch (err) {
    setBanner('diag-banner', err.message, 'error');
  }
}

async function loadOrder(id) {
  currentOrderId = id;
  try {
    const res = await apiFetch(`/operacao/ordens/${encodeURIComponent(id)}`);
    const o = res.data;
    document.getElementById('diag-content').style.display = 'grid';
    document.getElementById('diag-ord-title').textContent = `#${o.numero_ordem} — ${o.equipamento_tipo} ${o.marca || ''}`;
    const st = document.getElementById('diag-ord-status');
    st.innerHTML = '';
    st.appendChild(renderStatusBadge(o.estado));

    document.getElementById('diag-problema').textContent = o.problema_relatado;
    document.getElementById('diag-texto').value = o.diagnostico_tecnico || '';
    document.getElementById('solucao-texto').value = o.solucao_aplicada || '';
    document.getElementById('mao-de-obra').value = Number(o.mao_de_obra || 0);
    document.getElementById('mao-de-obra').disabled = !['GESTOR', 'ADMIN'].includes(currentUser.perfil);
    document.getElementById('novo-estado').value = '';
    document.getElementById('go-qc-link').href = `qualidade-entrega.html?id=${encodeURIComponent(o.id)}`;

    document.getElementById('tot-pecas').textContent = formatMoney(o.subtotal_pecas);
    document.getElementById('tot-mao').textContent = formatMoney(o.mao_de_obra);
    document.getElementById('tot-iva-label').textContent = `IVA (${Number(o.taxa_iva_percent || 14)}%)`;
    document.getElementById('tot-iva').textContent = formatMoney(o.valor_iva);
    document.getElementById('tot-final').textContent = formatMoney(o.total_final);

    const tbody = document.getElementById('ordem-pecas-tbody');
    tbody.innerHTML = '';
    if (!o.pecas || o.pecas.length === 0) {
      const tr = document.createElement('tr');
      const td = createEl('td', 'empty-state', 'Nenhuma peça aplicada.');
      td.colSpan = 6;
      tr.appendChild(td);
      tbody.appendChild(tr);
    } else {
      for (const p of o.pecas) {
        const tr = document.createElement('tr');
        tr.append(
          createEl('td', '', p.sku),
          createEl('td', '', p.peca_nome),
          createEl('td', '', String(p.quantidade)),
          createEl('td', '', formatMoney(p.preco_unitario_snapshot)),
          createEl('td', 'order-num', formatMoney(p.subtotal_snapshot))
        );
        const tdRem = document.createElement('td');
        if (['GESTOR', 'TECNICO', 'ADMIN'].includes(currentUser.perfil) && o.estado !== 'ENTREGUE') {
          const btn = createEl('button', 'btn btn-sm btn-danger', 'Estornar');
          btn.type = 'button';
          btn.addEventListener('click', () => handleRemovePeca(p.id));
          tdRem.appendChild(btn);
        }
        tr.appendChild(tdRem);
        tbody.appendChild(tr);
      }
    }
  } catch (err) {
    setBanner('diag-banner', err.message, 'error');
  }
}

async function handleSaveDiag(e) {
  e.preventDefault();
  try {
    const body = {
      diagnostico_tecnico: document.getElementById('diag-texto').value.trim() || null,
      solucao_aplicada: document.getElementById('solucao-texto').value.trim() || null,
    };
    if (['GESTOR', 'ADMIN'].includes(currentUser.perfil)) {
      body.mao_de_obra = Number(document.getElementById('mao-de-obra').value || 0);
    }
    await apiFetch(`/operacao/ordens/${encodeURIComponent(currentOrderId)}`, {
      method: 'PATCH',
      body,
    });
    const nextStatus = document.getElementById('novo-estado').value;
    if (nextStatus) {
      await apiFetch(`/operacao/ordens/${encodeURIComponent(currentOrderId)}/estado`, {
        method: 'PATCH',
        body: { estado: nextStatus, observacoes: 'Atualizado na consola técnica.' },
      });
    }
    showToast('Diagnóstico e totais recalculados com sucesso!', 'success');
    await loadOrder(currentOrderId);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleAddPeca(e) {
  e.preventDefault();
  try {
    await apiFetch(`/operacao/ordens/${encodeURIComponent(currentOrderId)}/pecas`, {
      method: 'POST',
      body: {
        peca_id: Number(document.getElementById('peca-select').value),
        quantidade: Number(document.getElementById('peca-qtd').value),
      },
    });
    showToast('Peça adicionada e stock debitado atomicamente!', 'success');
    await loadOrder(currentOrderId);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleRemovePeca(itemId) {
  try {
    await apiFetch(`/operacao/ordens/${encodeURIComponent(currentOrderId)}/pecas/${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
    });
    showToast('Peça estornada ao stock.', 'success');
    await loadOrder(currentOrderId);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
