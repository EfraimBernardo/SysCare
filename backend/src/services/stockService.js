'use strict';

const db = require('../config/db');
const { AppError } = require('../utils/errors');
const { roundMoney } = require('../utils/security');
const { recalculateOrderTotalsWithConn } = require('./workflowService');

async function registerStockMovement({ pecaId, tipo, quantidade, motivo, utilizadorId, ordemId = null }) {
  return db.withTransaction(async (conn) => {
    const [pecaRows] = await conn.execute(
      'SELECT id, nome, quantidade_stock FROM pecas WHERE id = ? FOR UPDATE',
      [pecaId]
    );
    if (!pecaRows || pecaRows.length === 0) {
      throw new AppError(404, 'Peça não encontrada.', 'PART_NOT_FOUND');
    }

    const peca = pecaRows[0];
    const stockAnterior = Number(peca.quantidade_stock);
    let delta = 0;

    if (tipo === 'ENTRADA' || tipo === 'ESTORNO') {
      delta = quantidade;
    } else if (tipo === 'SAIDA') {
      delta = -quantidade;
    } else if (tipo === 'AJUSTE') {
      // Para ajuste absoluto, o valor passado é a nova quantidade
      const stockNovo = quantidade;
      await conn.execute('UPDATE pecas SET quantidade_stock = ? WHERE id = ?', [stockNovo, pecaId]);
      await conn.execute(
        `INSERT INTO movimentos_stock
          (peca_id, ordem_id, tipo, quantidade, stock_anterior, stock_novo, motivo, utilizador_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [pecaId, ordemId, tipo, stockNovo - stockAnterior, stockAnterior, stockNovo, motivo, utilizadorId]
      );
      return { peca_id: pecaId, stock_anterior: stockAnterior, stock_novo: stockNovo };
    }

    const stockNovo = stockAnterior + delta;
    if (stockNovo < 0) {
      throw new AppError(
        409,
        `Stock insuficiente para "${peca.nome}". Disponível: ${stockAnterior}.`,
        'INSUFFICIENT_STOCK'
      );
    }

    await conn.execute('UPDATE pecas SET quantidade_stock = ? WHERE id = ?', [stockNovo, pecaId]);
    await conn.execute(
      `INSERT INTO movimentos_stock
        (peca_id, ordem_id, tipo, quantidade, stock_anterior, stock_novo, motivo, utilizador_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [pecaId, ordemId, tipo, delta, stockAnterior, stockNovo, motivo, utilizadorId]
    );

    return { peca_id: pecaId, stock_anterior: stockAnterior, stock_novo: stockNovo };
  });
}

/**
 * Adiciona peça à ordem com preço OBRIGATORIAMENTE obtido do MySQL (nunca do navegador),
 * debita stock de forma atómica e recalcula subtotal/IVA/total no servidor.
 */
async function addPartToOrder({ ordemId, pecaId, quantidade, utilizadorId, isAdminOrGestor = false }) {
  return db.withTransaction(async (conn) => {
    const [ordemRows] = await conn.execute(
      'SELECT id, numero_ordem, estado, tecnico_id, taxa_iva_percent, mao_de_obra FROM ordens_servico WHERE id = ? FOR UPDATE',
      [ordemId]
    );
    if (!ordemRows || ordemRows.length === 0) {
      throw new AppError(404, 'Ordem de serviço não encontrada.', 'ORDER_NOT_FOUND');
    }
    const ordem = ordemRows[0];

    if (ordem.estado === 'ENTREGUE' || ordem.estado === 'CANCELADA') {
      throw new AppError(409, 'Não é possível adicionar peças a uma ordem encerrada.', 'ORDER_CLOSED');
    }
    if (!isAdminOrGestor && ordem.tecnico_id && Number(ordem.tecnico_id) !== Number(utilizadorId)) {
      throw new AppError(403, 'Apenas o técnico atribuído ou gestão pode adicionar peças a esta ordem.', 'FORBIDDEN');
    }

    const [pecaRows] = await conn.execute(
      'SELECT id, nome, preco_venda, quantidade_stock, ativo FROM pecas WHERE id = ? FOR UPDATE',
      [pecaId]
    );
    if (!pecaRows || pecaRows.length === 0 || !pecaRows[0].ativo) {
      throw new AppError(404, 'Peça não encontrada ou inativa.', 'PART_NOT_FOUND');
    }
    const peca = pecaRows[0];
    const stockAnterior = Number(peca.quantidade_stock);
    if (stockAnterior < quantidade) {
      throw new AppError(
        409,
        `Stock insuficiente para "${peca.nome}". Disponível: ${stockAnterior}.`,
        'INSUFFICIENT_STOCK'
      );
    }

    // PREÇO SEMPRE DO SERVIDOR
    const precoUnitario = roundMoney(peca.preco_venda);
    const subtotalSnapshot = roundMoney(precoUnitario * quantidade);
    const stockNovo = stockAnterior - quantidade;

    await conn.execute('UPDATE pecas SET quantidade_stock = ? WHERE id = ?', [stockNovo, pecaId]);
    await conn.execute(
      `INSERT INTO ordem_pecas
        (ordem_id, peca_id, quantidade, preco_unitario_snapshot, subtotal_snapshot, adicionado_por)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [ordemId, pecaId, quantidade, precoUnitario, subtotalSnapshot, utilizadorId]
    );
    await conn.execute(
      `INSERT INTO movimentos_stock
        (peca_id, ordem_id, tipo, quantidade, stock_anterior, stock_novo, motivo, utilizador_id)
       VALUES (?, ?, 'SAIDA', ?, ?, ?, ?, ?)`,
      [pecaId, ordemId, -quantidade, stockAnterior, stockNovo, `Utilizada na ordem ${ordem.numero_ordem}`, utilizadorId]
    );

    const totals = await recalculateOrderTotalsWithConn(conn, ordemId);
    return {
      peca: { id: peca.id, nome: peca.nome, quantidade, preco_unitario: precoUnitario, subtotal: subtotalSnapshot },
      stock_restante: stockNovo,
      totais: totals,
    };
  });
}

async function removePartFromOrder({ ordemId, ordemPecaId, utilizadorId, isAdminOrGestor = false }) {
  return db.withTransaction(async (conn) => {
    const [ordemRows] = await conn.execute(
      'SELECT id, numero_ordem, estado, tecnico_id FROM ordens_servico WHERE id = ? FOR UPDATE',
      [ordemId]
    );
    if (!ordemRows || ordemRows.length === 0) {
      throw new AppError(404, 'Ordem de serviço não encontrada.', 'ORDER_NOT_FOUND');
    }
    const ordem = ordemRows[0];
    if (ordem.estado === 'ENTREGUE' || ordem.estado === 'CANCELADA') {
      throw new AppError(409, 'Não é possível remover peças de uma ordem encerrada.', 'ORDER_CLOSED');
    }
    if (!isAdminOrGestor && ordem.tecnico_id && Number(ordem.tecnico_id) !== Number(utilizadorId)) {
      throw new AppError(403, 'Apenas o técnico atribuído ou gestão pode estornar peças desta ordem.', 'FORBIDDEN');
    }

    const [itemRows] = await conn.execute(
      'SELECT id, peca_id, quantidade FROM ordem_pecas WHERE id = ? AND ordem_id = ? FOR UPDATE',
      [ordemPecaId, ordemId]
    );
    if (!itemRows || itemRows.length === 0) {
      throw new AppError(404, 'Item de peça não encontrado nesta ordem.', 'ITEM_NOT_FOUND');
    }
    const item = itemRows[0];

    const [pecaRows] = await conn.execute(
      'SELECT id, quantidade_stock FROM pecas WHERE id = ? FOR UPDATE',
      [item.peca_id]
    );
    const stockAnterior = Number(pecaRows[0].quantidade_stock);
    const stockNovo = stockAnterior + Number(item.quantidade);

    await conn.execute('DELETE FROM ordem_pecas WHERE id = ?', [ordemPecaId]);
    await conn.execute('UPDATE pecas SET quantidade_stock = ? WHERE id = ?', [stockNovo, item.peca_id]);
    await conn.execute(
      `INSERT INTO movimentos_stock
        (peca_id, ordem_id, tipo, quantidade, stock_anterior, stock_novo, motivo, utilizador_id)
       VALUES (?, ?, 'ESTORNO', ?, ?, ?, ?, ?)`,
      [
        item.peca_id,
        ordemId,
        Number(item.quantidade),
        stockAnterior,
        stockNovo,
        `Estorno da ordem ${ordem.numero_ordem}`,
        utilizadorId,
      ]
    );

    const totals = await recalculateOrderTotalsWithConn(conn, ordemId);
    return { estornado: true, stock_novo: stockNovo, totais: totals };
  });
}

module.exports = {
  registerStockMovement,
  addPartToOrder,
  removePartFromOrder,
};
