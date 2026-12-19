import { apiFetch, getDownloadUrl } from './api.js';
import { requireSession } from './layout.js';
import { createEl, renderStatusBadge, getQueryParam, setBanner, showToast } from './ui.js';

let currentOrderId = null;

async function init() {
  const user = await requireSession('nova-ordem');
  if (!user) return;

  const sel = document.getElementById('ordem-selector');
  sel.addEventListener('change', () => {
    if (sel.value) loadOrder(sel.value);
  });

  document.getElementById('upload-foto-form').addEventListener('submit', handleUpload);

  try {
    const res = await apiFetch('/operacao/ordens?tipo=PRESENCIAL');
    sel.innerHTML = '';
    if (!res.data || res.data.length === 0) {
      setBanner('recepcao-banner', 'Nenhuma ordem presencial registada.', 'warn');
      return;
    }
    for (const o of res.data) {
      const opt = document.createElement('option');
      opt.value = o.id;
      opt.textContent = `#${o.numero_ordem} — ${o.cliente_nome} (${o.equipamento_tipo})`;
      sel.appendChild(opt);
    }
    const pre = getQueryParam('id');
    currentOrderId = pre && res.data.some((x) => String(x.id) === String(pre)) ? pre : res.data[0].id;
    sel.value = currentOrderId;
    await loadOrder(currentOrderId);
  } catch (err) {
    setBanner('recepcao-banner', err.message, 'error');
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
    document.getElementById('recepcao-content').style.display = 'grid';
    document.getElementById('ord-title').textContent = `#${o.numero_ordem}`;

    const stHost = document.getElementById('ord-status');
    stHost.innerHTML = '';
    stHost.appendChild(renderStatusBadge(o.estado));

    document.getElementById('ord-cliente').textContent = `${o.cliente_nome} (${o.cliente_telefone})`;
    document.getElementById('ord-equipamento').textContent = `${o.equipamento_tipo} ${o.marca || ''} ${o.modelo || ''}`.trim();
    document.getElementById('ord-acessorios').textContent = o.acessorios || 'Nenhum';
    document.getElementById('ord-serial').textContent = o.numero_serie || '-';
    document.getElementById('ord-problema').textContent = o.problema_relatado;
    document.getElementById('ord-fisico').textContent = o.estado_fisico || '-';

    document.getElementById('qr-img').src = qrRes.data.qr_data_url;
    document.getElementById('qr-link').href = `tracking.html?token=${encodeURIComponent(qrRes.data.token)}`;

    const anexosHost = document.getElementById('anexos-list');
    anexosHost.innerHTML = '';
    if (!o.anexos || o.anexos.length === 0) {
      anexosHost.appendChild(createEl('div', 'empty-state', 'Ainda sem anexos registados.'));
    } else {
      for (const a of o.anexos) {
        const row = createEl('div', 'alert-row');
        const info = createEl('span', '', `${a.nome_original_seguro} (${Math.ceil(a.tamanho_bytes / 1024)} KB)`);
        const dl = createEl('a', 'btn btn-sm', 'Transferir');
        dl.href = getDownloadUrl(a.id);
        dl.rel = 'noopener noreferrer';
        row.append(info, dl);
        anexosHost.appendChild(row);
      }
    }
  } catch (err) {
    setBanner('recepcao-banner', err.message, 'error');
  }
}

async function handleUpload(e) {
  e.preventDefault();
  const input = document.getElementById('foto-input');
  if (!input.files || !input.files[0]) return;
  const fd = new FormData();
  fd.append('ficheiro', input.files[0]);

  try {
    await apiFetch(`/operacao/ordens/${encodeURIComponent(currentOrderId)}/anexos/recepcao`, {
      method: 'POST',
      body: fd,
    });
    input.value = '';
    showToast('Fotografia validada e guardada com segurança!', 'success');
    await loadOrder(currentOrderId);
  } catch (err) {
    showToast(err.message || 'Erro ao enviar fotografia.', 'error');
  }
}

init();
