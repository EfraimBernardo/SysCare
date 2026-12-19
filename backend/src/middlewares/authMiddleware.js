'use strict';

const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { config } = require('../config/env');
const { AppError } = require('../utils/errors');

async function authMiddleware(req, res, next) {
  try {
    const token = req.cookies ? req.cookies[config.cookie.name] : null;

    if (!token || typeof token !== 'string') {
      return next(new AppError(401, 'Autenticação necessária.', 'UNAUTHENTICATED'));
    }

    let decoded;
    try {
      decoded = jwt.verify(token, config.jwt.secret, {
        algorithms: [config.jwt.algorithm], // Bloqueia ataque alg: "none" ou troca RS256/HS256
        issuer: config.jwt.issuer,
        audience: config.jwt.audience,
      });
    } catch (err) {
      const code = err.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID';
      return next(new AppError(401, 'Sessão inválida ou expirada.', code));
    }

    if (!decoded || !decoded.sub || !decoded.jti || !Number.isFinite(Number(decoded.sub))) {
      return next(new AppError(401, 'Token de sessão inválido.', 'TOKEN_INVALID'));
    }

    // Verifica se o token foi revogado explicitamente (logout)
    const revokedRows = await db.query(
      'SELECT jti FROM sessoes_revogadas WHERE jti = ? LIMIT 1',
      [String(decoded.jti)]
    );
    if (revokedRows && revokedRows.length > 0) {
      return next(new AppError(401, 'Sessão terminada. Inicie sessão novamente.', 'SESSION_REVOKED'));
    }

    // Confirma estado atual do utilizador na base de dados (impede uso de conta desativada/perfil alterado)
    const userRows = await db.query(
      `SELECT id, nome, email, perfil, ativo, deve_trocar_senha, token_version
       FROM utilizadores
       WHERE id = ?
       LIMIT 1`,
      [Number(decoded.sub)]
    );

    if (!userRows || userRows.length === 0) {
      return next(new AppError(401, 'Sessão inválida.', 'USER_NOT_FOUND'));
    }

    const user = userRows[0];
    if (!user.ativo) {
      return next(new AppError(403, 'Conta desativada pelo administrador.', 'ACCOUNT_DISABLED'));
    }

    if (Number(user.token_version) !== Number(decoded.tv)) {
      return next(new AppError(401, 'Sessão invalidada. Inicie sessão novamente.', 'SESSION_INVALIDATED'));
    }

    req.user = {
      id: user.id,
      nome: user.nome,
      email: user.email,
      perfil: user.perfil,
      deve_trocar_senha: Boolean(user.deve_trocar_senha),
    };
    req.auth = {
      jti: String(decoded.jti),
      exp: decoded.exp,
    };

    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { authMiddleware };
