import { apiFetch } from './api.js';
import { requireAdminSession } from './layout.js';
import { createEl, showToast, setBanner } from './ui.js';

async function init() {
  const user = await requireAdminSession('configuracoes');
  if (!user) return;
  await loadConfigs();
}

async function loadConfigs() {
  try {
    const res = await apiFetch('/admin/configuracoes');
    const tbody = document.getElementById('cfg-tbody');
    tbody.innerHTML = '';

    for (const c of res.data) {
      const tr = document.createElement('tr');
      const input = document.createElement(c.tipo === 'BOOLEAN' ? 'select' : 'input');
      input.className = c.tipo === 'BOOLEAN' ? 'form-select' : 'form-input';
      input.style.maxWidth = '220px';

      if (c.tipo === 'BOOLEAN') {
        const o1 = document.createElement('option');
        o1.value = 'true'; o1.textContent = 'true';
        const o2 = document.createElement('option');
        o2.value = 'false'; o2.textContent = 'false';
        input.append(o1, o2);
        input.value = c.valor === 'true' ? 'true' : 'false';
      } else {
        input.type = c.tipo === 'NUMBER' ? 'number' : 'text';
        input.value = c.valor;
      }

      const tdVal = document.createElement('td');
      tdVal.appendChild(input);

      const tdAct = document.createElement('td');
      const saveBtn = createEl('button', 'btn btn-sm btn-primary', 'Guardar');
      saveBtn.type = 'button';
      saveBtn.addEventListener('click', () => saveConfig(c.chave, input.value));
      tdAct.appendChild(saveBtn);

      tr.append(
        createEl('td', 'order-num', c.chave),
        createEl('td', '', c.descricao),
        createEl('td', '', c.tipo),
        tdVal,
        tdAct
      );
      tbody.appendChild(tr);
    }
  } catch (err) {
    setBanner('cfg-banner', err.message, 'error');
  }
}

async function saveConfig(chave, valor) {
  try {
    await apiFetch(`/admin/configuracoes/${encodeURIComponent(chave)}`, {
      method: 'PUT',
      body: { valor },
    });
    showToast(`Configuração "${chave}" atualizada.`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
