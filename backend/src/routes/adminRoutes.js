'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { ROLES } = require('../config/constants');
const { authMiddleware } = require('../middlewares/authMiddleware');
const { requireRole, adminIpAllowlist } = require('../middlewares/roleMiddleware');
const { csrfProtect } = require('../middlewares/auditMiddleware');
const adminUsersController = require('../controllers/adminUsersController');
const adminConfigController = require('../controllers/adminConfigController');
const adminLogsController = require('../controllers/adminLogsController');
const ordensController = require('../controllers/ordensController');

const router = express.Router();

// Rate limit mais apertado na área de administração
const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, code: 'RATE_LIMITED', message: 'Limite de pedidos excedido na área administrativa.' },
});

// Área do ADMIN duplamente trancada: rate limit + autenticação + IP allowlist + RBAC estrito + CSRF
router.use(adminLimiter);
router.use(authMiddleware);
router.use(adminIpAllowlist);
router.use(requireRole(ROLES.ADMIN));
router.use(csrfProtect);

// Visão geral / KPIs em tempo real
router.get('/overview', adminLogsController.getAdminOverview);

// Gestão de utilizadores
router.get('/utilizadores', adminUsersController.listUsers);
router.post('/utilizadores', adminUsersController.createUser);
router.patch('/utilizadores/:id', adminUsersController.updateUser);
router.post('/utilizadores/:id/revogar-sessoes', adminUsersController.revokeSessions);

// Supervisão de todas as ordens
router.get('/ordens', ordensController.listOrdens);
router.get('/ordens/:id', ordensController.getOrdem);
router.patch('/ordens/:id/estado', ordensController.updateStatus);

// Logs de auditoria e alertas de segurança
router.get('/logs', adminLogsController.listLogs);
router.get('/alertas', adminLogsController.listSecurityAlerts);
router.patch('/alertas/:id/resolver', adminLogsController.resolveSecurityAlert);

// Configurações do sistema
router.get('/configuracoes', adminConfigController.listConfigs);
router.put('/configuracoes/:chave', adminConfigController.updateConfig);

module.exports = router;
