'use strict';

const db = require('../config/db');
const { config } = require('../config/env');
const { getClientIp, sanitizeText } = require('../utils/security');

async function logAudit({
  req = null,
  utilizadorId = null,
  perfil = null,
  acao,
  entidade = null,
  entidadeId = null,
  detalhes = null,
  severidade = 'INFO',
}) {
  try {
    const ip = req ? getClientIp(req) : null;
    const ua = req ? sanitizeText(String(req.get('user-agent') || ''), 255) : null;
    const actorId = utilizadorId !== null ? utilizadorId : req && req.user ? req.user.id : null;
    const actorRole = perfil !== null ? perfil : req && req.user ? req.user.perfil : null;

    await db.query(
      `INSERT INTO logs_auditoria
        (utilizador_id, perfil, acao, entidade, entidade_id, detalhes, ip_address, user_agent, severidade)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        actorId,
        actorRole,
        sanitizeText(acao, 80),
        entidade ? sanitizeText(entidade, 60) : null,
        entidadeId !== null && entidadeId !== undefined ? String(entidadeId).slice(0, 60) : null,
        detalhes ? JSON.stringify(detalhes) : null,
        ip,
        ua,
        severidade,
      ]
    );
  } catch (err) {
    if (!config.isTest) {
      console.error('[AuditService] Falha ao gravar log de auditoria:', err.message);
    }
  }
}

async function notifySecurityWebhook(payload) {
  if (!config.webhook.securityAlertUrl) return;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    await fetch(config.webhook.securityAlertUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);
  } catch (err) {
    if (!config.isTest) {
      console.error('[SecurityAlertWebhook] Falha ao notificar:', err.message);
    }
  }
}

async function createSecurityAlert({
  req = null,
  tipo,
  utilizadorId = null,
  emailTentativa = null,
  descricao,
}) {
  const ip = req ? getClientIp(req) : null;
  const ua = req ? sanitizeText(String(req.get('user-agent') || ''), 255) : null;
  const safeDesc = sanitizeText(descricao, 500);
  const safeEmail = emailTentativa ? sanitizeText(String(emailTentativa).toLowerCase(), 160) : null;

  try {
    await db.query(
      `INSERT INTO alertas_seguranca
        (tipo, utilizador_id, email_tentativa, ip_address, user_agent, descricao)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [tipo, utilizadorId, safeEmail, ip, ua, safeDesc]
    );

    await logAudit({
      req,
      utilizadorId,
      acao: `ALERTA_${tipo}`,
      entidade: 'alertas_seguranca',
      detalhes: { email_tentativa: safeEmail, descricao: safeDesc },
      severidade: tipo === 'LOGIN_FALHADO' ? 'WARNING' : 'CRITICAL',
    });

    // Notificação assíncrona opcional para webhook configurado pelo ADMIN
    notifySecurityWebhook({
      sistema: 'SysCare',
      tipo,
      email_tentativa: safeEmail,
      ip_address: ip,
      descricao: safeDesc,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    if (!config.isTest) {
      console.error('[AuditService] Falha ao gravar alerta de segurança:', err.message);
    }
  }
}

module.exports = {
  logAudit,
  createSecurityAlert,
};
