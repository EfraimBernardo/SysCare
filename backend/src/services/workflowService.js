'use strict';

const { ALLOWED_TRANSITIONS, ROLES, STATUS_LABELS } = require('../config/constants');
const { AppError } = require('../utils/errors');
const { roundMoney } = require('../utils/security');

async function getSystemTaxRate(connOrDb) {
  const executor = connOrDb.execute ? connOrDb.execute.bind(connOrDb) : connOrDb.query.bind(connOrDb);
  const res = await executor("SELECT valor FROM configuracoes_sistema WHERE chave = 'taxa_iva_padrao' LIMIT 1");
  const rows = Array.isArray(res[0]) ? res[0] : res;
  if (rows && rows[0] && Number.isFinite(Number(rows[0].valor))) {
    return roundMoney(Number(rows[0].valor));
  }
  return 14.0;
}

async function getDefaultLaborFee(connOrDb) {
  const executor = connOrDb.execute ? connOrDb.execute.bind(connOrDb) : connOrDb.query.bind(connOrDb);
  const res = await executor("SELECT valor FROM configuracoes_sistema WHERE chave = 'mao_de_obra_padrao' LIMIT 1");
  const rows = Array.isArray(res[0]) ? res[0] : res;
  if (rows && rows[0] && Number.isFinite(Number(rows[0].valor))) {
    return roundMoney(Number(rows[0].valor));
  }
  return 15000.0;
}

async function getDefaultWarrantyDays(connOrDb) {
  const executor = connOrDb.execute ? connOrDb.execute.bind(connOrDb) : connOrDb.query.bind(connOrDb);
  const res = await executor("SELECT valor FROM configuracoes_sistema WHERE chave = 'garantia_padrao_dias' LIMIT 1");
  const rows = Array.isArray(res[0]) ? res[0] : res;
  if (rows && rows[0] && Number.isFinite(Number(rows[0].valor))) {
    return Number.parseInt(rows[0].valor, 10);
  }
  return 90;
}

function calculateTotals({ subtotalPecas, maoDeObra, taxaIvaPercent }) {
  const pecas = roundMoney(Math.max(0, Number(subtotalPecas) || 0));
  const labor = roundMoney(Math.max(0, Number(maoDeObra) || 0));
  const taxa = roundMoney(Math.min(100, Math.max(0, Number(taxaIvaPercent) || 0)));
  const base = roundMoney(pecas + labor);
  const valorIva = roundMoney((base * taxa) / 100);
  const totalFinal = roundMoney(base + valorIva);

  return {
    subtotal_pecas: pecas,
    mao_de_obra: labor,
    taxa_iva_percent: taxa,
    valor_iva: valorIva,
    total_final: totalFinal,
  };
}

async function recalculateOrderTotalsWithConn(conn, ordemId) {
  const [sumRows] = await conn.execute(
    'SELECT COALESCE(SUM(subtotal_snapshot), 0) AS subtotal FROM ordem_pecas WHERE ordem_id = ?',
    [ordemId]
  );
  const [ordemRows] = await conn.execute(
    'SELECT mao_de_obra, taxa_iva_percent FROM ordens_servico WHERE id = ?',
    [ordemId]
  );
  if (!ordemRows || ordemRows.length === 0) {
    throw new AppError(404, 'Ordem não encontrada.', 'ORDER_NOT_FOUND');
  }

  const totals = calculateTotals({
    subtotalPecas: sumRows[0].subtotal,
    maoDeObra: ordemRows[0].mao_de_obra,
    taxaIvaPercent: ordemRows[0].taxa_iva_percent,
  });

  await conn.execute(
    `UPDATE ordens_servico
     SET subtotal_pecas = ?, valor_iva = ?, total_final = ?
     WHERE id = ?`,
    [totals.subtotal_pecas, totals.valor_iva, totals.total_final, ordemId]
  );

  return totals;
}

function validateTransition(currentStatus, nextStatus, userRole) {
  if (currentStatus === nextStatus) {
    throw new AppError(400, 'A ordem já se encontra nesse estado.', 'SAME_STATUS');
  }

  const allowed = ALLOWED_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(nextStatus)) {
    throw new AppError(
      409,
      `Transição inválida: "${STATUS_LABELS[currentStatus] || currentStatus}" → "${STATUS_LABELS[nextStatus] || nextStatus}".`,
      'INVALID_TRANSITION'
    );
  }

  // Regras RBAC por transição
  if (nextStatus === 'CANCELADA' && ![ROLES.ADMIN, ROLES.GESTOR].includes(userRole)) {
    throw new AppError(403, 'Apenas GESTOR ou ADMIN pode cancelar ordens.', 'FORBIDDEN_TRANSITION');
  }

  if (nextStatus === 'ENTREGUE' && ![ROLES.ADMIN, ROLES.GESTOR, ROLES.ATENDENTE].includes(userRole)) {
    throw new AppError(403, 'Apenas ATENDENTE, GESTOR ou ADMIN pode finalizar a entrega.', 'FORBIDDEN_TRANSITION');
  }

  if (
    nextStatus === 'PRONTO_LEVANTAMENTO' &&
    ![ROLES.ADMIN, ROLES.GESTOR, ROLES.ATENDENTE, ROLES.TECNICO].includes(userRole)
  ) {
    throw new AppError(403, 'Sem permissão para concluir controlo de qualidade.', 'FORBIDDEN_TRANSITION');
  }

  return true;
}

module.exports = {
  getSystemTaxRate,
  getDefaultLaborFee,
  getDefaultWarrantyDays,
  calculateTotals,
  recalculateOrderTotalsWithConn,
  validateTransition,
};
