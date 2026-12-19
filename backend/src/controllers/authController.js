'use strict';

const bcrypt = require('bcrypt');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { config } = require('../config/env');
const { AppError } = require('../utils/errors');
const {
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
} = require('../utils/validators');
const { generateSecureToken, getClientIp, sha256Hex, sanitizeText } = require('../utils/security');
const { issueCsrfCookie } = require('../middlewares/auditMiddleware');
const { logAudit, createSecurityAlert } = require('../services/auditService');

// Hash dummy pré-computado para mitigar timing attack de enumeração de utilizador
let dummyHashPromise = null;
function getDummyHash() {
  if (!dummyHashPromise) {
    dummyHashPromise = bcrypt.hash('SysCareDummyPassword!2026', config.security.bcryptRounds);
  }
  return dummyHashPromise;
}

function setSessionCookie(res, token) {
  res.cookie(config.cookie.name, token, {
    httpOnly: true,
    secure: config.cookie.secure,
    sameSite: config.cookie.sameSite,
    domain: config.cookie.domain,
    path: '/',
    maxAge: config.cookie.maxAgeMs,
  });
}

function clearAuthCookies(res) {
  const opts = {
    httpOnly: true,
    secure: config.cookie.secure,
    sameSite: config.cookie.sameSite,
    domain: config.cookie.domain,
    path: '/',
  };
  res.clearCookie(config.cookie.name, opts);
  res.clearCookie(config.cookie.csrfName, { ...opts, httpOnly: false });
}

async function login(req, res, next) {
  try {
    const parsed = loginSchema.parse(req.body);
    const ip = getClientIp(req);
    const ua = sanitizeText(String(req.get('user-agent') || ''), 255);

    // Permite especificar portal esperado (admin vs operadores) para isolamento estrito
    const expectedScope = req.get('x-syscare-portal') || null;

    const rows = await db.query(
      `SELECT id, nome, email, password_hash, perfil, ativo, deve_trocar_senha,
              token_version, tentativas_falhas, bloqueado_ate, ultimo_login_ip, ultimo_user_agent
       FROM utilizadores
       WHERE email = ?
       LIMIT 1`,
      [parsed.email]
    );

    const user = rows && rows[0] ? rows[0] : null;

    if (!user) {
      await bcrypt.compare(parsed.password, await getDummyHash());
      await createSecurityAlert({
        req,
        tipo: 'LOGIN_FALHADO',
        emailTentativa: parsed.email,
        descricao: `Tentativa de login com e-mail inexistente (${parsed.email}).`,
      });
      return next(new AppError(401, 'Credenciais inválidas.', 'INVALID_CREDENTIALS'));
    }

    // Verifica se a conta está temporariamente bloqueada
    if (user.bloqueado_ate && new Date(user.bloqueado_ate).getTime() > Date.now()) {
      await createSecurityAlert({
        req,
        tipo: 'LOGIN_FALHADO',
        utilizadorId: user.id,
        emailTentativa: user.email,
        descricao: 'Tentativa de login em conta temporariamente bloqueada.',
      });
      return next(
        new AppError(
          423,
          'Conta temporariamente bloqueada por excesso de tentativas. Tente mais tarde.',
          'ACCOUNT_LOCKED'
        )
      );
    }

    const passwordOk = await bcrypt.compare(parsed.password, user.password_hash);
    if (!passwordOk) {
      const nextAttempts = Number(user.tentativas_falhas || 0) + 1;
      const shouldLock = nextAttempts >= config.security.maxLoginAttempts;
      const lockUntil = shouldLock
        ? new Date(Date.now() + config.security.loginLockoutMinutes * 60 * 1000)
        : null;

      await db.query(
        'UPDATE utilizadores SET tentativas_falhas = ?, bloqueado_ate = ? WHERE id = ?',
        [shouldLock ? 0 : nextAttempts, lockUntil, user.id]
      );

      await createSecurityAlert({
        req,
        tipo: shouldLock ? 'CONTA_BLOQUEADA' : 'LOGIN_FALHADO',
        utilizadorId: user.id,
        emailTentativa: user.email,
        descricao: shouldLock
          ? `Conta bloqueada por ${config.security.loginLockoutMinutes} min após ${nextAttempts} tentativas falhadas.`
          : `Palavra-passe incorreta (${nextAttempts}/${config.security.maxLoginAttempts}).`,
      });

      return next(new AppError(401, 'Credenciais inválidas.', 'INVALID_CREDENTIALS'));
    }

    if (!user.ativo) {
      await createSecurityAlert({
        req,
        tipo: 'LOGIN_FALHADO',
        utilizadorId: user.id,
        emailTentativa: user.email,
        descricao: 'Tentativa de login em conta desativada.',
      });
      return next(new AppError(403, 'Conta desativada. Contacte o administrador.', 'ACCOUNT_DISABLED'));
    }

    // Isolamento de portal: ADMIN só entra no portal admin; operadores só entram no portal operadores
    if (expectedScope === 'admin' && user.perfil !== 'ADMIN') {
      await createSecurityAlert({
        req,
        tipo: 'TENTATIVA_ADMIN_NAO_AUTORIZADA',
        utilizadorId: user.id,
        emailTentativa: user.email,
        descricao: `Utilizador com perfil ${user.perfil} tentou autenticar-se no painel ADMIN.`,
      });
      return next(new AppError(403, 'Acesso restrito a administradores.', 'ADMIN_PORTAL_ONLY'));
    }
    if (expectedScope === 'operadores' && user.perfil === 'ADMIN') {
      return next(
        new AppError(403, 'Contas ADMIN devem aceder exclusivamente ao painel administrativo isolado.', 'USE_ADMIN_PORTAL')
      );
    }

    // Deteção de login suspeito (IP ou navegador diferente do habitual)
    if (user.ultimo_login_ip && user.ultimo_login_ip !== ip) {
      await createSecurityAlert({
        req,
        tipo: 'LOGIN_IP_NOVO',
        utilizadorId: user.id,
        emailTentativa: user.email,
        descricao: `Login bem-sucedido a partir de novo IP: ${ip} (anterior: ${user.ultimo_login_ip}).`,
      });
    } else if (user.ultimo_user_agent && ua && user.ultimo_user_agent !== ua) {
      await createSecurityAlert({
        req,
        tipo: 'LOGIN_NAVEGADOR_NOVO',
        utilizadorId: user.id,
        emailTentativa: user.email,
        descricao: 'Login bem-sucedido a partir de um novo navegador/dispositivo.',
      });
    }

    await db.query(
      `UPDATE utilizadores
       SET tentativas_falhas = 0,
           bloqueado_ate = NULL,
           ultimo_login_em = NOW(),
           ultimo_login_ip = ?,
           ultimo_user_agent = ?
       WHERE id = ?`,
      [ip, ua, user.id]
    );

    const jti = crypto.randomUUID();
    const token = jwt.sign(
      {
        sub: String(user.id),
        role: user.perfil,
        tv: Number(user.token_version),
        jti,
      },
      config.jwt.secret,
      {
        algorithm: config.jwt.algorithm,
        expiresIn: config.jwt.expiresIn,
        issuer: config.jwt.issuer,
        audience: config.jwt.audience,
      }
    );

    setSessionCookie(res, token);
    const csrfToken = issueCsrfCookie(res);

    await logAudit({
      req,
      utilizadorId: user.id,
      perfil: user.perfil,
      acao: 'LOGIN_SUCESSO',
      entidade: 'utilizadores',
      entidadeId: user.id,
      detalhes: { portal: expectedScope || 'desconhecido' },
      severidade: 'INFO',
    });

    return res.status(200).json({
      ok: true,
      csrfToken,
      user: {
        id: user.id,
        nome: user.nome,
        email: user.email,
        perfil: user.perfil,
        deve_trocar_senha: Boolean(user.deve_trocar_senha),
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function logout(req, res, next) {
  try {
    if (req.auth && req.auth.jti && req.user) {
      const expDate = req.auth.exp
        ? new Date(req.auth.exp * 1000)
        : new Date(Date.now() + config.cookie.maxAgeMs);

      await db.query(
        'INSERT IGNORE INTO sessoes_revogadas (jti, utilizador_id, expira_em) VALUES (?, ?, ?)',
        [req.auth.jti, req.user.id, expDate]
      );

      await logAudit({
        req,
        acao: 'LOGOUT',
        entidade: 'utilizadores',
        entidadeId: req.user.id,
        severidade: 'INFO',
      });
    }

    clearAuthCookies(res);
    return res.status(200).json({ ok: true, message: 'Sessão terminada com segurança.' });
  } catch (err) {
    clearAuthCookies(res);
    return next(err);
  }
}

async function me(req, res) {
  const csrfToken = issueCsrfCookie(res);
  return res.status(200).json({
    ok: true,
    csrfToken,
    user: req.user,
  });
}

async function forgotPassword(req, res, next) {
  try {
    const parsed = forgotPasswordSchema.parse(req.body);
    const ip = getClientIp(req);

    // Resposta sempre genérica para impedir enumeração de utilizadores
    const genericResponse = {
      ok: true,
      message: 'Se o e-mail estiver registado, será enviado um link temporário de redefinição.',
    };

    const rows = await db.query(
      'SELECT id, email, ativo FROM utilizadores WHERE email = ? LIMIT 1',
      [parsed.email]
    );
    const user = rows && rows[0] ? rows[0] : null;

    if (!user || !user.ativo) {
      return res.status(200).json(genericResponse);
    }

    // Invalida tokens anteriores não usados do mesmo utilizador
    await db.query(
      'UPDATE password_reset_tokens SET usado_em = NOW() WHERE utilizador_id = ? AND usado_em IS NULL',
      [user.id]
    );

    const rawToken = generateSecureToken(32); // 64 hex chars
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + config.security.passwordResetMinutes * 60 * 1000);

    await db.query(
      `INSERT INTO password_reset_tokens (utilizador_id, token_hash, expira_em, ip_pedido)
       VALUES (?, ?, ?, ?)`,
      [user.id, tokenHash, expiresAt, ip]
    );

    await logAudit({
      req,
      utilizadorId: user.id,
      acao: 'PASSWORD_RESET_SOLICITADO',
      entidade: 'password_reset_tokens',
      entidadeId: user.id,
      detalhes: { expira_em: expiresAt.toISOString() },
      severidade: 'INFO',
    });

    // Em produção NUNCA devolver o token na resposta HTTP (deve ser enviado via SMTP/e-mail transacional)
    if (config.env === 'development') {
      return res.status(200).json({
        ...genericResponse,
        dev_reset_url: `${config.urls.resetPasswordBase}?reset_token=${rawToken}`,
      });
    }

    return res.status(200).json(genericResponse);
  } catch (err) {
    return next(err);
  }
}

async function resetPassword(req, res, next) {
  try {
    const parsed = resetPasswordSchema.parse(req.body);
    const tokenHash = sha256Hex(parsed.token);

    const rows = await db.query(
      `SELECT id, utilizador_id, expira_em, usado_em
       FROM password_reset_tokens
       WHERE token_hash = ?
       LIMIT 1`,
      [tokenHash]
    );
    const resetRow = rows && rows[0] ? rows[0] : null;

    if (!resetRow || resetRow.usado_em || new Date(resetRow.expira_em).getTime() < Date.now()) {
      await createSecurityAlert({
        req,
        tipo: 'TOKEN_INVALIDO',
        descricao: 'Tentativa de redefinição de palavra-passe com token inválido ou expirado.',
      });
      return next(new AppError(400, 'Link de redefinição inválido ou expirado.', 'RESET_TOKEN_INVALID'));
    }

    const newHash = await bcrypt.hash(parsed.nova_password, config.security.bcryptRounds);

    await db.withTransaction(async (conn) => {
      await conn.execute(
        'UPDATE password_reset_tokens SET usado_em = NOW() WHERE id = ?',
        [resetRow.id]
      );
      await conn.execute(
        `UPDATE utilizadores
         SET password_hash = ?,
             deve_trocar_senha = 0,
             tentativas_falhas = 0,
             bloqueado_ate = NULL,
             token_version = token_version + 1
         WHERE id = ?`,
        [newHash, resetRow.utilizador_id]
      );
    });

    await logAudit({
      req,
      utilizadorId: resetRow.utilizador_id,
      acao: 'PASSWORD_RESET_CONCLUIDO',
      entidade: 'utilizadores',
      entidadeId: resetRow.utilizador_id,
      severidade: 'WARNING',
    });

    return res.status(200).json({
      ok: true,
      message: 'Palavra-passe atualizada com sucesso. Inicie sessão novamente.',
    });
  } catch (err) {
    return next(err);
  }
}

async function changePassword(req, res, next) {
  try {
    const parsed = changePasswordSchema.parse(req.body);
    const rows = await db.query('SELECT password_hash FROM utilizadores WHERE id = ? LIMIT 1', [req.user.id]);
    if (!rows || rows.length === 0) {
      return next(new AppError(404, 'Utilizador não encontrado.', 'NOT_FOUND'));
    }

    const matches = await bcrypt.compare(parsed.password_atual, rows[0].password_hash);
    if (!matches) {
      return next(new AppError(400, 'Palavra-passe atual incorreta.', 'INVALID_CURRENT_PASSWORD'));
    }
    if (parsed.nova_password === parsed.password_atual) {
      return next(new AppError(400, 'A nova palavra-passe deve ser diferente da atual.', 'SAME_PASSWORD'));
    }

    const newHash = await bcrypt.hash(parsed.nova_password, config.security.bcryptRounds);
    await db.query(
      `UPDATE utilizadores
       SET password_hash = ?, deve_trocar_senha = 0, token_version = token_version + 1
       WHERE id = ?`,
      [newHash, req.user.id]
    );

    await logAudit({
      req,
      acao: 'PASSWORD_ALTERADA',
      entidade: 'utilizadores',
      entidadeId: req.user.id,
      severidade: 'INFO',
    });

    clearAuthCookies(res);
    return res.status(200).json({
      ok: true,
      message: 'Palavra-passe alterada. Por segurança, inicie sessão novamente.',
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  login,
  logout,
  me,
  forgotPassword,
  resetPassword,
  changePassword,
};
