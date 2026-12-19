'use strict';

const db = require('../config/db');
const { config } = require('../config/env');
const { STATUS_LABELS } = require('../config/constants');
const { AppError } = require('../utils/errors');
const { idParamSchema, qrTokenSchema, pagamentoWebhookSchema } = require('../utils/validators');
const { sha256Hex, verifyWebhookSignature, roundMoney } = require('../utils/security');
const { generateQrDataUrl } = require('../services/qrService');
const { logAudit, createSecurityAlert } = require('../services/auditService');

async function getOrderQr(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const rows = await db.query(
      'SELECT id, numero_ordem, qr_token, tecnico_id FROM ordens_servico WHERE id = ? LIMIT 1',
      [id]
    );
    if (!rows || rows.length === 0) {
      return next(new AppError(404, 'Ordem não encontrada.', 'ORDER_NOT_FOUND'));
    }
    const ordem = rows[0];
    if (req.user.perfil === 'TECNICO' && ordem.tecnico_id && Number(ordem.tecnico_id) !== Number(req.user.id)) {
      return next(new AppError(403, 'Sem permissão para gerar QR desta ordem.', 'FORBIDDEN'));
    }

    const { trackingUrl, dataUrl } = await generateQrDataUrl(ordem.qr_token);
    return res.status(200).json({
      ok: true,
      data: {
        numero_ordem: ordem.numero_ordem,
        token: ordem.qr_token,
        tracking_url: trackingUrl,
        qr_data_url: dataUrl,
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Endpoint público de acompanhamento via QR Code.
 * NÃO expõe PII (sem e-mail, telefone, NIF, morada, notas internas ou preços detalhados).
 */
async function publicTracking(req, res, next) {
  try {
    const { token } = qrTokenSchema.parse(req.params);

    const cfgRows = await db.query(
      "SELECT valor FROM configuracoes_sistema WHERE chave = 'permitir_tracking_qr' LIMIT 1"
    );
    if (cfgRows && cfgRows[0] && String(cfgRows[0].valor).toLowerCase() === 'false') {
      return next(new AppError(403, 'Acompanhamento público temporariamente desativado.', 'TRACKING_DISABLED'));
    }

    const rows = await db.query(
      `SELECT o.id, o.numero_ordem, o.tipo, o.equipamento_tipo, o.marca, o.estado,
              o.previsao_entrega, o.pago, o.garantia_dias, o.criado_em, o.atualizado_em, o.entregue_em
       FROM ordens_servico o
       WHERE o.qr_token = ?
       LIMIT 1`,
      [token]
    );

    if (!rows || rows.length === 0) {
      return next(new AppError(404, 'Código de acompanhamento não encontrado.', 'TRACKING_NOT_FOUND'));
    }

    const ordem = rows[0];
    const historico = await db.query(
      `SELECT estado_novo, criado_em
       FROM ordens_historico
       WHERE ordem_id = ?
       ORDER BY criado_em ASC`,
      [ordem.id]
    );

    return res.status(200).json({
      ok: true,
      data: {
        numero_ordem: ordem.numero_ordem,
        modalidade: ordem.tipo,
        equipamento: `${ordem.equipamento_tipo}${ordem.marca ? ` ${ordem.marca}` : ''}`,
        estado: ordem.estado,
        estado_label: STATUS_LABELS[ordem.estado] || ordem.estado,
        previsao_entrega: ordem.previsao_entrega,
        pago: Boolean(ordem.pago),
        garantia_dias: ordem.garantia_dias,
        criado_em: ordem.criado_em,
        atualizado_em: ordem.atualizado_em,
        entregue_em: ordem.entregue_em,
        timeline: historico.map((h) => ({
          estado: h.estado_novo,
          label: STATUS_LABELS[h.estado_novo] || h.estado_novo,
          data: h.criado_em,
        })),
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Webhook de pagamento com verificação obrigatória HMAC-SHA256 + timestamp replay protection + idempotência.
 * Confere o valor pago contra o total_final real calculado no servidor!
 */
async function pagamentoWebhook(req, res, next) {
  try {
    const rawBody = req.rawBody;
    const signatureHeader = req.get('x-syscare-signature');
    const timestampHeader = req.get('x-syscare-timestamp');

    const check = verifyWebhookSignature({
      rawBody,
      signatureHeader,
      timestampHeader,
      secret: config.webhook.paymentSecret,
      toleranceSeconds: config.webhook.toleranceSeconds,
    });

    if (!check.valid) {
      await createSecurityAlert({
        req,
        tipo: 'WEBHOOK_ASSINATURA_INVALIDA',
        descricao: `Webhook de pagamento rejeitado (${check.reason}).`,
      });
      return next(new AppError(401, 'Assinatura do webhook inválida.', 'INVALID_WEBHOOK_SIGNATURE'));
    }

    const parsed = pagamentoWebhookSchema.parse(req.body);
    const payloadHash = sha256Hex(rawBody || JSON.stringify(parsed));

    await db.withTransaction(async (conn) => {
      // Idempotência: ignora eventos já processados
      const [existing] = await conn.execute(
        'SELECT id FROM pagamentos_eventos WHERE webhook_event_id = ? LIMIT 1',
        [parsed.event_id]
      );
      if (existing && existing.length > 0) {
        return;
      }

      const [ordemRows] = await conn.execute(
        'SELECT id, total_final, pago FROM ordens_servico WHERE numero_ordem = ? FOR UPDATE',
        [parsed.numero_ordem]
      );
      if (!ordemRows || ordemRows.length === 0) {
        throw new AppError(404, 'Ordem referenciada no webhook não encontrada.', 'ORDER_NOT_FOUND');
      }
      const ordem = ordemRows[0];

      // Confirma moeda e valor no servidor (evita pagamento parcial ou moeda desvalorizada)
      const [cfgMoeda] = await conn.execute(
        "SELECT valor FROM configuracoes_sistema WHERE chave = 'moeda' LIMIT 1"
      );
      const expectedMoeda = (cfgMoeda && cfgMoeda[0] && cfgMoeda[0].valor
        ? String(cfgMoeda[0].valor)
        : 'AOA'
      ).toUpperCase();
      if (parsed.estado === 'PAGO' && parsed.moeda.toUpperCase() !== expectedMoeda) {
        await createSecurityAlert({
          req,
          tipo: 'WEBHOOK_ASSINATURA_INVALIDA',
          descricao: `Moeda inválida no webhook para ${parsed.numero_ordem}: recebido ${parsed.moeda}, esperado ${expectedMoeda}.`,
        });
        throw new AppError(400, 'Moeda do pagamento divergente da configurada no servidor.', 'CURRENCY_MISMATCH');
      }

      if (parsed.estado === 'PAGO' && roundMoney(parsed.valor) < roundMoney(ordem.total_final)) {
        await createSecurityAlert({
          req,
          tipo: 'WEBHOOK_ASSINATURA_INVALIDA',
          descricao: `Pagamento inferior ao total do servidor para ${parsed.numero_ordem}: recebido ${parsed.valor}, esperado ${ordem.total_final}.`,
        });
        throw new AppError(400, 'Valor pago inferior ao total calculado pelo servidor.', 'AMOUNT_MISMATCH');
      }

      await conn.execute(
        `INSERT INTO pagamentos_eventos
          (webhook_event_id, ordem_id, estado, valor, moeda, metodo, referencia, assinatura_valida, payload_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        [
          parsed.event_id,
          ordem.id,
          parsed.estado,
          roundMoney(parsed.valor),
          parsed.moeda.toUpperCase(),
          parsed.metodo ?? null,
          parsed.referencia ?? null,
          payloadHash,
        ]
      );

      if (parsed.estado === 'PAGO') {
        await conn.execute(
          `UPDATE ordens_servico
           SET pago = 1, metodo_pagamento = ?, referencia_pagamento = ?, pago_em = NOW()
           WHERE id = ?`,
          [parsed.metodo ?? 'WEBHOOK', parsed.referencia ?? parsed.event_id, ordem.id]
        );
      } else if (parsed.estado === 'ESTORNADO') {
        await conn.execute('UPDATE ordens_servico SET pago = 0 WHERE id = ?', [ordem.id]);
      }
    });

    await logAudit({
      req,
      acao: `WEBHOOK_PAGAMENTO_${parsed.estado}`,
      entidade: 'ordens_servico',
      entidadeId: parsed.numero_ordem,
      detalhes: { event_id: parsed.event_id, valor: parsed.valor, moeda: parsed.moeda },
      severidade: 'INFO',
    });

    return res.status(200).json({ ok: true, message: 'Evento de pagamento processado com sucesso.' });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getOrderQr,
  publicTracking,
  pagamentoWebhook,
};
