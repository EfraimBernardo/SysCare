'use strict';

const db = require('../config/db');
const { AppError } = require('../utils/errors');
const {
  createPecaSchema,
  updatePecaSchema,
  stockMovimentoSchema,
  idParamSchema,
} = require('../utils/validators');
const { registerStockMovement } = require('../services/stockService');
const { logAudit } = require('../services/auditService');

async function listPecas(req, res, next) {
  try {
    const q = String(req.query.q || '').trim().slice(0, 100);
    let sql = `
      SELECT id, sku, nome, categoria, quantidade_stock, stock_minimo,
             preco_custo, preco_venda, localizacao, ativo, atualizado_em,
             CASE WHEN quantidade_stock <= stock_minimo THEN 1 ELSE 0 END AS alerta_baixo
      FROM pecas
      WHERE ativo = 1
    `;
    const params = [];
    if (q) {
      sql += ' AND (sku LIKE ? OR nome LIKE ? OR categoria LIKE ?)';
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    sql += ' ORDER BY alerta_baixo DESC, nome ASC';
    const rows = await db.query(sql, params);
    return res.status(200).json({ ok: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

async function listAlertasStock(req, res, next) {
  try {
    const rows = await db.query(
      `SELECT id, sku, nome, categoria, quantidade_stock, stock_minimo, preco_venda
       FROM pecas
       WHERE ativo = 1 AND quantidade_stock <= stock_minimo
       ORDER BY quantidade_stock ASC, nome ASC`
    );
    return res.status(200).json({ ok: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

async function createPeca(req, res, next) {
  try {
    const parsed = createPecaSchema.parse(req.body);
    const result = await db.query(
      `INSERT INTO pecas
        (sku, nome, categoria, quantidade_stock, stock_minimo, preco_custo, preco_venda, localizacao, ativo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        parsed.sku,
        parsed.nome,
        parsed.categoria,
        parsed.quantidade_stock,
        parsed.stock_minimo,
        parsed.preco_custo,
        parsed.preco_venda,
        parsed.localizacao ?? null,
        parsed.ativo === undefined ? 1 : parsed.ativo ? 1 : 0,
      ]
    );

    if (parsed.quantidade_stock > 0) {
      await db.query(
        `INSERT INTO movimentos_stock (peca_id, tipo, quantidade, stock_anterior, stock_novo, motivo, utilizador_id)
         VALUES (?, 'ENTRADA', ?, 0, ?, 'Stock inicial no cadastro', ?)`,
        [result.insertId, parsed.quantidade_stock, parsed.quantidade_stock, req.user.id]
      );
    }

    await logAudit({
      req,
      acao: 'STOCK_PECA_CRIADA',
      entidade: 'pecas',
      entidadeId: result.insertId,
      detalhes: { sku: parsed.sku, preco_venda: parsed.preco_venda },
      severidade: 'INFO',
    });

    return res.status(201).json({ ok: true, data: { id: result.insertId, ...parsed } });
  } catch (err) {
    return next(err);
  }
}

async function updatePeca(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const parsed = updatePecaSchema.parse(req.body);
    const sets = [];
    const params = [];

    for (const [k, v] of Object.entries(parsed)) {
      if (v !== undefined) {
        sets.push(`${k} = ?`);
        params.push(k === 'ativo' ? (v ? 1 : 0) : v);
      }
    }
    if (sets.length === 0) {
      return next(new AppError(400, 'Nenhuma alteração enviada.', 'NO_CHANGES'));
    }
    params.push(id);
    const result = await db.query(`UPDATE pecas SET ${sets.join(', ')} WHERE id = ?`, params);
    if (result.affectedRows === 0) {
      return next(new AppError(404, 'Peça não encontrada.', 'PART_NOT_FOUND'));
    }

    await logAudit({
      req,
      acao: 'STOCK_PECA_ATUALIZADA',
      entidade: 'pecas',
      entidadeId: id,
      detalhes: { campos: Object.keys(parsed) },
      severidade: 'INFO',
    });

    return res.status(200).json({ ok: true, message: 'Peça atualizada.' });
  } catch (err) {
    return next(err);
  }
}

async function moveStock(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const parsed = stockMovimentoSchema.parse(req.body);

    const data = await registerStockMovement({
      pecaId: id,
      tipo: parsed.tipo,
      quantidade: parsed.quantidade,
      motivo: parsed.motivo,
      utilizadorId: req.user.id,
    });

    await logAudit({
      req,
      acao: `STOCK_${parsed.tipo}`,
      entidade: 'pecas',
      entidadeId: id,
      detalhes: { ...data, motivo: parsed.motivo },
      severidade: 'INFO',
    });

    return res.status(200).json({ ok: true, data });
  } catch (err) {
    return next(err);
  }
}

async function listMovimentos(req, res, next) {
  try {
    const rows = await db.query(
      `SELECT m.id, m.tipo, m.quantidade, m.stock_anterior, m.stock_novo, m.motivo, m.criado_em,
              p.sku, p.nome AS peca_nome, o.numero_ordem, u.nome AS utilizador_nome
       FROM movimentos_stock m
       INNER JOIN pecas p ON p.id = m.peca_id
       LEFT JOIN ordens_servico o ON o.id = m.ordem_id
       LEFT JOIN utilizadores u ON u.id = m.utilizador_id
       ORDER BY m.criado_em DESC
       LIMIT 100`
    );
    return res.status(200).json({ ok: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listPecas,
  listAlertasStock,
  createPeca,
  updatePeca,
  moveStock,
  listMovimentos,
};
