'use strict';

const { z } = require('zod');
const {
  ALL_ROLES,
  ORDER_TYPES,
  ORDER_STATUS,
  ORDER_PRIORITY,
  REMOTE_TOOLS,
  REMOTE_STATUS,
} = require('../config/constants');
const { sanitizeText, hasMaliciousMarkup } = require('./security');

const safeString = (min, max, { allowEmpty = false } = {}) =>
  z
    .string()
    .transform((v) => v.trim())
    .refine((v) => !hasMaliciousMarkup(v), {
      message: 'Conteúdo potencialmente perigoso (HTML/script) foi bloqueado.',
    })
    .transform((v) => sanitizeText(v, max))
    .refine((v) => (allowEmpty ? v.length >= 0 : v.length >= min), {
      message: `Mínimo de ${min} caracteres.`,
    })
    .refine((v) => v.length <= max, {
      message: `Máximo de ${max} caracteres.`,
    });

const optionalSafeString = (max) =>
  z
    .string()
    .transform((v) => v.trim())
    .refine((v) => !hasMaliciousMarkup(v), {
      message: 'Conteúdo potencialmente perigoso (HTML/script) foi bloqueado.',
    })
    .transform((v) => (v === '' ? null : sanitizeText(v, max) || null))
    .nullable()
    .optional();

const passwordSchema = z
  .string()
  .min(10, 'A palavra-passe deve ter pelo menos 10 caracteres.')
  .max(128, 'A palavra-passe é demasiado longa.')
  .regex(/[A-Z]/, 'Deve incluir pelo menos uma letra maiúscula.')
  .regex(/[a-z]/, 'Deve incluir pelo menos uma letra minúscula.')
  .regex(/[0-9]/, 'Deve incluir pelo menos um número.')
  .regex(/[^A-Za-z0-9]/, 'Deve incluir pelo menos um carácter especial.');

const loginSchema = z
  .object({
    email: z.string().trim().email('E-mail inválido.').max(160).transform((v) => v.toLowerCase()),
    password: z.string().min(1, 'Palavra-passe obrigatória.').max(128),
  })
  .strict();

const forgotPasswordSchema = z
  .object({
    email: z.string().trim().email('E-mail inválido.').max(160).transform((v) => v.toLowerCase()),
  })
  .strict();

const resetPasswordSchema = z
  .object({
    token: z.string().trim().regex(/^[0-9a-f]{64}$/i, 'Token inválido.'),
    nova_password: passwordSchema,
  })
  .strict();

const changePasswordSchema = z
  .object({
    password_atual: z.string().min(1).max(128),
    nova_password: passwordSchema,
  })
  .strict();

const adminCreateUserSchema = z
  .object({
    nome: safeString(2, 120),
    email: z.string().trim().email('E-mail inválido.').max(160).transform((v) => v.toLowerCase()),
    password: passwordSchema,
    perfil: z.enum(ALL_ROLES),
    telefone: optionalSafeString(30),
    especialidade: optionalSafeString(100),
    ativo: z.boolean().optional(),
    deve_trocar_senha: z.boolean().optional(),
  })
  .strict();

const adminUpdateUserSchema = z
  .object({
    nome: safeString(2, 120).optional(),
    email: z.string().trim().email().max(160).transform((v) => v.toLowerCase()).optional(),
    perfil: z.enum(ALL_ROLES).optional(),
    telefone: optionalSafeString(30),
    especialidade: optionalSafeString(100),
    ativo: z.boolean().optional(),
    desbloquear: z.boolean().optional(),
    nova_password: passwordSchema.optional(),
  })
  .strict();

const adminUpdateConfigSchema = z
  .object({
    valor: z.union([z.string().max(300), z.number(), z.boolean()]).transform((v) => String(v)),
  })
  .strict();

const clienteSchema = z
  .object({
    nome: safeString(2, 150),
    email: z
      .union([z.string().trim().email('E-mail inválido.').max(160), z.literal(''), z.null()])
      .optional()
      .transform((v) => (v ? v.toLowerCase() : null)),
    telefone: safeString(6, 30),
    nif: optionalSafeString(30),
    morada: optionalSafeString(255),
    notas: optionalSafeString(1000),
  })
  .strict();

const checklistRecepcaoSchema = z
  .object({
    liga: z.boolean(),
    ecra_intacto: z.boolean(),
    teclado_ok: z.boolean(),
    carregador_entregue: z.boolean(),
    bateria_carrega: z.boolean(),
  })
  .strict();

const createOrdemSchema = z
  .object({
    tipo: z.enum(Object.values(ORDER_TYPES)),
    cliente_id: z.coerce.number().int().positive(),
    tecnico_id: z.coerce.number().int().positive().nullable().optional(),
    equipamento_tipo: safeString(2, 80),
    marca: optionalSafeString(80),
    modelo: optionalSafeString(100),
    numero_serie: optionalSafeString(100),
    acessorios: optionalSafeString(255),
    estado_fisico: optionalSafeString(1000),
    checklist_recepcao: checklistRecepcaoSchema.nullable().optional(),
    problema_relatado: safeString(5, 2000),
    prioridade: z.enum(Object.values(ORDER_PRIORITY)).default('NORMAL'),
    previsao_entrega: z
      .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.null(), z.literal('')])
      .optional()
      .transform((v) => (v ? v : null)),
    // Qualquer campo de preço (mao_de_obra, subtotal, total, pago, qr_token) é REJEITADO pelo .strict()
  })
  .strict();

const updateOrdemSchema = z
  .object({
    tecnico_id: z.coerce.number().int().positive().nullable().optional(),
    equipamento_tipo: safeString(2, 80).optional(),
    marca: optionalSafeString(80),
    modelo: optionalSafeString(100),
    numero_serie: optionalSafeString(100),
    acessorios: optionalSafeString(255),
    estado_fisico: optionalSafeString(1000),
    checklist_recepcao: checklistRecepcaoSchema.nullable().optional(),
    problema_relatado: safeString(5, 2000).optional(),
    diagnostico_tecnico: optionalSafeString(3000),
    solucao_aplicada: optionalSafeString(3000),
    prioridade: z.enum(Object.values(ORDER_PRIORITY)).optional(),
    mao_de_obra: z.coerce.number().min(0).max(10000000).optional(),
    previsao_entrega: z
      .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.null(), z.literal('')])
      .optional()
      .transform((v) => (v === undefined ? undefined : v || null)),
  })
  .strict();

const updateStatusSchema = z
  .object({
    estado: z.enum(Object.values(ORDER_STATUS)),
    observacoes: optionalSafeString(1000),
    recebido_por_nome: optionalSafeString(120),
  })
  .strict();

const addPecaOrdemSchema = z
  .object({
    peca_id: z.coerce.number().int().positive(),
    quantidade: z.coerce.number().int().min(1).max(100),
    // preco_unitario / subtotal NUNCA são aceites do cliente
  })
  .strict();

const qcSchema = z
  .object({
    itens: z
      .object({
        liga_corretamente: z.boolean(),
        sistema_estavel: z.boolean(),
        temperatura_ok: z.boolean(),
        limpeza_efetuada: z.boolean(),
        dados_preservados: z.boolean(),
        carregamento_testado: z.boolean(),
      })
      .strict(),
    aprovado: z.boolean(),
    observacoes: optionalSafeString(1000),
  })
  .strict();

const createPecaSchema = z
  .object({
    sku: safeString(2, 40).transform((v) => v.toUpperCase()),
    nome: safeString(2, 140),
    categoria: safeString(2, 80),
    quantidade_stock: z.coerce.number().int().min(0).max(100000),
    stock_minimo: z.coerce.number().int().min(0).max(10000),
    preco_custo: z.coerce.number().min(0).max(10000000),
    preco_venda: z.coerce.number().min(0).max(10000000),
    localizacao: optionalSafeString(60),
    ativo: z.boolean().optional(),
  })
  .strict();

const updatePecaSchema = z
  .object({
    nome: safeString(2, 140).optional(),
    categoria: safeString(2, 80).optional(),
    stock_minimo: z.coerce.number().int().min(0).max(10000).optional(),
    preco_custo: z.coerce.number().min(0).max(10000000).optional(),
    preco_venda: z.coerce.number().min(0).max(10000000).optional(),
    localizacao: optionalSafeString(60),
    ativo: z.boolean().optional(),
  })
  .strict();

const stockMovimentoSchema = z
  .object({
    tipo: z.enum(['ENTRADA', 'SAIDA', 'AJUSTE', 'ESTORNO']),
    quantidade: z.coerce.number().int().min(1).max(10000),
    motivo: safeString(3, 200),
  })
  .strict();

const createSessaoRemotaSchema = z
  .object({
    ordem_id: z.coerce.number().int().positive(),
    ferramenta: z.enum(REMOTE_TOOLS),
    identificador: safeString(3, 40),
    consentimento_cliente: z.literal(true, {
      message: 'Consentimento explícito do cliente é obrigatório para acesso remoto.',
    }),
    sistema_operativo: optionalSafeString(80),
    notas: optionalSafeString(1000),
  })
  .strict();

const updateSessaoRemotaSchema = z
  .object({
    estado: z.enum(REMOTE_STATUS),
    notas: optionalSafeString(1000),
  })
  .strict();

const pagamentoWebhookSchema = z
  .object({
    event_id: z.string().trim().min(6).max(120),
    numero_ordem: z.string().trim().regex(/^OS-\d{4}-\d{3,8}$/),
    estado: z.enum(['PAGO', 'ESTORNADO', 'FALHADO']),
    valor: z.coerce.number().positive().max(100000000),
    moeda: z.string().trim().length(3).default('AOA'),
    metodo: optionalSafeString(40),
    referencia: optionalSafeString(120),
  })
  .strict();

const idParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const qrTokenSchema = z.object({
  token: z.string().trim().regex(/^[0-9a-f]{48}$/i, 'Token QR inválido.'),
});

module.exports = {
  safeString,
  optionalSafeString,
  passwordSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  adminCreateUserSchema,
  adminUpdateUserSchema,
  adminUpdateConfigSchema,
  clienteSchema,
  createOrdemSchema,
  updateOrdemSchema,
  updateStatusSchema,
  addPecaOrdemSchema,
  qcSchema,
  createPecaSchema,
  updatePecaSchema,
  stockMovimentoSchema,
  createSessaoRemotaSchema,
  updateSessaoRemotaSchema,
  pagamentoWebhookSchema,
  idParamSchema,
  qrTokenSchema,
};
