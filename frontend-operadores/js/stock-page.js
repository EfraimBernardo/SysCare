import { apiFetch } from './api.js';
import { requireSession } from './layout.js';
import { createEl, formatMoney, openModal, closeModal, showToast, setBanner } from './ui.js';

let canManage = false;
let movPecaId = null;

async function init() {
  const user = await requireSession('stock');
  if (!user) return;
  canManage = ['GESTOR', 'ADMIN'].includes(user.perfil);

  const newBtn = document.getElementById('new-peca-btn');
  if (!canManage) newBtn.style.display = 'none';

  newBtn.addEventListener('click', () => openModal('peca-modal'));
  document.getElementById('peca-close-btn').addEventListener('click', () => closeModal('peca-modal'));
  document.getElementById('mov-close-btn').addEventListener('click', () => closeModal('mov-modal'));
  document.getElementById('peca-form').addEventListener('submit', handleCreatePeca);
  document.getElementById('mov-form').addEventListener('submit', handleMov);

  let timer = null;
  document.getElementById('stock-search').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => loadStock(e.target.value.trim()), 250);
  });

  await loadStock();
}

async function loadStock(q = '') {
  try {
    const query = q ? `?q=${encodeURIComponent(q)}` : '';
    const res = await apiFetch(`/operacao/stock${query}`);
    const tbody = document.getElementById('stock-tbody');
    tbody.innerHTML = '';
    if (!res.data || res.data.length === 0) {
      const tr = document.createElement('tr');
      const td = createEl('td', 'empty-state', 'Nenhuma peça encontrada.');
      td.colSpan = 8;
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    for (const p of res.data) {
      const tr = document.createElement('tr');
      const tdStock = document.createElement('td');
      const cls = p.quantidade_stock <= 1 ? 'badge-red' : p.alerta_baixo ? 'badge-amber' : 'badge-green';
      tdStock.appendChild(createEl('span', `badge ${cls}`, `${p.quantidade_stock} un.`));

      tr.append(
        createEl('td', 'order-num', p.sku),
        createEl('td', '', p.nome),
        createEl('td', '', p.categoria),
        tdStock,
        createEl('td', '', `${p.stock_minimo} un.`),
        createEl('td', 'order-num', formatMoney(p.preco_venda)),
        createEl('td', '', p.localizacao || '-')
      );

      const tdAct = document.createElement('td');
      if (canManage) {
        const movBtn = createEl('button', 'btn btn-sm', 'Movimentar');
        movBtn.type = 'button';
        movBtn.addEventListener('click', () => {
          movPecaId = p.id;
          document.getElementById('mov-title').textContent = `Movimentar: ${p.nome}`;
          document.getElementById('mov-form').reset();
          openModal('mov-modal');
        });
        tdAct.appendChild(movBtn);
      } else {
        tdAct.appendChild(createEl('span', 'cell-sub', 'Leitura'));
      }
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    }
  } catch (err) {
    setBanner('stock-banner', err.message, 'error');
  }
}

async function handleCreatePeca(e) {
  e.preventDefault();
  try {
    await apiFetch('/operacao/stock', {
      method: 'POST',
      body: {
        sku: document.getElementById('p-sku').value.trim(),
        categoria: document.getElementById('p-cat').value.trim(),
        nome: document.getElementById('p-nome').value.trim(),
        quantidade_stock: Number(document.getElementById('p-qtd').value),
        stock_minimo: Number(document.getElementById('p-min').value),
        preco_custo: Number(document.getElementById('p-custo').value),
        preco_venda: Number(document.getElementById('p-venda').value),
        localizacao: document.getElementById('p-loc').value.trim() || null,
      },
    });
    closeModal('peca-modal');
    document.getElementById('peca-form').reset();
    showToast('Peça criada com sucesso.', 'success');
    await loadStock();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleMov(e) {
  e.preventDefault();
  try {
    await apiFetch(`/operacao/stock/${encodeURIComponent(movPecaId)}/movimento`, {
      method: 'POST',
      body: {
        tipo: document.getElementById('mov-tipo').value,
        quantidade: Number(document.getElementById('mov-qtd').value),
        motivo: document.getElementById('mov-motivo').value.trim(),
      },
    });
    closeModal('mov-modal');
    showToast('Stock atualizado atomicamente.', 'success');
    await loadStock();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
