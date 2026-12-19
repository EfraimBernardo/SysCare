'use strict';

const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PROD = NODE_ENV === 'production';

function parseList(val) {
  if (!val) return [];
  return String(val)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseBool(val, fallback = false) {
  if (val === undefined || val === null || val === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(val).trim().toLowerCase());
}

function parseIntSafe(val, fallback, min, max) {
  const num = Number.parseInt(val, 10);
  if (!Number.isFinite(num)) return fallback;
  if (min !== undefined && num < min) return min;
  if (max !== undefined && num > max) return max;
  return num;
}

const config = {
  env: NODE_ENV,
  isProd: IS_PROD,
  isTest: NODE_ENV === 'test',
  port: parseIntSafe(process.env.PORT, 3000, 1, 65535),
  trustProxy: parseIntSafe(process.env.TRUST_PROXY, 1, 0, 10),
  forceHttps: parseBool(process.env.FORCE_HTTPS, IS_PROD),

  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseIntSafe(process.env.DB_PORT, 3306, 1, 65535),
    name: process.env.DB_NAME || 'syscare_db',
    user: process.env.DB_USER || 'syscare_app',
    password: process.env.DB_PASSWORD || '',
    connectionLimit: parseIntSafe(process.env.DB_CONNECTION_LIMIT, 10, 1, 100),
    ssl: parseBool(process.env.DB_SSL, IS_PROD),
  },

  jwt: {
    secret: process.env.JWT_SECRET || '',
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
    algorithm: 'HS256',
    issuer: 'syscare-api',
    audience: 'syscare-web',
  },

  cookie: {
    name: process.env.COOKIE_NAME || 'syscare_session',
    csrfName: 'syscare_csrf',
    secure: parseBool(process.env.COOKIE_SECURE, IS_PROD),
    sameSite: (process.env.COOKIE_SAME_SITE || (IS_PROD ? 'strict' : 'lax')).toLowerCase(),
    domain: process.env.COOKIE_DOMAIN || undefined,
    maxAgeMs: 8 * 60 * 60 * 1000,
  },

  cors: {
    allowedOrigins: parseList(process.env.CORS_ALLOWED_ORIGINS),
  },

  adminIpAllowlist: parseList(process.env.ADMIN_IP_ALLOWLIST),

  webhook: {
    paymentSecret: process.env.PAYMENT_WEBHOOK_SECRET || '',
    toleranceSeconds: parseIntSafe(process.env.PAYMENT_WEBHOOK_TOLERANCE_SECONDS, 300, 30, 3600),
    securityAlertUrl: process.env.SECURITY_ALERT_WEBHOOK_URL || '',
  },

  urls: {
    publicTrackingBase:
      process.env.PUBLIC_TRACKING_BASE_URL || 'http://localhost:5500/frontend-operadores/tracking.html',
    resetPasswordBase:
      process.env.RESET_PASSWORD_BASE_URL || 'http://localhost:5500/frontend-operadores/index.html',
  },

  security: {
    maxUploadMb: parseIntSafe(process.env.MAX_UPLOAD_MB, 5, 1, 20),
    maxLoginAttempts: parseIntSafe(process.env.MAX_LOGIN_ATTEMPTS, 5, 3, 20),
    loginLockoutMinutes: parseIntSafe(process.env.LOGIN_LOCKOUT_MINUTES, 15, 1, 1440),
    passwordResetMinutes: parseIntSafe(process.env.PASSWORD_RESET_MINUTES, 20, 5, 120),
    bcryptRounds: parseIntSafe(process.env.BCRYPT_ROUNDS, 12, 10, 14),
    rateLimitWindowMs: parseIntSafe(process.env.RATE_LIMIT_WINDOW_MINUTES, 15, 1, 120) * 60 * 1000,
    rateLimitMaxGlobal: parseIntSafe(process.env.RATE_LIMIT_MAX_GLOBAL, 300, 20, 5000),
    rateLimitMaxAuth: parseIntSafe(process.env.RATE_LIMIT_MAX_AUTH, 10, 3, 100),
  },
};

function validateEnv({ allowWeakInDev = false } = {}) {
  const errors = [];
  const warnings = [];

  if (!config.jwt.secret || config.jwt.secret.length < 32) {
    errors.push('JWT_SECRET é obrigatório e deve ter pelo menos 32 caracteres.');
  }
  if (/SUBSTITUA|CHANGE_ME|secret|password/i.test(config.jwt.secret) && config.isProd) {
    errors.push('JWT_SECRET em produção contém valor placeholder/fraco.');
  }

  if (config.isProd) {
    if (!config.db.password) errors.push('DB_PASSWORD é obrigatório em produção.');
    if (config.db.user === 'root') errors.push('DB_USER não deve ser "root" em produção.');
    if (!config.cookie.secure) errors.push('COOKIE_SECURE deve ser true em produção (HTTPS).');
    if (!config.forceHttps) warnings.push('FORCE_HTTPS está desativado em produção.');
    if (config.cors.allowedOrigins.length === 0) {
      errors.push('CORS_ALLOWED_ORIGINS deve listar explicitamente os domínios permitidos em produção.');
    }
    if (config.cors.allowedOrigins.includes('*')) {
      errors.push('CORS_ALLOWED_ORIGINS não pode conter wildcard "*" com credenciais.');
    }
    if (!config.webhook.paymentSecret || config.webhook.paymentSecret.length < 32) {
      errors.push('PAYMENT_WEBHOOK_SECRET é obrigatório em produção (mínimo 32 caracteres).');
    }
    if (config.security.bcryptRounds < 12) {
      errors.push('BCRYPT_ROUNDS deve ser >= 12 em produção.');
    }
  } else if (!allowWeakInDev) {
    if (config.cors.allowedOrigins.includes('*')) {
      errors.push('CORS_ALLOWED_ORIGINS não pode conter wildcard "*".');
    }
    if (!config.webhook.paymentSecret || config.webhook.paymentSecret.length < 32) {
      warnings.push('PAYMENT_WEBHOOK_SECRET ausente/curto: webhook de pagamento será recusado até ser configurado.');
    }
    if (!config.db.password) {
      warnings.push('DB_PASSWORD vazio — defina credenciais seguras no ficheiro .env.');
    }
  }

  return { errors, warnings };
}

module.exports = { config, validateEnv };
