// Funções utilitárias de interface com proteção estrita contra XSS

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const STATUS_INFO = {
  RECEBIDA: { label: 'Recebida', cls: 'badge-slate' },
  EM_DIAGNOSTICO: { label: 'Em Diagnóstico', cls: 'badge-purple' },
  AGUARDANDO_APROVACAO: { label: 'Aguardando Aprovação', cls: 'badge-purple' },
  AGUARDANDO_PECA: { label: 'Aguardando Peça', cls: 'badge-amber' },
  EM_REPARACAO: { label: 'Em Reparação', cls: 'badge-amber' },
  EM_EXECUCAO: { label: 'Em Execução', cls: 'badge-blue' },
  CONTROLO_QUALIDADE: { label: 'Controlo de Qualidade', cls: 'badge-purple' },
  PRONTO_LEVANTAMENTO: { label: 'Pronto para Levantamento', cls: 'badge-green' },
  ENTREGUE: { label: 'Entregue', cls: 'badge-green' },
  CANCELADA: { label: 'Cancelada', cls: 'badge-red' },
};

export const ROLE_LABELS = {
  ADMIN: 'Admin',
  GESTOR: 'Gestor',
  ATENDENTE: 'Atendente',
  TECNICO: 'Técnico',
};

export function renderStatusBadge(status) {
  const info = STATUS_INFO[status] || { label: status || '-', cls: 'badge-slate' };
  const span = document.createElement('span');
  span.className = `badge ${info.cls}`;
  span.textContent = info.label;
  return span;
}

export function formatMoney(value, currency = 'AOA') {
  const num = Number(value || 0);
  return `${num.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

export function formatDate(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function formatDateTime(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('pt-PT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function showToast(message, type = 'info') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 4200);
}

export function openModal(modalId) {
  const el = document.getElementById(modalId);
  if (el) el.classList.add('open');
}

export function closeModal(modalId) {
  const el = document.getElementById(modalId);
  if (el) el.classList.remove('open');
}

export function setBanner(containerId, message, type = 'error') {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!message) {
    el.innerHTML = '';
    return;
  }
  const div = document.createElement('div');
  div.className = `banner banner-${type}`;
  div.textContent = message;
  el.innerHTML = '';
  el.appendChild(div);
}

export function getQueryParam(name) {
  const params = new URLSearchParams(window.location.search);
  return params.get(name);
}

export function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function getInitials(name) {
  return String(name || 'SC')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}
