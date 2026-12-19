'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { config } = require('../config/env');
const { authMiddleware } = require('../middlewares/authMiddleware');
const { csrfProtect } = require('../middlewares/auditMiddleware');
const authController = require('../controllers/authController');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: config.security.rateLimitWindowMs,
  max: config.security.rateLimitMaxAuth,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    ok: false,
    code: 'TOO_MANY_ATTEMPTS',
    message: 'Demasiadas tentativas. Aguarde alguns minutos antes de tentar novamente.',
  },
});

router.post('/login', authLimiter, csrfProtect, authController.login);
router.post('/forgot-password', authLimiter, csrfProtect, authController.forgotPassword);
router.post('/reset-password', authLimiter, csrfProtect, authController.resetPassword);

router.get('/me', authMiddleware, authController.me);
router.post('/logout', authMiddleware, csrfProtect, authController.logout);
router.post('/change-password', authMiddleware, csrfProtect, authController.changePassword);

module.exports = router;
