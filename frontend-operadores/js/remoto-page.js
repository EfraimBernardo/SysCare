import { apiFetch } from './api.js';
import { requireSession } from './layout.js';
import { createEl, getQueryParam, openModal, closeModal, showToast, setBanner } from './ui.js';

let canOperate = false;
let uploadOrderId = null;

async function init() {
  const user = await requireSession('remoto');
  if (!user) return;
  canOperate = ['GESTOR', 'TECNICO', 'ADMIN'].includes(user.perfil);

  const newBtn = document.getElementById('new-remoto-btn');
  if (!canOperate) newBtn.style.display = 'none';

  newBtn.addEventListener('click', () => openNewModal());
  document.getElementById('remoto-close-btn').addEventListener('click', () => closeModal('remoto-modal'));
  document.getElementById('remoto-form').addEventListener('submit', handleCreate);
  document.getElementById('remoto-anexo-close-btn').addEventListener('click', () => closeModal('remoto-anexo-modal'));
  document.getElementById('remoto-anexo-form').addEventListener('submit', handleUploadAnexo);

  await loadSessoes();

  const preOrderId = getQueryParam('ordem_id');
  if (preOrderId && canOperate) {
    await openNewModal(preOrderId);
  }
}

async function loadSessoes() {
  try {
    const res = await apiFetch('/operacao/remoto');
    const tbody = document.getElementById('remoto-tbody');
    tbody.innerHTML = '';
    if (!res.data || res.data.length === 0) {
      const tr = document.createElement('tr');
      const td = createEl('td', 'empty-state', 'Nenhuma sessão remota registada.');
      td.colSpan = 8;
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    for (const s of res.data) {
      const tr = document.createElement('tr');
      tr.append(
        createEl('td', 'order-num', `#${s.numero_ordem}`),
        createEl('td', '', s.cliente_nome),
        createEl('td', '', s.ferramenta),
        createEl('td', '', s.identificador_mascarado || '-'),
        createEl('td', '', s.sistema_operativo || '-'),
        createEl('td', '', s.tecnico_nome || '-')
      );
      const tdSt = document.createElement('td');
      const cls = s.estado === 'CONCLUIDA' ? 'badge-green' : s.estado === 'EM_EXECUCAO' ? 'badge-blue' : s.estado === 'CANCELADA' ? 'badge-red' : 'badge-amber';
      tdSt.appendChild(createEl('span', `badge ${cls}`, s.estado));
      tr.appendChild(tdSt);

      const tdAct = document.createElement('td');
      const actions = createEl('div', 'actions-row');
      if (canOperate && s.estado === 'EM_EXECUCAO') {
        const doneBtn = createEl('button', 'btn btn-sm btn-teal', 'Concluir');
        doneBtn.type = 'button';
        doneBtn.addEventListener('click', () => updateEstado(s.id, 'CONCLUIDA'));
        actions.appendChild(doneBtn);
      } else if (canOperate && s.estado === 'AGENDADA') {
        const startBtn = createEl('button', 'btn btn-sm btn-primary', 'Iniciar');
        startBtn.type = 'button';
        startBtn.addEventListener('click', () => updateEstado(s.id, 'EM_EXECUCAO'));
        actions.appendChild(startBtn);
      }
      if (canOperate) {
        const anexoBtn = createEl('button', 'btn btn-sm', 'Anexo');
        anexoBtn.type = 'button';
        anexoBtn.addEventListener('click', () => {
          uploadOrderId = s.ordem_id;
          document.getElementById('remoto-anexo-title').textContent = `Anexo — #${s.numero_ordem}`;
          document.getElementById('remoto-anexo-form').reset();
          openModal('remoto-anexo-modal');
        });
        actions.appendChild(anexoBtn);
      } else {
        actions.appendChild(createEl('span', 'cell-sub', 'Leitura'));
      }
      tdAct.appendChild(actions);
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    }
  } catch (err) {
    setBanner('remoto-banner', err.message, 'error');
  }
}

async function openNewModal(preselectOrderId = null) {
  try {
    const res = await apiFetch('/operacao/ordens?tipo=REMOTA');
    const sel = document.getElementById('rem-ordem');
    sel.innerHTML = '';
    if (!res.data || res.data.length === 0) {
      showToast('Crie primeiro uma ordem de modalidade REMOTA.', 'error');
      return;
    }
    for (const o of res.data) {
      const opt = document.createElement('option');
      opt.value = o.id;
      opt.textContent = `#${o.numero_ordem} — ${o.cliente_nome}`;
      sel.appendChild(opt);
    }
    if (preselectOrderId && res.data.some((o) => String(o.id) === String(preselectOrderId))) {
      sel.value = String(preselectOrderId);
    }
    openModal('remoto-modal');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleUploadAnexo(e) {
  e.preventDefault();
  const input = document.getElementById('remoto-anexo-input');
  if (!uploadOrderId || !input.files || !input.files[0]) return;
  const fd = new FormData();
  fd.append('ficheiro', input.files[0]);
  try {
    await apiFetch(`/operacao/ordens/${encodeURIComponent(uploadOrderId)}/anexos/remoto`, {
      method: 'POST',
      body: fd,
    });
    closeModal('remoto-anexo-modal');
    showToast('Anexo remoto validado e guardado com segurança!', 'success');
  } catch (err) {
    showToast(err.message || 'Erro ao enviar anexo remoto.', 'error');
  }
}

async function handleCreate(e) {
  e.preventDefault();
  try {
    await apiFetch('/operacao/remoto', {
      method: 'POST',
      body: {
        ordem_id: Number(document.getElementById('rem-ordem').value),
        ferramenta: document.getElementById('rem-ferramenta').value,
        identificador: document.getElementById('rem-id').value.trim(),
        sistema_operativo: document.getElementById('rem-so').value.trim() || null,
        notas: document.getElementById('rem-notas').value.trim() || null,
        consentimento_cliente: document.getElementById('rem-consent').checked,
      },
    });
    closeModal('remoto-modal');
    showToast('Sessão remota registada com identificador mascarado.', 'success');
    await loadSessoes();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function updateEstado(id, estado) {
  try {
    await apiFetch(`/operacao/remoto/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { estado },
    });
    showToast('Estado da sessão atualizado.', 'success');
    await loadSessoes();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
