'use strict';

const fs = require('fs');
const db = require('../config/db');
const { ROLES, ORDER_STATUS, ORDER_TYPES } = require('../config/constants');
const { AppError } = require('../utils/errors');
const {
  createOrdemSchema,
  updateOrdemSchema,
  updateStatusSchema,
  addPecaOrdemSchema,
  qcSchema,
  idParamSchema,
} = require('../utils/validators');
const { logAudit } = require('../services/auditService');
const { generateOrderQrToken } = require('../services/qrService');
const {
  getSystemTaxRate,
  getDefaultLaborFee,
  getDefaultWarrantyDays,
  calculateTotals,
  recalculateOrderTotalsWithConn,
  validateTransition,
} = require('../services/workflowService');
const { addPartToOrder, removePartFromOrder } = require('../services/stockService');
const { resolveSafeUploadPath } = require('../middlewares/uploadMiddleware');

function canAccessOrder(user, ordem) {
  if ([ROLES.ADMIN, ROLES.GESTOR, ROLES.ATENDENTE].includes(user.perfil)) {
    return true;
  }
  if (user.perfil === ROLES.TECNICO) {
    // Técnico só vê as suas próprias ordens ou ordens sem técnico ainda atribuído
    return !ordem.tecnico_id || Number(ordem.tecnico_id) === Number(user.id);
  }
  return false;
}

async function generateNumeroOrdem(conn) {
  const year = new Date().getUTCFullYear();
  const [rows] = await conn.execute(
    'SELECT numero_ordem FROM ordens_servico WHERE numero_ordem LIKE ? ORDER BY id DESC LIMIT 1 FOR UPDATE',
    [`OS-${year}-%`]
  );
  let nextSeq = 1001;
  if (rows && rows[0] && rows[0].numero_ordem) {
    const parts = rows[0].numero_ordem.split('-');
    const last = Number.parseInt(parts[2], 10);
    if (Number.isFinite(last)) nextSeq = last + 1;
  }
  return `OS-${year}-${nextSeq}`;
}

async function listTecnicos(req, res, next) {
  try {
    const rows = await db.query(
      "SELECT id, nome, especialidade FROM utilizadores WHERE perfil = 'TECNICO' AND ativo = 1 ORDER BY nome ASC"
    );
    return res.status(200).json({ ok: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

async function listOrdens(req, res, next) {
  try {
    const { tipo, estado, q } = req.query;
    const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));

    let sql = `
      SELECT o.id, o.numero_ordem, o.tipo, o.equipamento_tipo, o.marca, o.modelo,
             o.estado, o.prioridade, o.subtotal_pecas, o.mao_de_obra, o.valor_iva,
             o.total_final, o.pago, o.previsao_entrega, o.criado_em, o.atualizado_em,
             o.tecnico_id, o.atendente_id,
             c.id AS cliente_id, c.nome AS cliente_nome, c.telefone AS cliente_telefone,
             t.nome AS tecnico_nome, a.nome AS atendente_nome
      FROM ordens_servico o
      INNER JOIN clientes c ON c.id = o.cliente_id
      LEFT JOIN utilizadores t ON t.id = o.tecnico_id
      LEFT JOIN utilizadores a ON a.id = o.atendente_id
      WHERE 1=1
    `;
    const params = [];

    // Isolamento de dados por perfil ("Cada um só vê o que é dele")
    if (req.user.perfil === ROLES.TECNICO) {
      sql += ' AND (o.tecnico_id = ? OR o.tecnico_id IS NULL)';
      params.push(req.user.id);
    }

    if (tipo && Object.values(ORDER_TYPES).includes(String(tipo).toUpperCase())) {
      sql += ' AND o.tipo = ?';
      params.push(String(tipo).toUpperCase());
    }

    if (estado && Object.values(ORDER_STATUS).includes(String(estado).toUpperCase())) {
      sql += ' AND o.estado = ?';
      params.push(String(estado).toUpperCase());
    }

    if (q) {
      const like = `%${String(q).trim().slice(0, 100)}%`;
      sql += ' AND (o.numero_ordem LIKE ? OR c.nome LIKE ? OR o.modelo LIKE ? OR o.equipamento_tipo LIKE ?)';
      params.push(like, like, like, like);
    }

    sql += ` ORDER BY o.criado_em DESC LIMIT ${limit}`;

    const rows = await db.query(sql, params);
    return res.status(200).json({ ok: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

async function getOrdem(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);

    const rows = await db.query(
      `SELECT o.*,
              c.nome AS cliente_nome, c.email AS cliente_email, c.telefone AS cliente_telefone, c.nif AS cliente_nif,
              t.nome AS tecnico_nome, a.nome AS atendente_nome
       FROM ordens_servico o
       INNER JOIN clientes c ON c.id = o.cliente_id
       LEFT JOIN utilizadores t ON t.id = o.tecnico_id
       LEFT JOIN utilizadores a ON a.id = o.atendente_id
       WHERE o.id = ?
       LIMIT 1`,
      [id]
    );
    if (!rows || rows.length === 0) {
      return next(new AppError(404, 'Ordem de serviço não encontrada.', 'ORDER_NOT_FOUND'));
    }

    const ordem = rows[0];
    if (!canAccessOrder(req.user, ordem)) {
      return next(new AppError(403, 'Sem permissão para aceder a esta ordem de serviço.', 'FORBIDDEN'));
    }

    const pecas = await db.query(
      `SELECT op.id, op.peca_id, op.quantidade, op.preco_unitario_snapshot, op.subtotal_snapshot,
              op.criado_em, p.sku, p.nome AS peca_nome
       FROM ordem_pecas op
       INNER JOIN pecas p ON p.id = op.peca_id
       WHERE op.ordem_id = ?
       ORDER BY op.criado_em ASC`,
      [id]
    );

    const historico = await db.query(
      `SELECT h.id, h.estado_anterior, h.estado_novo, h.observacoes, h.criado_em, u.nome AS utilizador_nome
       FROM ordens_historico h
       LEFT JOIN utilizadores u ON u.id = h.utilizador_id
       WHERE h.ordem_id = ?
       ORDER BY h.criado_em DESC`,
      [id]
    );

    const anexos = await db.query(
      `SELECT id, categoria, nome_original_seguro, mime_type, tamanho_bytes, criado_em
       FROM ordens_anexos
       WHERE ordem_id = ?
       ORDER BY criado_em DESC`,
      [id]
    );

    const qc = await db.query(
      `SELECT q.id, q.itens, q.aprovado, q.observacoes, q.validado_em, u.nome AS validado_por_nome
       FROM ordens_checklist_qc q
       LEFT JOIN utilizadores u ON u.id = q.validado_por
       WHERE q.ordem_id = ?
       ORDER BY q.validado_em DESC
       LIMIT 5`,
      [id]
    );

    const remotas = await db.query(
      `SELECT s.id, s.ferramenta, s.identificador_mascarado, s.consentimento_cliente,
              s.sistema_operativo, s.estado, s.inicio_em, s.fim_em, s.notas, u.nome AS tecnico_nome
       FROM sessoes_remotas s
       LEFT JOIN utilizadores u ON u.id = s.tecnico_id
       WHERE s.ordem_id = ?
       ORDER BY s.criado_em DESC`,
      [id]
    );

    return res.status(200).json({
      ok: true,
      data: {
        ...ordem,
        pecas,
        historico,
        anexos,
        qc,
        sessoes_remotas: remotas,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function createOrdem(req, res, next) {
  try {
    const parsed = createOrdemSchema.parse(req.body);

    const result = await db.withTransaction(async (conn) => {
      const [cliRows] = await conn.execute('SELECT id FROM clientes WHERE id = ? AND ativo = 1 LIMIT 1', [
        parsed.cliente_id,
      ]);
      if (!cliRows || cliRows.length === 0) {
        throw new AppError(404, 'Cliente não encontrado.', 'CLIENT_NOT_FOUND');
      }

      if (parsed.tecnico_id) {
        const [tecRows] = await conn.execute(
          "SELECT id FROM utilizadores WHERE id = ? AND perfil = 'TECNICO' AND ativo = 1 LIMIT 1",
          [parsed.tecnico_id]
        );
        if (!tecRows || tecRows.length === 0) {
          throw new AppError(400, 'Técnico atribuído inválido.', 'INVALID_TECHNICIAN');
        }
      }

      const numeroOrdem = await generateNumeroOrdem(conn);
      const qrToken = generateOrderQrToken();
      const taxaIva = await getSystemTaxRate(conn);
      const defaultLabor = await getDefaultLaborFee(conn);
      const warrantyDays = await getDefaultWarrantyDays(conn);

      // Cálculo de preço EXCLUSIVAMENTE no servidor (usa sempre mao_de_obra_padrao da BD)
      const maoDeObra = defaultLabor;
      const totals = calculateTotals({
        subtotalPecas: 0,
        maoDeObra,
        taxaIvaPercent: taxaIva,
      });

      const [insertRes] = await conn.execute(
        `INSERT INTO ordens_servico (
          numero_ordem, tipo, cliente_id, atendente_id, tecnico_id,
          equipamento_tipo, marca, modelo, numero_serie, acessorios, estado_fisico,
          checklist_recepcao, problema_relatado, estado, prioridade, qr_token,
          subtotal_pecas, mao_de_obra, taxa_iva_percent, valor_iva, total_final,
          previsao_entrega, garantia_dias
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'RECEBIDA', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          numeroOrdem,
          parsed.tipo,
          parsed.cliente_id,
          req.user.id,
          parsed.tecnico_id || null,
          parsed.equipamento_tipo,
          parsed.marca ?? null,
          parsed.modelo ?? null,
          parsed.numero_serie ?? null,
          parsed.acessorios ?? null,
          parsed.estado_fisico ?? null,
          parsed.checklist_recepcao ? JSON.stringify(parsed.checklist_recepcao) : null,
          parsed.problema_relatado,
          parsed.prioridade,
          qrToken,
          totals.subtotal_pecas,
          totals.mao_de_obra,
          totals.taxa_iva_percent,
          totals.valor_iva,
          totals.total_final,
          parsed.previsao_entrega ?? null,
          warrantyDays,
        ]
      );

      await conn.execute(
        `INSERT INTO ordens_historico (ordem_id, estado_anterior, estado_novo, utilizador_id, observacoes)
         VALUES (?, NULL, 'RECEBIDA', ?, ?)`,
        [insertRes.insertId, req.user.id, `Ordem ${parsed.tipo} criada.`]
      );

      return { id: insertRes.insertId, numero_ordem: numeroOrdem, qr_token: qrToken, ...totals };
    });

    await logAudit({
      req,
      acao: 'ORDEM_CRIADA',
      entidade: 'ordens_servico',
      entidadeId: result.numero_ordem,
      detalhes: { tipo: parsed.tipo, cliente_id: parsed.cliente_id, total_final: result.total_final },
      severidade: 'INFO',
    });

    return res.status(201).json({ ok: true, data: result });
  } catch (err) {
    return next(err);
  }
}

async function updateOrdem(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const parsed = updateOrdemSchema.parse(req.body);

    const updatedTotals = await db.withTransaction(async (conn) => {
      const [rows] = await conn.execute('SELECT * FROM ordens_servico WHERE id = ? FOR UPDATE', [id]);
      if (!rows || rows.length === 0) {
        throw new AppError(404, 'Ordem não encontrada.', 'ORDER_NOT_FOUND');
      }
      const ordem = rows[0];
      if (!canAccessOrder(req.user, ordem)) {
        throw new AppError(403, 'Sem permissão para editar esta ordem.', 'FORBIDDEN');
      }
      if (ordem.estado === 'ENTREGUE' || ordem.estado === 'CANCELADA') {
        throw new AppError(409, 'Ordens encerradas não podem ser alteradas.', 'ORDER_CLOSED');
      }

      const sets = [];
      const params = [];

      const textFields = [
        'equipamento_tipo',
        'marca',
        'modelo',
        'numero_serie',
        'acessorios',
        'estado_fisico',
        'problema_relatado',
        'diagnostico_tecnico',
        'solucao_aplicada',
        'prioridade',
        'previsao_entrega',
      ];
      for (const field of textFields) {
        if (parsed[field] !== undefined) {
          sets.push(`${field} = ?`);
          params.push(parsed[field]);
        }
      }
      if (parsed.checklist_recepcao !== undefined) {
        sets.push('checklist_recepcao = ?');
        params.push(parsed.checklist_recepcao ? JSON.stringify(parsed.checklist_recepcao) : null);
      }
      if (parsed.tecnico_id !== undefined) {
        if (req.user.perfil === ROLES.TECNICO && parsed.tecnico_id !== req.user.id) {
          throw new AppError(403, 'Apenas GESTOR, ATENDENTE ou ADMIN pode reatribuir ordens.', 'FORBIDDEN');
        }
        if (parsed.tecnico_id !== null) {
          const [tecRows] = await conn.execute(
            "SELECT id FROM utilizadores WHERE id = ? AND perfil = 'TECNICO' AND ativo = 1 LIMIT 1",
            [parsed.tecnico_id]
          );
          if (!tecRows || tecRows.length === 0) {
            throw new AppError(400, 'Técnico inválido.', 'INVALID_TECHNICIAN');
          }
        }
        sets.push('tecnico_id = ?');
        params.push(parsed.tecnico_id);
      }
      if (parsed.mao_de_obra !== undefined) {
        // Apenas ADMIN ou GESTOR podem alterar o valor de mão de obra
        if (![ROLES.ADMIN, ROLES.GESTOR].includes(req.user.perfil)) {
          throw new AppError(403, 'Apenas GESTOR ou ADMIN pode alterar o valor da mão de obra.', 'FORBIDDEN');
        }
        sets.push('mao_de_obra = ?');
        params.push(parsed.mao_de_obra);
      }

      if (sets.length === 0) {
        throw new AppError(400, 'Nenhum campo válido enviado para atualização.', 'NO_CHANGES');
      }

      params.push(id);
      await conn.execute(`UPDATE ordens_servico SET ${sets.join(', ')} WHERE id = ?`, params);

      return recalculateOrderTotalsWithConn(conn, id);
    });

    await logAudit({
      req,
      acao: 'ORDEM_ATUALIZADA',
      entidade: 'ordens_servico',
      entidadeId: id,
      detalhes: { campos: Object.keys(parsed) },
      severidade: 'INFO',
    });

    return res.status(200).json({ ok: true, message: 'Ordem atualizada.', totais: updatedTotals });
  } catch (err) {
    return next(err);
  }
}

async function updateStatus(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const parsed = updateStatusSchema.parse(req.body);

    const result = await db.withTransaction(async (conn) => {
      const [rows] = await conn.execute('SELECT * FROM ordens_servico WHERE id = ? FOR UPDATE', [id]);
      if (!rows || rows.length === 0) {
        throw new AppError(404, 'Ordem não encontrada.', 'ORDER_NOT_FOUND');
      }
      const ordem = rows[0];
      if (!canAccessOrder(req.user, ordem)) {
        throw new AppError(403, 'Sem permissão para alterar o estado desta ordem.', 'FORBIDDEN');
      }

      validateTransition(ordem.estado, parsed.estado, req.user.perfil);

      await conn.execute('SET @syscare_actor_id = ?, @syscare_actor_note = ?', [
        req.user.id,
        parsed.observacoes || `Transição para ${parsed.estado}.`,
      ]);

      if (parsed.estado === 'ENTREGUE') {
        await conn.execute(
          'UPDATE ordens_servico SET estado = ?, entregue_em = NOW(), recebido_por_nome = ? WHERE id = ?',
          [parsed.estado, parsed.recebido_por_nome || null, id]
        );
      } else {
        await conn.execute('UPDATE ordens_servico SET estado = ? WHERE id = ?', [parsed.estado, id]);
      }

      return { estado_anterior: ordem.estado, estado_novo: parsed.estado, numero_ordem: ordem.numero_ordem };
    });

    await logAudit({
      req,
      acao: 'ORDEM_ESTADO_ALTERADO',
      entidade: 'ordens_servico',
      entidadeId: result.numero_ordem,
      detalhes: { de: result.estado_anterior, para: result.estado_novo },
      severidade: parsed.estado === 'CANCELADA' ? 'WARNING' : 'INFO',
    });

    return res.status(200).json({ ok: true, data: result });
  } catch (err) {
    return next(err);
  }
}

async function addPeca(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const parsed = addPecaOrdemSchema.parse(req.body);
    const isAdminOrGestor = [ROLES.ADMIN, ROLES.GESTOR].includes(req.user.perfil);

    const data = await addPartToOrder({
      ordemId: id,
      pecaId: parsed.peca_id,
      quantidade: parsed.quantidade,
      utilizadorId: req.user.id,
      isAdminOrGestor,
    });

    await logAudit({
      req,
      acao: 'ORDEM_PECA_ADICIONADA',
      entidade: 'ordens_servico',
      entidadeId: id,
      detalhes: data.peca,
      severidade: 'INFO',
    });

    return res.status(201).json({ ok: true, data });
  } catch (err) {
    return next(err);
  }
}

async function removePeca(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const itemId = idParamSchema.parse({ id: req.params.itemId }).id;

    const data = await removePartFromOrder({
      ordemId: id,
      ordemPecaId: itemId,
      utilizadorId: req.user.id,
      isAdminOrGestor: [ROLES.ADMIN, ROLES.GESTOR].includes(req.user.perfil),
    });

    await logAudit({
      req,
      acao: 'ORDEM_PECA_REMOVIDA',
      entidade: 'ordens_servico',
      entidadeId: id,
      detalhes: { item_id: itemId },
      severidade: 'WARNING',
    });

    return res.status(200).json({ ok: true, data });
  } catch (err) {
    return next(err);
  }
}

async function submitQc(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const parsed = qcSchema.parse(req.body);

    const ordemRows = await db.query(
      'SELECT id, estado, numero_ordem, tecnico_id FROM ordens_servico WHERE id = ? LIMIT 1',
      [id]
    );
    if (!ordemRows || ordemRows.length === 0) {
      return next(new AppError(404, 'Ordem não encontrada.', 'ORDER_NOT_FOUND'));
    }
    if (!canAccessOrder(req.user, ordemRows[0])) {
      return next(new AppError(403, 'Sem permissão para validar QC desta ordem.', 'FORBIDDEN'));
    }

    await db.withTransaction(async (conn) => {
      await conn.execute(
        `INSERT INTO ordens_checklist_qc (ordem_id, itens, aprovado, observacoes, validado_por)
         VALUES (?, ?, ?, ?, ?)`,
        [id, JSON.stringify(parsed.itens), parsed.aprovado ? 1 : 0, parsed.observacoes ?? null, req.user.id]
      );

      if (parsed.aprovado && ordemRows[0].estado === 'CONTROLO_QUALIDADE') {
        await conn.execute('SET @syscare_actor_id = ?, @syscare_actor_note = ?', [
          req.user.id,
          'Controlo de qualidade aprovado.',
        ]);
        await conn.execute("UPDATE ordens_servico SET estado = 'PRONTO_LEVANTAMENTO' WHERE id = ?", [id]);
      }
    });

    await logAudit({
      req,
      acao: parsed.aprovado ? 'QC_APROVADO' : 'QC_REPROVADO',
      entidade: 'ordens_servico',
      entidadeId: ordemRows[0].numero_ordem,
      severidade: parsed.aprovado ? 'INFO' : 'WARNING',
    });

    return res.status(201).json({ ok: true, message: 'Checklist de qualidade registada.' });
  } catch (err) {
    return next(err);
  }
}

async function uploadAnexo(req, res, next) {
  try {
    const { id } = idParamSchema.parse(req.params);
    const rows = await db.query('SELECT id, tecnico_id FROM ordens_servico WHERE id = ? LIMIT 1', [id]);
    if (!rows || rows.length === 0) {
      // Remove ficheiro órfão se ordem não existir
      const orphan = resolveSafeUploadPath(req.validatedFile.caminho_relativo);
      if (orphan && fs.existsSync(orphan)) fs.unlinkSync(orphan);
      return next(new AppError(404, 'Ordem não encontrada.', 'ORDER_NOT_FOUND'));
    }
    if (!canAccessOrder(req.user, rows[0])) {
      const orphan = resolveSafeUploadPath(req.validatedFile.caminho_relativo);
      if (orphan && fs.existsSync(orphan)) fs.unlinkSync(orphan);
      return next(new AppError(403, 'Sem permissão para anexar ficheiros nesta ordem.', 'FORBIDDEN'));
    }

    const f = req.validatedFile;
    let result;
    try {
      result = await db.query(
        `INSERT INTO ordens_anexos
          (ordem_id, categoria, nome_original_seguro, caminho_relativo, mime_type, tamanho_bytes, sha256_hash, enviado_por)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, f.categoria, f.nome_original_seguro, f.caminho_relativo, f.mime_type, f.tamanho_bytes, f.sha256_hash, req.user.id]
      );
    } catch (insertErr) {
      const orphan = resolveSafeUploadPath(f.caminho_relativo);
      if (orphan && fs.existsSync(orphan)) fs.unlinkSync(orphan);
      throw insertErr;
    }

    await logAudit({
      req,
      acao: 'ANEXO_ENVIADO',
      entidade: 'ordens_anexos',
      entidadeId: result.insertId,
      detalhes: { ordem_id: id, categoria: f.categoria, mime: f.mime_type, bytes: f.tamanho_bytes },
      severidade: 'INFO',
    });

    return res.status(201).json({
      ok: true,
      data: {
        id: result.insertId,
        categoria: f.categoria,
        nome_original_seguro: f.nome_original_seguro,
        mime_type: f.mime_type,
        tamanho_bytes: f.tamanho_bytes,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function downloadAnexo(req, res, next) {
  try {
    const anexoId = idParamSchema.parse({ id: req.params.anexoId }).id;
    const rows = await db.query(
      `SELECT a.id, a.ordem_id, a.nome_original_seguro, a.caminho_relativo, a.mime_type, o.tecnico_id
       FROM ordens_anexos a
       INNER JOIN ordens_servico o ON o.id = a.ordem_id
       WHERE a.id = ?
       LIMIT 1`,
      [anexoId]
    );
    if (!rows || rows.length === 0) {
      return next(new AppError(404, 'Anexo não encontrado.', 'ATTACHMENT_NOT_FOUND'));
    }
    const anexo = rows[0];
    if (!canAccessOrder(req.user, anexo)) {
      return next(new AppError(403, 'Sem permissão para transferir este anexo.', 'FORBIDDEN'));
    }

    const fullPath = resolveSafeUploadPath(anexo.caminho_relativo);
    if (!fullPath || !fs.existsSync(fullPath)) {
      return next(new AppError(404, 'Ficheiro físico indisponível.', 'FILE_MISSING'));
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', anexo.mime_type);
    res.setHeader('Content-Disposition', `attachment; filename="${anexo.nome_original_seguro}"`);
    return res.sendFile(fullPath);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listTecnicos,
  listOrdens,
  getOrdem,
  createOrdem,
  updateOrdem,
  updateStatus,
  addPeca,
  removePeca,
  submitQc,
  uploadAnexo,
  downloadAnexo,
};
