import { API_BASE_URL } from './config.js';
import { createEl, formatDate, formatDateTime, getQueryParam, renderStatusBadge, setBanner } from './ui.js';

const form = document.getElementById('tracking-form');
const input = document.getElementById('token-input');

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  await lookup(input.value.trim());
});

const initialToken = getQueryParam('token');
if (initialToken) {
  input.value = initialToken;
  lookup(initialToken);
}

async function lookup(token) {
  setBanner('tracking-banner', '');
  document.getElementById('tracking-result').style.display = 'none';

  if (!/^[0-9a-f]{48}$/i.test(token)) {
    setBanner('tracking-banner', 'Código QR inválido. Deve conter 48 caracteres hexadecimais.', 'error');
    return;
  }

  try {
    const res = await fetch(`${API_BASE_URL}/public/tracking/${encodeURIComponent(token)}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.message || 'Ordem não encontrada.');

    const d = json.data;
    document.getElementById('tr-num').textContent = `#${d.numero_ordem}`;
    document.getElementById('tr-eq').textContent = d.equipamento;
    document.getElementById('tr-mod').textContent = d.modalidade === 'PRESENCIAL' ? 'Presencial' : 'Remota';
    const stHost = document.getElementById('tr-estado');
    stHost.innerHTML = '';
    stHost.appendChild(renderStatusBadge(d.estado));
    document.getElementById('tr-prev').textContent = d.previsao_entrega ? formatDate(d.previsao_entrega) : 'Em análise';
    document.getElementById('tr-pago').textContent = d.pago ? 'Confirmado' : 'Pendente';

    const tl = document.getElementById('tr-timeline');
    tl.innerHTML = '';
    for (const step of d.timeline || []) {
      const item = createEl('div', 'timeline-item');
      item.append(
        createEl('strong', '', step.label),
        createEl('span', 'cell-sub', formatDateTime(step.data))
      );
      tl.appendChild(item);
    }

    document.getElementById('tracking-result').style.display = 'block';
  } catch (err) {
    setBanner('tracking-banner', err.message, 'error');
  }
}
