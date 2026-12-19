'use strict';

const db = require('../config/db');
const { CONFIG_ALLOWLIST_KEYS } = require('../config/constants');
const { AppError } = require('../utils/errors');
const { adminUpdateConfigSchema } = require('../utils/validators');
const { sanitizeText } = require('../utils/security');
const { logAudit } = require('../services/auditService');

async function listConfigs(req, res, next) {
  try {
    const rows = await db.query(
      `SELECT c.chave, c.valor, c.tipo, c.descricao, c.atualizado_em, u.nome AS atualizado_por_nome
       FROM configuracoes_sistema c
       LEFT JOIN utilizadores u ON u.id = c.atualizado_por
       ORDER BY c.chave ASC`
    );
    return res.status(200).json({ ok: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

async function updateConfig(req, res, next) {
  try {
    const chave = String(req.params.chave || '').trim();
    if (!CONFIG_ALLOWLIST_KEYS.includes(chave)) {
      return next(new AppError(400, 'Chave de configuração inválida ou não permitida.', 'INVALID_CONFIG_KEY'));
    }

    const parsed = adminUpdateConfigSchema.parse(req.body);

    const existing = await db.query(
      'SELECT chave, valor, tipo FROM configuracoes_sistema WHERE chave = ? LIMIT 1',
      [chave]
    );
    if (!existing || existing.length === 0) {
      return next(new AppError(404, 'Configuração não encontrada.', 'CONFIG_NOT_FOUND'));
    }

    const tipo = existing[0].tipo;
    let valorFinal = sanitizeText(parsed.valor, 300);

    if (tipo === 'NUMBER') {
      const n = Number(valorFinal);
      if (!Number.isFinite(n) || n < 0 || n > 10000000) {
        return next(new AppError(400, 'Valor numérico inválido para esta configuração.', 'INVALID_NUMBER'));
      }
      if (chave === 'taxa_iva_padrao' && (n < 0 || n > 100)) {
        return next(new AppError(400, 'Taxa de IVA deve estar entre 0 e 100.', 'INVALID_TAX_RATE'));
      }
      valorFinal = String(n);
    } else if (tipo === 'BOOLEAN') {
      if (!['true', 'false', '1', '0'].includes(valorFinal.toLowerCase())) {
        return next(new AppError(400, 'Valor booleano inválido (use true ou false).', 'INVALID_BOOLEAN'));
      }
      valorFinal = ['true', '1'].includes(valorFinal.toLowerCase()) ? 'true' : 'false';
    }

    await db.query(
      'UPDATE configuracoes_sistema SET valor = ?, atualizado_por = ? WHERE chave = ?',
      [valorFinal, req.user.id, chave]
    );

    await logAudit({
      req,
      acao: 'ADMIN_CONFIG_ATUALIZADA',
      entidade: 'configuracoes_sistema',
      entidadeId: chave,
      detalhes: { valor_anterior: existing[0].valor, valor_novo: valorFinal },
      severidade: 'WARNING',
    });

    return res.status(200).json({ ok: true, message: 'Configuração atualizada.', data: { chave, valor: valorFinal } });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listConfigs,
  updateConfig,
};
