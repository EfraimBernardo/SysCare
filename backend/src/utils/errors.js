'use strict';

const { config } = require('../config/env');

class AppError extends Error {
  constructor(statusCode, message, code = 'APP_ERROR', details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

function notFoundHandler(req, res) {
  res.status(404).json({
    ok: false,
    code: 'NOT_FOUND',
    message: 'Recurso não encontrado.',
  });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  // Erros de validação Zod
  if (err && err.name === 'ZodError') {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Dados do formulário inválidos.',
      details: err.issues.map((i) => ({
        campo: i.path.join('.') || 'payload',
        mensagem: i.message,
      })),
    });
  }

  // Erros de JSON malformado
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({
      ok: false,
      code: 'INVALID_JSON',
      message: 'Corpo JSON inválido.',
    });
  }

  // Erros de Multer (Upload)
  if (err && err.name === 'MulterError') {
    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? `Ficheiro excede o limite máximo permitido (${config.security.maxUploadMb} MB).`
        : 'Falha ao processar ficheiro enviado.';
    return res.status(400).json({
      ok: false,
      code: 'UPLOAD_ERROR',
      message: msg,
    });
  }

  // Erros CORS bloqueados
  if (err && err.code === 'CORS_BLOCKED') {
    return res.status(403).json({
      ok: false,
      code: 'CORS_BLOCKED',
      message: 'Origem não autorizada.',
    });
  }

  // Erros operacionais esperados
  if (err && err.isOperational) {
    const payload = {
      ok: false,
      code: err.code,
      message: err.message,
    };
    if (err.details && !config.isProd) {
      payload.details = err.details;
    } else if (err.details && err.code === 'VALIDATION_ERROR') {
      payload.details = err.details;
    }
    return res.status(err.statusCode).json(payload);
  }

  // Erros MySQL conhecidos — nunca expor SQL ou esquema interno ao cliente
  if (err && err.code) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        ok: false,
        code: 'DUPLICATE_ENTRY',
        message: 'Registo duplicado. Verifique os valores únicos informados.',
      });
    }
    if (err.code === 'ER_NO_REFERENCED_ROW_2' || err.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.status(400).json({
        ok: false,
        code: 'FOREIGN_KEY_ERROR',
        message: 'Referência inválida ou registo associado a outros dados.',
      });
    }
    if (err.code === 'ER_SIGNAL_EXCEPTION') {
      return res.status(400).json({
        ok: false,
        code: 'BUSINESS_RULE_VIOLATION',
        message: 'Operação violou uma regra de integridade da base de dados.',
      });
    }
  }

  // Erro inesperado: log apenas no servidor (sem detalhes ao cliente em produção)
  if (!config.isTest) {
    console.error('[SysCare Error]', {
      method: req.method,
      path: req.originalUrl,
      name: err ? err.name : 'UnknownError',
      message: err ? err.message : String(err),
      ...(config.isProd ? {} : { stack: err ? err.stack : undefined }),
    });
  }

  return res.status(500).json({
    ok: false,
    code: 'INTERNAL_ERROR',
    message: 'Erro interno do servidor. Tente novamente mais tarde.',
    ...(config.isProd ? {} : { debug: err ? err.message : undefined }),
  });
}

module.exports = {
  AppError,
  notFoundHandler,
  errorHandler,
};
