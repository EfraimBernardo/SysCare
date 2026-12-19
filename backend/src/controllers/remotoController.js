'use strict';

const db = require('../config/db');
const { ROLES } = require('../config/constants');
const { AppError } = require('../utils/errors');
const {
  createSessaoRemotaSchema,
  updateSessaoRemotaSchema,
  idParamSchema,
} = require('../utils/validators');
const { maskIdentifier } = require('../utils/security');
const { logAudit } = require('../services/auditService');

async function listSessoes(req, res, next) {
  try {
    let sql = `
      SELECT s.id, s.ordem_id, s.ferramenta, s.identificador_mascarado, s.consentimento_cliente,
             s.sistema_operativo, s.estado, s.inicio_em, s.fim_em, s.notas, s.criado_em,
             o.numero_ordem, o.equipamento_tipo, o.modelo, o.estado AS ordem_estado,
             c.nome AS cliente_nome, u.nome AS tecnico_nome
      FROM sessoes_remotas s
      INNER JOIN ordens_servico o ON o.id = s.ordem_id
      INNER JOIN clientes c ON c.id = o.cliente_id
      LEFT JOIN utilizadores u ON u.id = s.tecnico_id
      WHERE 1=1
    `;
    const params = [];
    if (req.user.perfil === ROLES.TECNICO) {
      sql += ' AND (s.tecnico_id = ? OR o.tecnico_id = ? OR s.tecnico_id IS NULL)';
      params.push(req.user.id, req.user.id);
    }
    sql += ' ORDER BY s.criado_em DESC LIMIT 100';
    const rows = await db.query(sql, params);
    return res.status(200).json({ ok: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

async function createSessao(req, res, next) {
  try {
    const parsed = createSessaoRemotaSchema.parse(req.body);

    const ordemRows = await db.query(
      'SELECT id, numero_ordem, tipo, tecnico_id FROM ordens_servico WHERE id = ? LIMIT 1',
      [parsed.ordem_id]
    );
    if (!ordemRows || ordemRows.length === 0) {
      return next(new AppError(404, 'Ordem não encontrada.', 'ORDER_NOT_FOUND'));
    }
    const ordem = ordemRows[0];
    if (ordem.tipo !== 'REMOTA') {
      return next(new AppError(400, 'Sessões remotas só podem ser associadas a ordens da modalidade REMOTA.', 'INVALID_ORDER_TYPE'));
    }
    if (req.user.perfil === ROLES.TECNICO && ordem.tecnico_id && Number(ordem.tecnico_id) !== Number(req.user.id)) {
      return next(new AppError(403, 'Sem permissão para iniciar sessão remota nesta ordem.', 'FORBIDDEN'));
    }

    // Guarda apenas identificador mascarado (nunca expõe o ID completo de acesso remoto no BD)
    const masked = maskIdentifier(parsed.identificador);

    const result = await db.query(
      `INSERT INTO sessoes_remotas
        (ordem_id, tecnico_id, ferramenta, identificador_mascarado, consentimento_cliente, sistema_operativo, estado, inicio_em, notas)
       VALUES (?, ?, ?, ?, 1, ?, 'EM_EXECUCAO', NOW(), ?)`,
      [parsed.ordem_id, req.user.id, parsed.ferramenta, masked, parsed.sistema_operativo ?? null, parsed.notas ?? null]
    );

    await logAudit({
      req,
      acao: 'SESSAO_REMOTA_INICIADA',
      entidade: 'sessoes_remotas',
      entidadeId: result.insertId,
      detalhes: { numero_ordem: ordem.numero_ordem, ferramenta: parsed.ferramenta, consentimento: true },
      severidade: 'INFO',
    });

    return res.status(201).json({
      ok: true,
      data: { id: result.insertId, ordem_id: parsed.ordem_id, identificador_mascarado: masked, estado: 'EM_EXECUCAO' },
    });
  } catch (err) {
    return next(err);
  }
}

async function updateSessao(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const parsed = updateSessaoRemotaSchema.parse(req.body);

    const rows = await db.query('SELECT id, tecnico_id FROM sessoes_remotas WHERE id = ? LIMIT 1', [id]);
    if (!rows || rows.length === 0) {
      return next(new AppError(404, 'Sessão remota não encontrada.', 'SESSION_NOT_FOUND'));
    }
    if (req.user.perfil === ROLES.TECNICO && rows[0].tecnico_id && Number(rows[0].tecnico_id) !== Number(req.user.id)) {
      return next(new AppError(403, 'Apenas o técnico responsável pode atualizar esta sessão.', 'FORBIDDEN'));
    }

    if (parsed.estado === 'CONCLUIDA' || parsed.estado === 'CANCELADA') {
      await db.query(
        'UPDATE sessoes_remotas SET estado = ?, fim_em = NOW(), notas = COALESCE(?, notas) WHERE id = ?',
        [parsed.estado, parsed.notas ?? null, id]
      );
    } else if (parsed.estado === 'EM_EXECUCAO') {
      await db.query(
        'UPDATE sessoes_remotas SET estado = ?, inicio_em = COALESCE(inicio_em, NOW()), notas = COALESCE(?, notas) WHERE id = ?',
        [parsed.estado, parsed.notas ?? null, id]
      );
    } else {
      await db.query(
        'UPDATE sessoes_remotas SET estado = ?, notas = COALESCE(?, notas) WHERE id = ?',
        [parsed.estado, parsed.notas ?? null, id]
      );
    }

    await logAudit({
      req,
      acao: 'SESSAO_REMOTA_ATUALIZADA',
      entidade: 'sessoes_remotas',
      entidadeId: id,
      detalhes: { estado: parsed.estado },
      severidade: 'INFO',
    });

    return res.status(200).json({ ok: true, message: 'Sessão remota atualizada.' });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listSessoes,
  createSessao,
  updateSessao,
};
