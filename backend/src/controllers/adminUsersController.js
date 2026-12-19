'use strict';

const bcrypt = require('bcrypt');
const db = require('../config/db');
const { config } = require('../config/env');
const { AppError } = require('../utils/errors');
const { adminCreateUserSchema, adminUpdateUserSchema, idParamSchema } = require('../utils/validators');
const { logAudit } = require('../services/auditService');

async function listUsers(req, res, next) {
  try {
    const rows = await db.query(
      `SELECT id, nome, email, perfil, telefone, especialidade, ativo, deve_trocar_senha,
              tentativas_falhas, bloqueado_ate, ultimo_login_em, ultimo_login_ip, criado_em
       FROM utilizadores
       ORDER BY FIELD(perfil, 'ADMIN', 'GESTOR', 'ATENDENTE', 'TECNICO'), nome ASC`
    );
    return res.status(200).json({ ok: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

async function createUser(req, res, next) {
  try {
    const parsed = adminCreateUserSchema.parse(req.body);
    const passwordHash = await bcrypt.hash(parsed.password, config.security.bcryptRounds);

    const result = await db.query(
      `INSERT INTO utilizadores
        (nome, email, password_hash, perfil, telefone, especialidade, ativo, deve_trocar_senha)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        parsed.nome,
        parsed.email,
        passwordHash,
        parsed.perfil,
        parsed.telefone ?? null,
        parsed.especialidade ?? null,
        parsed.ativo === undefined ? 1 : parsed.ativo ? 1 : 0,
        parsed.deve_trocar_senha === undefined ? 1 : parsed.deve_trocar_senha ? 1 : 0,
      ]
    );

    await logAudit({
      req,
      acao: 'ADMIN_UTILIZADOR_CRIADO',
      entidade: 'utilizadores',
      entidadeId: result.insertId,
      detalhes: { email: parsed.email, perfil: parsed.perfil },
      severidade: 'INFO',
    });

    return res.status(201).json({
      ok: true,
      data: { id: result.insertId, nome: parsed.nome, email: parsed.email, perfil: parsed.perfil },
    });
  } catch (err) {
    return next(err);
  }
}

async function updateUser(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const parsed = adminUpdateUserSchema.parse(req.body);

    const existingRows = await db.query('SELECT id, perfil, ativo FROM utilizadores WHERE id = ? LIMIT 1', [id]);
    if (!existingRows || existingRows.length === 0) {
      return next(new AppError(404, 'Utilizador não encontrado.', 'USER_NOT_FOUND'));
    }

    // Impede o admin de se auto-desativar ou remover o próprio perfil ADMIN acidentalmente
    if (Number(id) === Number(req.user.id)) {
      if (parsed.ativo === false) {
        return next(new AppError(400, 'Não pode desativar a sua própria conta de administrador.', 'SELF_DISABLE_BLOCKED'));
      }
      if (parsed.perfil && parsed.perfil !== 'ADMIN') {
        return next(new AppError(400, 'Não pode remover o seu próprio perfil ADMIN.', 'SELF_DEMOTE_BLOCKED'));
      }
    }

    const sets = [];
    const params = [];

    if (parsed.nome !== undefined) {
      sets.push('nome = ?');
      params.push(parsed.nome);
    }
    if (parsed.email !== undefined) {
      sets.push('email = ?');
      params.push(parsed.email);
    }
    if (parsed.perfil !== undefined) {
      sets.push('perfil = ?');
      params.push(parsed.perfil);
      sets.push('token_version = token_version + 1');
    }
    if (parsed.telefone !== undefined) {
      sets.push('telefone = ?');
      params.push(parsed.telefone);
    }
    if (parsed.especialidade !== undefined) {
      sets.push('especialidade = ?');
      params.push(parsed.especialidade);
    }
    if (parsed.ativo !== undefined) {
      sets.push('ativo = ?');
      params.push(parsed.ativo ? 1 : 0);
      if (!parsed.ativo) {
        sets.push('token_version = token_version + 1');
      }
    }
    if (parsed.desbloquear) {
      sets.push('tentativas_falhas = 0');
      sets.push('bloqueado_ate = NULL');
    }
    if (parsed.nova_password) {
      const hash = await bcrypt.hash(parsed.nova_password, config.security.bcryptRounds);
      sets.push('password_hash = ?');
      params.push(hash);
      sets.push('deve_trocar_senha = 1');
      sets.push('token_version = token_version + 1');
    }

    if (sets.length === 0) {
      return next(new AppError(400, 'Nenhuma alteração válida enviada.', 'NO_CHANGES'));
    }

    params.push(id);
    await db.query(`UPDATE utilizadores SET ${sets.join(', ')} WHERE id = ?`, params);

    await logAudit({
      req,
      acao: 'ADMIN_UTILIZADOR_ATUALIZADO',
      entidade: 'utilizadores',
      entidadeId: id,
      detalhes: { campos: Object.keys(parsed).filter((k) => k !== 'nova_password') },
      severidade: parsed.nova_password || parsed.perfil || parsed.ativo === false ? 'WARNING' : 'INFO',
    });

    return res.status(200).json({ ok: true, message: 'Utilizador atualizado com sucesso.' });
  } catch (err) {
    return next(err);
  }
}

async function revokeSessions(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const result = await db.query(
      'UPDATE utilizadores SET token_version = token_version + 1 WHERE id = ?',
      [id]
    );
    if (result.affectedRows === 0) {
      return next(new AppError(404, 'Utilizador não encontrado.', 'USER_NOT_FOUND'));
    }
    await logAudit({
      req,
      acao: 'ADMIN_SESSOES_REVOGADAS',
      entidade: 'utilizadores',
      entidadeId: id,
      severidade: 'WARNING',
    });
    return res.status(200).json({ ok: true, message: 'Todas as sessões do utilizador foram revogadas.' });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listUsers,
  createUser,
  updateUser,
  revokeSessions,
};
