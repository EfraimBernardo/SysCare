# Relatório de Revisão de Segurança e Pentest (Red-Team) — SysCare

**Data:** 19/12/2026  
**Resultado da Suite Automatizada (`npm run security:test`):** **25/25 aprovados**  
**Auditoria de Dependências (`npm audit --omit=dev`):** **0 vulnerabilidades**

---

## 1. Verificação do Checklist de Segurança

| Requisito | Estado | Implementação |
|---|---|---|
| Login seguro de verdade | OK | `bcrypt` (cost 12+), hash dummy contra timing attack / enumeração, revogação imediata por `jti` (`sessoes_revogadas`) e `token_version` |
| Sem chave de API no navegador | OK | `frontend-*/js/config.js` contém apenas URL pública da API e identificador do portal |
| Banco fechado / privilégios mínimos | OK | `multipleStatements: false`, prepared statements (`execute`), TLS opcional/forçado em prod, trigger contra stock negativo, aviso para nunca usar `root` |
| Cada um só vê o que é dele | OK | Isolamento de `ordens` e `clientes` por `tecnico_id` para perfil `TECNICO`; `ADMIN` e `OPERADORES` isolados por portal |
| Força HTTPS | OK | `forceHttpsMiddleware` + HSTS em produção + mitigação contra *Host Header Injection* |
| Senhas com Hash | OK | `bcrypt` com `BCRYPT_ROUNDS >= 12` exigido em produção |
| Validação de formulários no servidor | OK | Schemas `zod` com `.strict()` em todos os endpoints |
| Bloqueio de scripts em comentários HTML | OK | `hasMaliciousMarkup` e `sanitizeText` bloqueiam `<!-- <script> -->`, tags HTML/SVG/iframe e event handlers |
| Alerta de login estranho | OK | `alertas_seguranca` regista `LOGIN_IP_NOVO`, `LOGIN_NAVEGADOR_NOVO`, `LOGIN_FALHADO`, `CONTA_BLOQUEADA`, `TENTATIVA_ADMIN_NAO_AUTORIZADA` + webhook opcional |
| Área ADMIN trancada | OK | Pasta `frontend-admin/` isolada + `rateLimit` dedicado + `adminIpAllowlist` + `requireRole('ADMIN')` + CSRF |
| Limite de tentativas no login | OK | `express-rate-limit` por IP + bloqueio temporário por conta (`MAX_LOGIN_ATTEMPTS` / `LOGIN_LOCKOUT_MINUTES`) |
| CORS restrito ao domínio | OK | Allowlist explícita `CORS_ALLOWED_ORIGINS` (`*` rejeitado em arranque) |
| Cabeçalhos de segurança | OK | `helmet` (CSP estrita, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `CORP`), `Permissions-Policy`, `x-powered-by` desativado |
| Cookie de sessão protegido | OK | `HttpOnly`, `Secure` (prod), `SameSite=Strict` (prod) / `Lax` (dev) |
| Proteção contra CSRF | OK | Validação dupla: `Origin` contra allowlist + token `X-CSRF-Token` (comparação *timing-safe*) |
| Link de troca de senha expira | OK | Token aleatório de 64 hex chars guardado como hash SHA-256, validade curta (`PASSWORD_RESET_MINUTES`), uso único (`usado_em`) |
| Limite de tipo e tamanho de upload | OK | `multer` em memória (`MAX_UPLOAD_MB`), allowlist de extensão/MIME e validação de *magic bytes* reais + nome UUID |
| Preço conferido no servidor | OK | `mao_de_obra`, `preco_unitario_snapshot`, `subtotal`, IVA e `total_final` calculados exclusivamente no servidor |
| Webhook de pagamento assinado | OK | HMAC-SHA256 (`X-SysCare-Signature`), timestamp anti-replay, idempotência (`webhook_event_id`), conferência de **valor e moeda** |
| Modo debug desligado em produção | OK | `errors.js` omite `stack`/`debug` quando `NODE_ENV=production` |
| Validação de variáveis de ambiente | OK | `validateEnv()` aborta arranque em produção com segredos curtos/placeholders, `root`, `COOKIE_SECURE=false` ou CORS wildcard |
| Dependências sem falhas conhecidas | OK | `npm audit --omit=dev` → **0 vulnerabilidades** |
| Sem pacotes não utilizados | OK | Todos os 12 pacotes em `backend/package.json` são efetivamente importados em `backend/src/` |
| Ficheiros expostos (`.env`) | OK | Nenhum `.env`, `.pem`, `.key`, `.crt` ou `.p12` presente no projeto (apenas `.env.example`); acesso HTTP bloqueado com `403` |
| Histórico Git por chaves vazadas | N/A | A pasta `SysCare/` ainda não possui commits Git; nenhuma chave/segredo hardcoded encontrada nos ficheiros atuais |

---

## 2. Vulnerabilidades e Falhas Encontradas Durante o Pentest & Correções Aplicadas

### Alta / Funcional (Falha inicial em 3 testes de segurança)
1. **Incompatibilidade Zod v4 em `optionalSafeString` ([validators.js](backend/src/utils/validators.js))**
   - **Achado:** `z.union([z.string(), z.null(), z.undefined()])` no Zod v4 não marca campos como opcionais em objetos, causando rejeição `400 VALIDATION_ERROR` em `PATCH /ordens/:id`, `POST /ordens/:id/qc` e `POST /public/webhooks/pagamento` (além de risco de limpar campos omitidos para `null`).
   - **Correção:** Refatorado para `.nullable().optional()` (e `.optional()` nos campos `email` e `previsao_entrega`), preservando `.strict()` e sanitização XSS.

### Média (Corrigidas na revisão red-team)
2. **IDOR em `GET /api/operacao/clientes` e `GET /api/operacao/clientes/:id` ([clientesController.js](backend/src/controllers/clientesController.js))**
   - **Achado:** Um `TECNICO` podia consultar clientes atendidos exclusivamente por outro técnico e visualizar todas as ordens desses clientes.
   - **Correção:** Consulta filtrada por `(tecnico_id = ? OR tecnico_id IS NULL)` quando o perfil é `TECNICO`, retornando `403` quando o cliente não tem ordens do técnico.
3. **Ausência de validação de moeda no webhook de pagamento ([qrController.js](backend/src/controllers/qrController.js))**
   - **Achado:** O webhook conferia `valor >= total_final`, mas não validava se `moeda` correspondia à moeda configurada no sistema (`AOA`), abrindo margem teórica para liquidação em moeda desvalorizada.
   - **Correção:** Validação obrigatória de `moeda` contra `configuracoes_sistema` (`CURRENCY_MISMATCH` -> `400` + alerta de segurança).
4. **Uploads disfarçados de `.txt` e limpeza de órfãos ([security.js](backend/src/utils/security.js), [ordensController.js](backend/src/controllers/ordensController.js))**
   - **Achado:** `detectFileSignature` não bloqueava binários `MZ`/`ELF`, shebangs `#!`, `<svg>` ou `onerror=` em ficheiros `.txt`; erro no `INSERT` da BD deixava ficheiro órfão em disco.
   - **Correção:** Assinaturas ampliadas para bloquear `MZ`, `ELF`, `#!`, `<?xml`, `<svg>`, `<html>`, `<iframe>` e event handlers em `.txt`, e limpeza garantida do ficheiro em `catch`.
5. **Double URL-encoding e exposição de manifestos ([auditMiddleware.js](backend/src/middlewares/auditMiddleware.js))**
   - **Achado:** `blockSensitivePaths` decodificava apenas 1 nível de URL-encoding (`%252e%252e` passava) e não bloqueava explicitamente `package.json` / `package-lock.json`.
   - **Correção:** Decodificação iterativa (2 níveis) e bloqueio explícito de `package.json`, `package-lock.json` e `.p12`.
6. **Reatribuição de ordem por técnico ([ordensController.js](backend/src/controllers/ordensController.js))**
   - **Achado:** Um `TECNICO` poderia tentar passar `tecnico_id` de outro técnico via `PATCH /ordens/:id`.
   - **Correção:** Restrito a `GESTOR`, `ATENDENTE` ou `ADMIN` (técnico apenas pode assumir para o seu próprio `id`).
7. **Compatibilidade MySQL 8 `LIMIT ?` ([ordensController.js](backend/src/controllers/ordensController.js), [adminLogsController.js](backend/src/controllers/adminLogsController.js))**
   - **Achado:** Prepared statements do MySQL 8 podem falhar com `ER_WRONG_ARGUMENTS` ao vincular inteiros em `LIMIT ?`.
   - **Correção:** Interpolação exclusiva de inteiro validado/limitado (`Math.min(200, Math.max(...))`).
8. **Fluxo de alteração de palavra-passe ausente nos front-ends ([layout.js](frontend-operadores/js/layout.js), [layout.js](frontend-admin/js/layout.js))**
   - **Achado:** O endpoint `/api/auth/change-password` e a flag `deve_trocar_senha` existiam no back-end, mas não havia interface para utilizadores e administradores trocarem a senha temporária.
   - **Correção:** Adicionados modais seguros de alteração de palavra-passe em ambos os portais e bloqueio no servidor contra reutilizar a mesma senha.
9. **Teste 15 com caracteres não escapados ([security-pentest.js](backend/tests/security-pentest.js))**
   - **Achado:** `http.request` falhava localmente antes de enviar `' OR 1=1--` sem `encodeURIComponent`.
   - **Correção:** URL escapada + adição de 5 novos testes de invasão (21–25).

---

## 3. Recomendações Adicionais para Produção

- Configurar **proxy reverso HTTPS** (Nginx/Caddy) com certificado TLS válido, `NODE_ENV=production`, `FORCE_HTTPS=true`, `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=strict` e `DB_SSL=true`.
- Integrar serviço SMTP transacional real em `forgotPassword` (atualmente o link de desenvolvimento só é devolvido com `NODE_ENV=development`).
- Definir `ADMIN_IP_ALLOWLIST` para restringir o painel `frontend-admin/` a IPs internos/VPN.
- Configurar `SECURITY_ALERT_WEBHOOK_URL` para receber alertas em tempo real (Slack, Discord, Teams ou SIEM).
