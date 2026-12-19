'use strict';

const ROLES = Object.freeze({
  ADMIN: 'ADMIN',
  GESTOR: 'GESTOR',
  ATENDENTE: 'ATENDENTE',
  TECNICO: 'TECNICO',
});

const OPERATOR_ROLES = Object.freeze([ROLES.GESTOR, ROLES.ATENDENTE, ROLES.TECNICO]);
const ALL_ROLES = Object.freeze([ROLES.ADMIN, ROLES.GESTOR, ROLES.ATENDENTE, ROLES.TECNICO]);

const ORDER_TYPES = Object.freeze({
  PRESENCIAL: 'PRESENCIAL',
  REMOTA: 'REMOTA',
});

const ORDER_STATUS = Object.freeze({
  RECEBIDA: 'RECEBIDA',
  EM_DIAGNOSTICO: 'EM_DIAGNOSTICO',
  AGUARDANDO_APROVACAO: 'AGUARDANDO_APROVACAO',
  AGUARDANDO_PECA: 'AGUARDANDO_PECA',
  EM_REPARACAO: 'EM_REPARACAO',
  EM_EXECUCAO: 'EM_EXECUCAO',
  CONTROLO_QUALIDADE: 'CONTROLO_QUALIDADE',
  PRONTO_LEVANTAMENTO: 'PRONTO_LEVANTAMENTO',
  ENTREGUE: 'ENTREGUE',
  CANCELADA: 'CANCELADA',
});

const ORDER_PRIORITY = Object.freeze({
  BAIXA: 'BAIXA',
  NORMAL: 'NORMAL',
  ALTA: 'ALTA',
  URGENTE: 'URGENTE',
});

const REMOTE_TOOLS = Object.freeze(['ANYDESK', 'TEAMVIEWER', 'RUSTDESK', 'OUTRA']);
const REMOTE_STATUS = Object.freeze(['AGENDADA', 'EM_EXECUCAO', 'CONCLUIDA', 'CANCELADA']);

const ALLOWED_TRANSITIONS = Object.freeze({
  RECEBIDA: ['EM_DIAGNOSTICO', 'EM_EXECUCAO', 'CANCELADA'],
  EM_DIAGNOSTICO: ['AGUARDANDO_APROVACAO', 'AGUARDANDO_PECA', 'EM_REPARACAO', 'EM_EXECUCAO', 'CANCELADA'],
  AGUARDANDO_APROVACAO: ['AGUARDANDO_PECA', 'EM_REPARACAO', 'EM_EXECUCAO', 'CANCELADA'],
  AGUARDANDO_PECA: ['EM_REPARACAO', 'CANCELADA'],
  EM_REPARACAO: ['AGUARDANDO_PECA', 'CONTROLO_QUALIDADE', 'CANCELADA'],
  EM_EXECUCAO: ['CONTROLO_QUALIDADE', 'AGUARDANDO_APROVACAO', 'PRONTO_LEVANTAMENTO', 'CANCELADA'],
  CONTROLO_QUALIDADE: ['EM_REPARACAO', 'EM_EXECUCAO', 'PRONTO_LEVANTAMENTO'],
  PRONTO_LEVANTAMENTO: ['ENTREGUE', 'CONTROLO_QUALIDADE'],
  ENTREGUE: [],
  CANCELADA: [],
});

const STATUS_LABELS = Object.freeze({
  RECEBIDA: 'Recebida',
  EM_DIAGNOSTICO: 'Em Diagnóstico',
  AGUARDANDO_APROVACAO: 'Aguardando Aprovação',
  AGUARDANDO_PECA: 'Aguardando Peça',
  EM_REPARACAO: 'Em Reparação',
  EM_EXECUCAO: 'Em Execução',
  CONTROLO_QUALIDADE: 'Controlo de Qualidade',
  PRONTO_LEVANTAMENTO: 'Pronto para Levantamento',
  ENTREGUE: 'Entregue',
  CANCELADA: 'Cancelada',
});

const UPLOAD_ALLOWLIST = Object.freeze({
  RECEPCAO: {
    mimes: ['image/jpeg', 'image/png', 'image/webp'],
    exts: ['.jpg', '.jpeg', '.png', '.webp'],
  },
  REMOTO: {
    mimes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain'],
    exts: ['.jpg', '.jpeg', '.png', '.webp', '.pdf', '.txt'],
  },
  QC: {
    mimes: ['image/jpeg', 'image/png', 'image/webp'],
    exts: ['.jpg', '.jpeg', '.png', '.webp'],
  },
});

const CONFIG_ALLOWLIST_KEYS = Object.freeze([
  'nome_oficina',
  'taxa_iva_padrao',
  'mao_de_obra_padrao',
  'moeda',
  'garantia_padrao_dias',
  'sla_horas_normal',
  'sla_horas_urgente',
  'stock_alerta_ativo',
  'max_tentativas_login',
  'minutos_bloqueio_login',
  'permitir_tracking_qr',
]);

module.exports = {
  ROLES,
  OPERATOR_ROLES,
  ALL_ROLES,
  ORDER_TYPES,
  ORDER_STATUS,
  ORDER_PRIORITY,
  REMOTE_TOOLS,
  REMOTE_STATUS,
  ALLOWED_TRANSITIONS,
  STATUS_LABELS,
  UPLOAD_ALLOWLIST,
  CONFIG_ALLOWLIST_KEYS,
};
