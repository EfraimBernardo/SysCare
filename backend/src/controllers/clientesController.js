'use strict';

const db = require('../config/db');
const { ROLES } = require('../config/constants');
const { AppError } = require('../utils/errors');
const { clienteSchema, idParamSchema } = require('../utils/validators');
const { logAudit } = require('../services/auditService');

async function listClientes(req, res, next) {
  try {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const isTecnico = req.user.perfil === ROLES.TECNICO;
    let sql = `
      SELECT c.id, c.nome, c.email, c.telefone, c.nif, c.morada, c.notas, c.ativo, c.criado_em,
             (SELECT COUNT(*) FROM ordens_servico o WHERE o.cliente_id = c.id${isTecnico ? ' AND (o.tecnico_id = ? OR o.tecnico_id IS NULL)' : ''}) AS total_ordens
      FROM clientes c
      WHERE c.ativo = 1
    `;
    const params = [];
    if (isTecnico) {
      params.push(req.user.id);
      sql += ' AND EXISTS (SELECT 1 FROM ordens_servico o2 WHERE o2.cliente_id = c.id AND (o2.tecnico_id = ? OR o2.tecnico_id IS NULL))';
      params.push(req.user.id);
    }
    if (q) {
      sql += ' AND (c.nome LIKE ? OR c.telefone LIKE ? OR c.email LIKE ? OR c.nif LIKE ?)';
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    sql += ' ORDER BY c.nome ASC LIMIT 200';
    const rows = await db.query(sql, params);
    return res.status(200).json({ ok: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

async function getCliente(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const rows = await db.query(
      'SELECT id, nome, email, telefone, nif, morada, notas, ativo, criado_em FROM clientes WHERE id = ? LIMIT 1',
      [id]
    );
    if (!rows || rows.length === 0) {
      return next(new AppError(404, 'Cliente não encontrado.', 'CLIENT_NOT_FOUND'));
    }

    const isTecnico = req.user.perfil === ROLES.TECNICO;
    const ordensSql = isTecnico
      ? `SELECT id, numero_ordem, tipo, equipamento_tipo, marca, modelo, estado, total_final, pago, criado_em
         FROM ordens_servico
         WHERE cliente_id = ? AND (tecnico_id = ? OR tecnico_id IS NULL)
         ORDER BY criado_em DESC`
      : `SELECT id, numero_ordem, tipo, equipamento_tipo, marca, modelo, estado, total_final, pago, criado_em
         FROM ordens_servico
         WHERE cliente_id = ?
         ORDER BY criado_em DESC`;
    const ordens = await db.query(ordensSql, isTecnico ? [id, req.user.id] : [id]);
    if (isTecnico && ordens.length === 0) {
      return next(new AppError(403, 'Sem permissão para aceder aos dados deste cliente.', 'FORBIDDEN'));
    }

    return res.status(200).json({ ok: true, data: { ...rows[0], ordens } });
  } catch (err) {
    return next(err);
  }
}

async function createCliente(req, res, next) {
  try {
    const parsed = clienteSchema.parse(req.body);
    const result = await db.query(
      `INSERT INTO clientes (nome, email, telefone, nif, morada, notas, criado_por)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [parsed.nome, parsed.email, parsed.telefone, parsed.nif, parsed.morada, parsed.notas, req.user.id]
    );

    await logAudit({
      req,
      acao: 'CLIENTE_CRIADO',
      entidade: 'clientes',
      entidadeId: result.insertId,
      severidade: 'INFO',
    });

    return res.status(201).json({
      ok: true,
      data: { id: result.insertId, ...parsed },
    });
  } catch (err) {
    return next(err);
  }
}

async function updateCliente(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const parsed = clienteSchema.parse(req.body);

    const result = await db.query(
      `UPDATE clientes
       SET nome = ?, email = ?, telefone = ?, nif = ?, morada = ?, notas = ?
       WHERE id = ? AND ativo = 1`,
      [parsed.nome, parsed.email, parsed.telefone, parsed.nif, parsed.morada, parsed.notas, id]
    );
    if (result.affectedRows === 0) {
      return next(new AppError(404, 'Cliente não encontrado.', 'CLIENT_NOT_FOUND'));
    }

    await logAudit({
      req,
      acao: 'CLIENTE_ATUALIZADO',
      entidade: 'clientes',
      entidadeId: id,
      severidade: 'INFO',
    });

    return res.status(200).json({ ok: true, message: 'Cliente atualizado com sucesso.' });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listClientes,
  getCliente,
  createCliente,
  updateCliente,
};
