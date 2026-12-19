# SysCare — Sistema Web para Assistência Técnica Informática

Plataforma modular para gestão de ordens de serviço (presenciais e remotas), receção com checklist e fotos, diagnóstico técnico, controlo de stock, acompanhamento público via QR Code e consola administrativa **fisicamente isolada**.

## Arquitetura

```text
SysCare/
├── backend/                # API REST Node.js + Express + MySQL (hardened)
│   ├── database/schema.sql # Esquema MySQL 8+, triggers e dados de demonstração
│   ├── uploads/            # Ficheiros validados por magic bytes (fora da rota pública)
│   └── tests/              # Suite red-team de pentest automatizado (25 vetores)
├── frontend-admin/         # Painel exclusivo ADMIN (HTML5 + CSS3 + Vanilla JS ESM)
└── frontend-operadores/    # Painel para GESTOR, ATENDENTE e TÉCNICO + tracking QR
```

## Requisitos

- Node.js `>= 20`
- MySQL `8.0+` (InnoDB / `utf8mb4_unicode_ci`)

## Configuração Rápida

### 1. Base de Dados MySQL

Importe o script [schema.sql](backend/database/schema.sql) e crie um utilizador dedicado com privilégios mínimos (nunca use `root` em produção):

```sql
SOURCE backend/database/schema.sql;
CREATE USER 'syscare_app'@'127.0.0.1' IDENTIFIED BY '<SENHA_FORTE>';
GRANT SELECT, INSERT, UPDATE, DELETE ON syscare_db.* TO 'syscare_app'@'127.0.0.1';
FLUSH PRIVILEGES;
```

### 2. Variáveis de Ambiente (`backend/.env`)

```bash
cd backend
cp .env.example .env
```

Gere segredos aleatórios fortes:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Preencha pelo menos `DB_PASSWORD`, `JWT_SECRET`, `PAYMENT_WEBHOOK_SECRET` e `CORS_ALLOWED_ORIGINS` (sem `*`).

### 3. Instalar Dependências e Iniciar a API

```bash
cd backend
npm install
npm run dev      # desenvolvimento
npm start        # produção (NODE_ENV=production)
```

### 4. Servir os Front-ends Isolados

Sirva `frontend-operadores/` e `frontend-admin/` através de servidor HTTP estático (ex.: Nginx, Caddy ou Live Server em `http://localhost:5500`):

- Operadores: `frontend-operadores/index.html`
- Administração (isolada): `frontend-admin/index.html`
- Acompanhamento público QR: `frontend-operadores/tracking.html?token=<48_hex>`

## Contas de Demonstração (`schema.sql`)

> [!WARNING]
> Altere imediatamente todas as palavras-passe em qualquer ambiente fora de desenvolvimento local. Todas vêm marcadas com `deve_trocar_senha = 1`.

- **ADMIN** (`frontend-admin/`): `admin@syscare.local` / `SysCare@Admin2026!`
- **GESTOR** (`frontend-operadores/`): `gestor@syscare.local` / `SysCare@Gestor2026!`
- **ATENDENTE** (`frontend-operadores/`): `mariana@syscare.local` / `SysCare@Atend2026!`
- **TÉCNICOS** (`frontend-operadores/`): `joao@syscare.local`, `ricardo@syscare.local`, `sofia@syscare.local` / `SysCare@Tec2026!`

## Verificação e Segurança

```bash
cd backend
npm run security:test   # Suite red-team (25/25 vetores)
npm run audit:deps      # Auditoria de dependências de produção
```

Consulte [RELATORIO_SEGURANCA.md](RELATORIO_SEGURANCA.md) para o relatório completo da revisão de segurança e testes de invasão.
