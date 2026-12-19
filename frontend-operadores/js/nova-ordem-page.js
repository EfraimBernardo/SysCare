import { apiFetch } from './api.js';
import { requireSession } from './layout.js';
import { getQueryParam, setBanner, showToast } from './ui.js';

async function init() {
  const user = await requireSession('nova-ordem');
  if (!user) return;

  if (!['GESTOR', 'ATENDENTE', 'ADMIN'].includes(user.perfil)) {
    setBanner('ordem-banner', 'Apenas Atendentes e Gestores podem abrir novas ordens de serviço.', 'warn');
    document.getElementById('submit-ordem-btn').disabled = true;
    return;
  }

  const tipoParam = getQueryParam('tipo');
  const tipoSelect = document.getElementById('tipo');
  if (tipoParam === 'PRESENCIAL' || tipoParam === 'REMOTA') {
    tipoSelect.value = tipoParam;
  }

  const toggleChecklist = () => {
    document.getElementById('checklist-section').style.display =
      tipoSelect.value === 'PRESENCIAL' ? 'block' : 'none';
  };
  tipoSelect.addEventListener('change', toggleChecklist);
  toggleChecklist();

  try {
    const [cliRes, tecRes] = await Promise.all([
      apiFetch('/operacao/clientes'),
      apiFetch('/operacao/tecnicos'),
    ]);

    const cliSel = document.getElementById('cliente_id');
    cliSel.innerHTML = '';
    for (const c of cliRes.data) {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.nome} (${c.telefone})`;
      cliSel.appendChild(opt);
    }

    const preselectedCli = getQueryParam('cliente_id');
    if (preselectedCli) cliSel.value = preselectedCli;

    const tecSel = document.getElementById('tecnico_id');
    for (const t of tecRes.data) {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = `${t.nome}${t.especialidade ? ` — ${t.especialidade}` : ''}`;
      tecSel.appendChild(opt);
    }
  } catch (err) {
    setBanner('ordem-banner', err.message, 'error');
  }

  document.getElementById('nova-ordem-form').addEventListener('submit', handleSubmit);
}

async function handleSubmit(e) {
  e.preventDefault();
  setBanner('ordem-banner', '');
  const tipo = document.getElementById('tipo').value;
  const payload = {
    tipo,
    prioridade: document.getElementById('prioridade').value,
    cliente_id: Number(document.getElementById('cliente_id').value),
    tecnico_id: document.getElementById('tecnico_id').value ? Number(document.getElementById('tecnico_id').value) : null,
    equipamento_tipo: document.getElementById('equipamento_tipo').value.trim(),
    marca: document.getElementById('marca').value.trim() || null,
    modelo: document.getElementById('modelo').value.trim() || null,
    numero_serie: document.getElementById('numero_serie').value.trim() || null,
    acessorios: document.getElementById('acessorios').value.trim() || null,
    estado_fisico: document.getElementById('estado_fisico').value.trim() || null,
    previsao_entrega: document.getElementById('previsao_entrega').value || null,
    problema_relatado: document.getElementById('problema_relatado').value.trim(),
    checklist_recepcao:
      tipo === 'PRESENCIAL'
        ? {
            liga: document.getElementById('chk-liga').checked,
            ecra_intacto: document.getElementById('chk-ecra').checked,
            teclado_ok: document.getElementById('chk-teclado').checked,
            carregador_entregue: document.getElementById('chk-carregador').checked,
            bateria_carrega: document.getElementById('chk-bateria').checked,
          }
        : null,
  };

  try {
    const res = await apiFetch('/operacao/ordens', { method: 'POST', body: payload });
    showToast(`Ordem #${res.data.numero_ordem} criada com sucesso!`, 'success');
    const target = tipo === 'PRESENCIAL'
      ? `presencial-recepcao.html?id=${encodeURIComponent(res.data.id)}`
      : `remoto.html?ordem_id=${encodeURIComponent(res.data.id)}`;
    window.location.href = target;
  } catch (err) {
    setBanner('ordem-banner', err.message || 'Erro ao criar ordem.', 'error');
  }
}

init();
