import { apiFetch } from './api.js';
import { requireSession } from './layout.js';
import { createEl, openModal, closeModal, showToast, setBanner } from './ui.js';

let editingId = null;
let canWrite = false;

async function init() {
  const user = await requireSession('clientes');
  if (!user) return;
  canWrite = ['GESTOR', 'ATENDENTE', 'ADMIN'].includes(user.perfil);

  const newBtn = document.getElementById('new-client-btn');
  if (!canWrite) newBtn.style.display = 'none';

  newBtn.addEventListener('click', () => openForm(null));
  document.getElementById('cliente-cancel-btn').addEventListener('click', () => closeModal('cliente-modal'));
  document.getElementById('cliente-form').addEventListener('submit', handleSubmit);

  let timer = null;
  document.getElementById('search-input').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => loadClientes(e.target.value.trim()), 250);
  });

  await loadClientes();
}

async function loadClientes(q = '') {
  try {
    const query = q ? `?q=${encodeURIComponent(q)}` : '';
    const res = await apiFetch(`/operacao/clientes${query}`);
    renderTable(res.data);
  } catch (err) {
    setBanner('clientes-banner', err.message, 'error');
  }
}

function renderTable(list) {
  const tbody = document.getElementById('clientes-tbody');
  tbody.innerHTML = '';
  if (!list || list.length === 0) {
    const tr = document.createElement('tr');
    const td = createEl('td', 'empty-state', 'Nenhum cliente encontrado.');
    td.colSpan = 7;
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  for (const c of list) {
    const tr = document.createElement('tr');
    tr.append(
      createEl('td', 'order-num', c.nome),
      createEl('td', '', c.telefone),
      createEl('td', '', c.email || '-'),
      createEl('td', '', c.nif || '-'),
      createEl('td', '', c.morada || '-'),
      createEl('td', '', String(c.total_ordens || 0))
    );

    const tdAct = document.createElement('td');
    const actions = createEl('div', 'actions-row');
    if (canWrite) {
      const editBtn = createEl('button', 'btn btn-sm', 'Editar');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => openForm(c));
      const newOrd = createEl('a', 'btn btn-sm btn-teal', '+ Ordem');
      newOrd.href = `nova-ordem.html?cliente_id=${encodeURIComponent(c.id)}`;
      actions.append(editBtn, newOrd);
    } else {
      actions.appendChild(createEl('span', 'cell-sub', 'Apenas leitura'));
    }
    tdAct.appendChild(actions);
    tr.appendChild(tdAct);
    tbody.appendChild(tr);
  }
}

function openForm(cliente) {
  editingId = cliente ? cliente.id : null;
  document.getElementById('cliente-modal-title').textContent = cliente ? 'Editar Cliente' : 'Novo Cliente';
  document.getElementById('cli-nome').value = cliente ? cliente.nome : '';
  document.getElementById('cli-telefone').value = cliente ? cliente.telefone : '';
  document.getElementById('cli-email').value = cliente && cliente.email ? cliente.email : '';
  document.getElementById('cli-nif').value = cliente && cliente.nif ? cliente.nif : '';
  document.getElementById('cli-morada').value = cliente && cliente.morada ? cliente.morada : '';
  document.getElementById('cli-notas').value = cliente && cliente.notas ? cliente.notas : '';
  openModal('cliente-modal');
}

async function handleSubmit(e) {
  e.preventDefault();
  const payload = {
    nome: document.getElementById('cli-nome').value.trim(),
    telefone: document.getElementById('cli-telefone').value.trim(),
    email: document.getElementById('cli-email').value.trim() || null,
    nif: document.getElementById('cli-nif').value.trim() || null,
    morada: document.getElementById('cli-morada').value.trim() || null,
    notas: document.getElementById('cli-notas').value.trim() || null,
  };

  try {
    if (editingId) {
      await apiFetch(`/operacao/clientes/${encodeURIComponent(editingId)}`, { method: 'PUT', body: payload });
      showToast('Cliente atualizado com sucesso.', 'success');
    } else {
      await apiFetch('/operacao/clientes', { method: 'POST', body: payload });
      showToast('Cliente registado com sucesso.', 'success');
    }
    closeModal('cliente-modal');
    await loadClientes(document.getElementById('search-input').value.trim());
  } catch (err) {
    showToast(err.message || 'Erro ao guardar cliente.', 'error');
  }
}

init();
