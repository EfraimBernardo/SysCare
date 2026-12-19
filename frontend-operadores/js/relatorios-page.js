import { apiFetch } from './api.js';
import { requireSession } from './layout.js';
import { createEl, formatMoney, renderStatusBadge, setBanner } from './ui.js';

async function init() {
  const user = await requireSession('relatorios');
  if (!user) return;
  if (!['GESTOR', 'ADMIN'].includes(user.perfil)) {
    setBanner('rel-banner', 'Acesso restrito a Gestores.', 'error');
    return;
  }

  try {
    const res = await apiFetch('/operacao/relatorios');
    const { por_estado, por_modalidade, produtividade_tecnicos, pecas_mais_usadas } = res.data;

    const tbEstado = document.getElementById('rep-estado');
    for (const r of por_estado) {
      const tr = document.createElement('tr');
      const tdSt = document.createElement('td');
      tdSt.appendChild(renderStatusBadge(r.estado));
      tr.append(tdSt, createEl('td', '', String(r.quantidade)), createEl('td', 'order-num', formatMoney(r.valor_total)));
      tbEstado.appendChild(tr);
    }

    const tbMod = document.getElementById('rep-modalidade');
    for (const r of por_modalidade) {
      const tr = document.createElement('tr');
      tr.append(
        createEl('td', 'order-num', r.tipo),
        createEl('td', '', String(r.quantidade)),
        createEl('td', '', formatMoney(r.receita_paga)),
        createEl('td', '', formatMoney(r.valor_previsto))
      );
      tbMod.appendChild(tr);
    }

    const tbTec = document.getElementById('rep-tecnicos');
    for (const r of produtividade_tecnicos) {
      const tr = document.createElement('tr');
      tr.append(
        createEl('td', 'order-num', r.nome),
        createEl('td', '', String(r.total_atribuidas)),
        createEl('td', '', String(r.concluidas || 0))
      );
      tbTec.appendChild(tr);
    }

    const tbPecas = document.getElementById('rep-pecas');
    for (const r of pecas_mais_usadas) {
      const tr = document.createElement('tr');
      tr.append(
        createEl('td', '', r.sku),
        createEl('td', '', r.nome),
        createEl('td', '', String(r.total_unidades)),
        createEl('td', 'order-num', formatMoney(r.receita_pecas))
      );
      tbPecas.appendChild(tr);
    }
  } catch (err) {
    setBanner('rel-banner', err.message, 'error');
  }
}

init();
