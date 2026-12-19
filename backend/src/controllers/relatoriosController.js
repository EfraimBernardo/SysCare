'use strict';

const db = require('../config/db');
const { ROLES } = require('../config/constants');

async function getDashboardOperacional(req, res, next) {
  try {
    const isTecnico = req.user.perfil === ROLES.TECNICO;
    const scopeSql = isTecnico ? ' AND (tecnico_id = ? OR tecnico_id IS NULL)' : '';
    const scopeParams = isTecnico ? [req.user.id] : [];

    const [stats] = await db.query(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN estado NOT IN ('ENTREGUE', 'CANCELADA') THEN 1 ELSE 0 END) AS ordens_ativas,
         SUM(CASE WHEN DATE(criado_em) = CURDATE() THEN 1 ELSE 0 END) AS abertas_hoje,
         SUM(CASE WHEN DATE(criado_em) = CURDATE() AND tipo = 'PRESENCIAL' THEN 1 ELSE 0 END) AS abertas_hoje_presencial,
         SUM(CASE WHEN DATE(criado_em) = CURDATE() AND tipo = 'REMOTA' THEN 1 ELSE 0 END) AS abertas_hoje_remota,
         SUM(CASE WHEN estado = 'PRONTO_LEVANTAMENTO' THEN 1 ELSE 0 END) AS prontas_entrega,
         SUM(CASE WHEN tipo = 'PRESENCIAL' THEN 1 ELSE 0 END) AS total_presencial,
         SUM(CASE WHEN tipo = 'REMOTA' THEN 1 ELSE 0 END) AS total_remota
       FROM ordens_servico
       WHERE 1=1 ${scopeSql}`,
      scopeParams
    );

    const [stockCount] = await db.query(
      'SELECT COUNT(*) AS alertas_stock FROM pecas WHERE ativo = 1 AND quantidade_stock <= stock_minimo'
    );

    const alertasStock = await db.query(
      `SELECT id, sku, nome, quantidade_stock, stock_minimo
       FROM pecas
       WHERE ativo = 1 AND quantidade_stock <= stock_minimo
       ORDER BY quantidade_stock ASC
       LIMIT 5`
    );

    const recentOrders = await db.query(
      `SELECT o.id, o.numero_ordem, o.tipo, o.equipamento_tipo, o.marca, o.modelo,
              o.estado, o.prioridade, o.qr_token, o.criado_em,
              c.nome AS cliente_nome, t.nome AS tecnico_nome
       FROM ordens_servico o
       INNER JOIN clientes c ON c.id = o.cliente_id
       LEFT JOIN utilizadores t ON t.id = o.tecnico_id
       WHERE 1=1 ${isTecnico ? ' AND (o.tecnico_id = ? OR o.tecnico_id IS NULL)' : ''}
       ORDER BY o.criado_em DESC
       LIMIT 8`,
      scopeParams
    );

    const totalModalidades = Number(stats.total_presencial || 0) + Number(stats.total_remota || 0);
    const pctPresencial = totalModalidades > 0 ? Math.round((Number(stats.total_presencial) / totalModalidades) * 100) : 0;
    const pctRemota = totalModalidades > 0 ? 100 - pctPresencial : 0;

    return res.status(200).json({
      ok: true,
      data: {
        kpis: {
          ordens_ativas: Number(stats.ordens_ativas || 0),
          abertas_hoje: Number(stats.abertas_hoje || 0),
          abertas_hoje_presencial: Number(stats.abertas_hoje_presencial || 0),
          abertas_hoje_remota: Number(stats.abertas_hoje_remota || 0),
          prontas_entrega: Number(stats.prontas_entrega || 0),
          alertas_stock: Number(stockCount.alertas_stock || 0),
        },
        modalidades: {
          presencial: Number(stats.total_presencial || 0),
          remota: Number(stats.total_remota || 0),
          pct_presencial: pctPresencial,
          pct_remota: pctRemota,
        },
        alertas_stock_lista: alertasStock,
        ordens_recentes: recentOrders,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function getRelatorios(req, res, next) {
  try {
    const porEstado = await db.query(
      `SELECT estado, COUNT(*) AS quantidade, COALESCE(SUM(total_final), 0) AS valor_total
       FROM ordens_servico
       GROUP BY estado
       ORDER BY quantidade DESC`
    );

    const porModalidade = await db.query(
      `SELECT tipo, COUNT(*) AS quantidade,
              COALESCE(SUM(CASE WHEN pago = 1 THEN total_final ELSE 0 END), 0) AS receita_paga,
              COALESCE(SUM(total_final), 0) AS valor_previsto
       FROM ordens_servico
       GROUP BY tipo`
    );

    const produtividadeTecnicos = await db.query(
      `SELECT u.id, u.nome,
              COUNT(o.id) AS total_atribuidas,
              SUM(CASE WHEN o.estado IN ('PRONTO_LEVANTAMENTO', 'ENTREGUE') THEN 1 ELSE 0 END) AS concluidas
       FROM utilizadores u
       LEFT JOIN ordens_servico o ON o.tecnico_id = u.id
       WHERE u.perfil = 'TECNICO' AND u.ativo = 1
       GROUP BY u.id, u.nome
       ORDER BY concluidas DESC`
    );

    const pecasMaisUsadas = await db.query(
      `SELECT p.sku, p.nome, SUM(op.quantidade) AS total_unidades, SUM(op.subtotal_snapshot) AS receita_pecas
       FROM ordem_pecas op
       INNER JOIN pecas p ON p.id = op.peca_id
       GROUP BY p.id, p.sku, p.nome
       ORDER BY total_unidades DESC
       LIMIT 10`
    );

    return res.status(200).json({
      ok: true,
      data: {
        por_estado: porEstado,
        por_modalidade: porModalidade,
        produtividade_tecnicos: produtividadeTecnicos,
        pecas_mais_usadas: pecasMaisUsadas,
      },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getDashboardOperacional,
  getRelatorios,
};
