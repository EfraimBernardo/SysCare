'use strict';

const express = require('express');
const { ROLES, OPERATOR_ROLES } = require('../config/constants');
const { authMiddleware } = require('../middlewares/authMiddleware');
const { requireRole } = require('../middlewares/roleMiddleware');
const { csrfProtect } = require('../middlewares/auditMiddleware');
const { createUploadMiddleware } = require('../middlewares/uploadMiddleware');
const clientesController = require('../controllers/clientesController');
const ordensController = require('../controllers/ordensController');
const stockController = require('../controllers/stockController');
const remotoController = require('../controllers/remotoController');
const qrController = require('../controllers/qrController');
const relatoriosController = require('../controllers/relatoriosController');

const router = express.Router();

// Apenas operadores autenticados (ou ADMIN em supervisão de leitura)
router.use(authMiddleware);
router.use(requireRole(...OPERATOR_ROLES, ROLES.ADMIN));
router.use(csrfProtect);

// Dashboard e Relatórios
router.get('/dashboard', relatoriosController.getDashboardOperacional);
router.get('/relatorios', requireRole(ROLES.GESTOR, ROLES.ADMIN), relatoriosController.getRelatorios);

// Lista de técnicos para atribuição
router.get('/tecnicos', ordensController.listTecnicos);

// Clientes
router.get('/clientes', clientesController.listClientes);
router.get('/clientes/:id', clientesController.getCliente);
router.post('/clientes', requireRole(ROLES.GESTOR, ROLES.ATENDENTE, ROLES.ADMIN), clientesController.createCliente);
router.put('/clientes/:id', requireRole(ROLES.GESTOR, ROLES.ATENDENTE, ROLES.ADMIN), clientesController.updateCliente);

// Ordens de Serviço
router.get('/ordens', ordensController.listOrdens);
router.get('/ordens/:id', ordensController.getOrdem);
router.post('/ordens', requireRole(ROLES.GESTOR, ROLES.ATENDENTE, ROLES.ADMIN), ordensController.createOrdem);
router.patch('/ordens/:id', ordensController.updateOrdem);
router.patch('/ordens/:id/estado', ordensController.updateStatus);
router.post('/ordens/:id/pecas', ordensController.addPeca);
router.delete(
  '/ordens/:id/pecas/:itemId',
  requireRole(ROLES.GESTOR, ROLES.TECNICO, ROLES.ADMIN),
  ordensController.removePeca
);
router.post('/ordens/:id/qc', ordensController.submitQc);
router.get('/ordens/:id/qr', qrController.getOrderQr);

// Uploads seguros com validação de magic bytes
router.post(
  '/ordens/:id/anexos/recepcao',
  requireRole(ROLES.GESTOR, ROLES.ATENDENTE, ROLES.TECNICO, ROLES.ADMIN),
  createUploadMiddleware('RECEPCAO'),
  ordensController.uploadAnexo
);
router.post(
  '/ordens/:id/anexos/remoto',
  requireRole(ROLES.GESTOR, ROLES.TECNICO, ROLES.ADMIN),
  createUploadMiddleware('REMOTO'),
  ordensController.uploadAnexo
);
router.get('/anexos/:anexoId/download', ordensController.downloadAnexo);

// Suporte Remoto
router.get('/remoto', remotoController.listSessoes);
router.post('/remoto', requireRole(ROLES.GESTOR, ROLES.TECNICO, ROLES.ADMIN), remotoController.createSessao);
router.patch('/remoto/:id', requireRole(ROLES.GESTOR, ROLES.TECNICO, ROLES.ADMIN), remotoController.updateSessao);

// Stock de Peças
router.get('/stock', stockController.listPecas);
router.get('/stock/alertas', stockController.listAlertasStock);
router.get('/stock/movimentos', requireRole(ROLES.GESTOR, ROLES.ADMIN), stockController.listMovimentos);
router.post('/stock', requireRole(ROLES.GESTOR, ROLES.ADMIN), stockController.createPeca);
router.patch('/stock/:id', requireRole(ROLES.GESTOR, ROLES.ADMIN), stockController.updatePeca);
router.post('/stock/:id/movimento', requireRole(ROLES.GESTOR, ROLES.ADMIN), stockController.moveStock);

module.exports = router;
