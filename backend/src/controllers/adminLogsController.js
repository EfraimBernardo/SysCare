'use strict';

const db = require('../config/db');
const { AppError } = require('../utils/errors');
const { idParamSchema } = require('../utils/validators');
const { logAudit } = require('../services/auditService');

async function getAdminOverview(req, res, next) {
  try {
    const [kpiOrdens] = await db.query(
      `SELECT
         COUNT(*) AS total_ordens,
         SUM(CASE WHEN estado NOT IN ('ENTREGUE', 'CANCELADA') THEN 1 ELSE 0 END) AS ordens_ativas,
         SUM(CASE WHEN DATE(criado_em) = CURDATE() THEN 1 ELSE 0 END) AS abertas_hoje,
         SUM(CASE WHEN estado = 'PRONTO_LEVANTAMENTO' THEN 1 ELSE 0 END) AS prontas_entrega,
         SUM(CASE WHEN tipo = 'PRESENCIAL' THEN 1 ELSE 0 END) AS total_presencial,
         SUM(CASE WHEN tipo = 'REMOTA' THEN 1 ELSE 0 END) AS total_remota,
         COALESCE(SUM(CASE WHEN pago = 1 THEN total_final ELSE 0 END), 0) AS receita_paga
       FROM ordens_servico`
    );

    const [kpiUsers] = await db.query(
      `SELECT
         COUNT(*) AS total_utilizadores,
         SUM(CASE WHEN ativo = 1 THEN 1 ELSE 0 END) AS utilizadores_ativos,
         SUM(CASE WHEN bloqueado_ate IS NOT NULL AND bloqueado_ate > NOW() THEN 1 ELSE 0 END) AS contas_bloqueadas
       FROM utilizadores`
    );

    const [kpiStock] = await db.query(
      `SELECT COUNT(*) AS alertas_stock
       FROM pecas
       WHERE ativo = 1 AND quantidade_stock <= stock_minimo`
    );

    const [kpiAlertas] = await db.query(
      `SELECT COUNT(*) AS alertas_seguranca_abertos
       FROM alertas_seguranca
       WHERE resolvido = 0`
    );

    const recentAlertas = await db.query(
      `SELECT id, tipo, email_tentativa, ip_address, descricao, resolvido, criado_em
       FROM alertas_seguranca
       ORDER BY criado_em DESC
       LIMIT 8`
    );

    const recentLogs = await db.query(
      `SELECT l.id, l.acao, l.perfil, l.entidade, l.entidade_id, l.ip_address, l.severidade, l.criado_em,
              u.nome AS utilizador_nome
       FROM logs_auditoria l
       LEFT JOIN utilizadores u ON u.id = l.utilizador_id
       ORDER BY l.criado_em DESC
       LIMIT 10`
    );

    return res.status(200).json({
      ok: true,
      data: {
        ordens: kpiOrdens,
        utilizadores: kpiUsers,
        stock: kpiStock,
        seguranca: kpiAlertas,
        alertas_recentes: recentAlertas,
        logs_recentes: recentLogs,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function listLogs(req, res, next) {
  try {
    const limit = Math.min(200, Math.max(10, Number.parseInt(req.query.limit, 10) || 100));
    const severidade = ['INFO', 'WARNING', 'CRITICAL'].includes(String(req.query.severidade || '').toUpperCase())
      ? String(req.query.severidade).toUpperCase()
      : null;

    let sql = `
      SELECT l.id, l.utilizador_id, l.perfil, l.acao, l.entidade, l.entidade_id,
             l.detalhes, l.ip_address, l.user_agent, l.severidade, l.criado_em,
             u.nome AS utilizador_nome, u.email AS utilizador_email
      FROM logs_auditoria l
      LEFT JOIN utilizadores u ON u.id = l.utilizador_id
    `;
    const params = [];
    if (severidade) {
      sql += ' WHERE l.severidade = ?';
      params.push(severidade);
    }
    sql += ` ORDER BY l.criado_em DESC LIMIT ${limit}`;

    const rows = await db.query(sql, params);
    return res.status(200).json({ ok: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

async function listSecurityAlerts(req, res, next) {
  try {
    const apenasAbertos = req.query.abertos === 'true';
    let sql = `
      SELECT a.id, a.tipo, a.utilizador_id, a.email_tentativa, a.ip_address, a.user_agent,
             a.descricao, a.resolvido, a.resolvido_em, a.criado_em,
             u.nome AS utilizador_nome, r.nome AS resolvido_por_nome
      FROM alertas_seguranca a
      LEFT JOIN utilizadores u ON u.id = a.utilizador_id
      LEFT JOIN utilizadores r ON r.id = a.resolvido_por
    `;
    if (apenasAbertos) {
      sql += ' WHERE a.resolvido = 0';
    }
    sql += ' ORDER BY a.resolvido ASC, a.criado_em DESC LIMIT 150';

    const rows = await db.query(sql);
    return res.status(200).json({ ok: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

async function resolveSecurityAlert(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const result = await db.query(
      'UPDATE alertas_seguranca SET resolvido = 1, resolvido_por = ?, resolvido_em = NOW() WHERE id = ?',
      [req.user.id, id]
    );
    if (result.affectedRows === 0) {
      return next(new AppError(404, 'Alerta não encontrado.', 'ALERT_NOT_FOUND'));
    }

    await logAudit({
      req,
      acao: 'ADMIN_ALERTA_RESOLVIDO',
      entidade: 'alertas_seguranca',
      entidadeId: id,
      severidade: 'INFO',
    });

    return res.status(200).json({ ok: true, message: 'Alerta marcado como resolvido.' });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getAdminOverview,
  listLogs,
  listSecurityAlerts,
  resolveSecurityAlert,
};
