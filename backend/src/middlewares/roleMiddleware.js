'use strict';

const { ROLES } = require('../config/constants');
const { config } = require('../config/env');
const { AppError } = require('../utils/errors');
const { getClientIp } = require('../utils/security');
const { createSecurityAlert } = require('../services/auditService');

function requireRole(...allowedRoles) {
  return async (req, res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'Autenticação necessária.', 'UNAUTHENTICATED'));
    }

    if (!allowedRoles.includes(req.user.perfil)) {
      if (allowedRoles.includes(ROLES.ADMIN) && allowedRoles.length === 1) {
        await createSecurityAlert({
          req,
          tipo: 'TENTATIVA_ADMIN_NAO_AUTORIZADA',
          utilizadorId: req.user.id,
          emailTentativa: req.user.email,
          descricao: `Utilizador (${req.user.perfil}) tentou aceder à rota restrita de ADMIN: ${req.method} ${req.originalUrl}`,
        });
      }
      return next(new AppError(403, 'Acesso negado para o seu perfil.', 'FORBIDDEN'));
    }

    return next();
  };
}

async function adminIpAllowlist(req, res, next) {
  if (!config.adminIpAllowlist || config.adminIpAllowlist.length === 0) {
    return next();
  }
  const ip = getClientIp(req);
  if (!config.adminIpAllowlist.includes(ip)) {
    await createSecurityAlert({
      req,
      tipo: 'TENTATIVA_ADMIN_NAO_AUTORIZADA',
      utilizadorId: req.user ? req.user.id : null,
      emailTentativa: req.user ? req.user.email : null,
      descricao: `Acesso ADMIN bloqueado por IP fora da allowlist: ${ip}`,
    });
    return next(new AppError(403, 'Acesso à administração não autorizado a partir deste IP.', 'IP_NOT_ALLOWED'));
  }
  return next();
}

module.exports = {
  requireRole,
  adminIpAllowlist,
};
