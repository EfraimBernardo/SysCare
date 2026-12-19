'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { config } = require('./config/env');
const { notFoundHandler, errorHandler } = require('./utils/errors');
const { forceHttpsMiddleware, blockSensitivePaths } = require('./middlewares/auditMiddleware');

const authRoutes = require('./routes/authRoutes');
const adminRoutes = require('./routes/adminRoutes');
const operacaoRoutes = require('./routes/operacaoRoutes');
const publicRoutes = require('./routes/publicRoutes');

function createApp() {
  const app = express();

  // Esconde stack tecnológica
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  // Força HTTPS em produção (e quando FORCE_HTTPS=true)
  app.use(forceHttpsMiddleware);

  // Bloqueia tentativas de acesso a ficheiros sensíveis (.env, .git, *.sql, path traversal)
  app.use(blockSensitivePaths);

  // Cabeçalhos de segurança HTTP completos
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
        },
      },
      hsts: config.isProd
        ? { maxAge: 31536000, includeSubDomains: true, preload: true }
        : false,
      frameguard: { action: 'deny' },
      noSniff: true,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      crossOriginResourcePolicy: { policy: 'same-site' },
    })
  );

  // Permissions-Policy explícito
  app.use((req, res, next) => {
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()'
    );
    next();
  });

  // CORS restrito exclusivamente à allowlist configurada no .env
  const corsOptions = {
    origin: (origin, callback) => {
      // Pedidos same-origin/CLI/server-to-server sem header Origin
      if (!origin) return callback(null, true);
      if (config.cors.allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      const err = new Error('Origem não autorizada pelo CORS.');
      err.code = 'CORS_BLOCKED';
      return callback(err, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-CSRF-Token',
      'X-SysCare-Portal',
      'X-SysCare-Signature',
      'X-SysCare-Timestamp',
    ],
    maxAge: 600,
  };
  app.use(cors(corsOptions));

  // Rate limit global da API
  app.use(
    '/api',
    rateLimit({
      windowMs: config.security.rateLimitWindowMs,
      max: config.security.rateLimitMaxGlobal,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Limite global de pedidos atingido. Tente novamente mais tarde.',
      },
    })
  );

  // Parser JSON com captura do corpo bruto (rawBody) para validar assinatura HMAC de webhooks
  app.use(
    express.json({
      limit: '256kb',
      verify: (req, res, buf) => {
        if (buf && buf.length > 0) {
          req.rawBody = Buffer.from(buf);
        }
      },
    })
  );
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));
  app.use(cookieParser());

  // Healthcheck minimalista (sem vazar segredos, versões ou detalhes de infraestrutura)
  app.get('/api/health', (req, res) => {
    res.status(200).json({ ok: true, status: 'operational' });
  });

  // Rotas modulares da API REST
  app.use('/api/auth', authRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/operacao', operacaoRoutes);
  app.use('/api/public', publicRoutes);

  // 404 e tratamento centralizado de erros
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
