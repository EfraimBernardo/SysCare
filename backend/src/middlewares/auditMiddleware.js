'use strict';

const { config } = require('../config/env');
const { AppError } = require('../utils/errors');
const { generateSecureToken, timingSafeEqualStr } = require('../utils/security');
const { createSecurityAlert } = require('../services/auditService');

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function forceHttpsMiddleware(req, res, next) {
  if (!config.forceHttps) return next();
  const isSecure = req.secure || req.get('x-forwarded-proto') === 'https';
  if (!isSecure) {
    // Mitiga Host Header Injection: permite apenas hosts presentes na allowlist CORS
    const rawHost = String(req.get('host') || '').trim();
    const allowedHosts = config.cors.allowedOrigins
      .map((o) => {
        try { return new URL(o).host; } catch { return null; }
      })
      .filter(Boolean);
    const safeHost = allowedHosts.includes(rawHost) ? rawHost : (allowedHosts[0] || '');
    if (safeHost && (req.method === 'GET' || req.method === 'HEAD')) {
      return res.redirect(308, `https://${safeHost}${req.originalUrl}`);
    }
    return next(new AppError(403, 'Ligação HTTPS obrigatória.', 'HTTPS_REQUIRED'));
  }
  return next();
}

function blockSensitivePaths(req, res, next) {
  let decodedPath = req.path || '';
  try {
    // Decodifica até 2 níveis para bloquear double-encoding (ex: %252e%252e)
    for (let i = 0; i < 2; i += 1) {
      const nextDecoded = decodeURIComponent(decodedPath);
      if (nextDecoded === decodedPath) break;
      decodedPath = nextDecoded;
    }
  } catch {
    return next(new AppError(400, 'Caminho de pedido inválido.', 'BAD_PATH'));
  }

  const lower = decodedPath.toLowerCase();
  const blockedPatterns = [
    /(^|\/)\.(env|git|htaccess|htpasswd|svn|ds_store)/i,
    /\.\.(\/|\\)/,
    /\/(database|src|node_modules)\//i,
    /\/(package|package-lock)\.json$/i,
    /\.(sql|bak|log|pem|key|crt|p12|sh)$/i,
  ];

  if (blockedPatterns.some((re) => re.test(lower))) {
    return next(new AppError(403, 'Acesso bloqueado.', 'FORBIDDEN_PATH'));
  }
  return next();
}

function issueCsrfCookie(res) {
  const token = generateSecureToken(24);
  res.cookie(config.cookie.csrfName, token, {
    httpOnly: false, // O frontend precisa ler e reenviar no header X-CSRF-Token (double-submit)
    secure: config.cookie.secure,
    sameSite: config.cookie.sameSite,
    domain: config.cookie.domain,
    path: '/',
    maxAge: config.cookie.maxAgeMs,
  });
  return token;
}

/**
 * Proteção CSRF dupla:
 * 1) Verifica Origin/Referer contra CORS_ALLOWED_ORIGINS quando presente.
 * 2) Exige que o header X-CSRF-Token corresponda exatamente ao cookie syscare_csrf
 *    para todos os pedidos mutáveis autenticados por cookie.
 */
async function csrfProtect(req, res, next) {
  if (!STATE_CHANGING_METHODS.has(req.method)) {
    return next();
  }

  // Webhook assinado por HMAC não usa cookie de sessão
  if (req.path === '/webhooks/pagamento' || req.originalUrl.startsWith('/api/public/webhooks/')) {
    return next();
  }

  // Verifica Origin quando enviado pelo navegador
  const origin = req.get('origin');
  if (origin && config.cors.allowedOrigins.length > 0 && !config.cors.allowedOrigins.includes(origin)) {
    await createSecurityAlert({
      req,
      tipo: 'CSRF_REJEITADO',
      descricao: `Pedido mutável bloqueado por Origin não autorizado: ${origin}`,
    });
    return next(new AppError(403, 'Origem do pedido inválida (CSRF).', 'CSRF_ORIGIN_MISMATCH'));
  }

  // Login, forgot-password e reset-password exigem apenas Origin válido (não há sessão ainda)
  const exemptPaths = ['/api/auth/login', '/api/auth/forgot-password', '/api/auth/reset-password'];
  const cleanUrl = (req.originalUrl || '').split('?')[0];
  if (exemptPaths.includes(cleanUrl)) {
    return next();
  }

  const cookieToken = req.cookies ? req.cookies[config.cookie.csrfName] : null;
  const headerToken = req.get('x-csrf-token');

  if (!cookieToken || !headerToken || !timingSafeEqualStr(String(cookieToken), String(headerToken))) {
    await createSecurityAlert({
      req,
      tipo: 'CSRF_REJEITADO',
      utilizadorId: req.user ? req.user.id : null,
      descricao: `Token CSRF ausente ou inválido em ${req.method} ${cleanUrl}`,
    });
    return next(new AppError(403, 'Falha na validação anti-CSRF.', 'CSRF_TOKEN_INVALID'));
  }

  return next();
}

module.exports = {
  forceHttpsMiddleware,
  blockSensitivePaths,
  issueCsrfCookie,
  csrfProtect,
};
