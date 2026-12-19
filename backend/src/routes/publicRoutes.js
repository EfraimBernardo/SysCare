'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const qrController = require('../controllers/qrController');

const router = express.Router();

const publicLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, code: 'RATE_LIMITED', message: 'Demasiados pedidos. Tente novamente em instantes.' },
});

// Tracking público via token aleatório não sequencial
router.get('/tracking/:token', publicLimiter, qrController.publicTracking);

// Webhook de pagamento assinado obrigatoriamente via HMAC-SHA256
router.post('/webhooks/pagamento', publicLimiter, qrController.pagamentoWebhook);

module.exports = router;
