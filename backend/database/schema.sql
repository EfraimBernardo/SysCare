-- ==============================================================================
-- SysCare - Sistema Web para Assistência Técnica Informática
-- Base de Dados MySQL 8.0+ (InnoDB / utf8mb4_unicode_ci)
-- Ficheiro: backend/database/schema.sql
--
-- NOTA DE SEGURANÇA:
-- Em produção, crie um utilizador MySQL com privilégios mínimos apenas na DB
-- `syscare_db` (SELECT, INSERT, UPDATE, DELETE). NUNCA use `root` na aplicação.
-- Exemplo:
--   CREATE USER 'syscare_app'@'127.0.0.1' IDENTIFIED BY '<SENHA_FORTE>';
--   GRANT SELECT, INSERT, UPDATE, DELETE ON syscare_db.* TO 'syscare_app'@'127.0.0.1';
--   FLUSH PRIVILEGES;
-- ==============================================================================

CREATE DATABASE IF NOT EXISTS syscare_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE syscare_db;

SET NAMES utf8mb4;
SET time_zone = '+00:00';
SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS alertas_seguranca;
DROP TABLE IF EXISTS logs_auditoria;
DROP TABLE IF EXISTS pagamentos_eventos;
DROP TABLE IF EXISTS movimentos_stock;
DROP TABLE IF EXISTS ordem_pecas;
DROP TABLE IF EXISTS pecas;
DROP TABLE IF EXISTS sessoes_remotas;
DROP TABLE IF EXISTS ordens_checklist_qc;
DROP TABLE IF EXISTS ordens_anexos;
DROP TABLE IF EXISTS ordens_historico;
DROP TABLE IF EXISTS ordens_servico;
DROP TABLE IF EXISTS clientes;
DROP TABLE IF EXISTS sessoes_revogadas;
DROP TABLE IF EXISTS password_reset_tokens;
DROP TABLE IF EXISTS configuracoes_sistema;
DROP TABLE IF EXISTS utilizadores;

SET FOREIGN_KEY_CHECKS = 1;

-- ------------------------------------------------------------------------------
-- 1. UTILIZADORES (RBAC Estrito: ADMIN, GESTOR, ATENDENTE, TECNICO)
-- ------------------------------------------------------------------------------
CREATE TABLE utilizadores (
  id                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nome                VARCHAR(120) NOT NULL,
  email               VARCHAR(160) NOT NULL,
  password_hash       VARCHAR(255) NOT NULL,
  perfil              ENUM('ADMIN', 'GESTOR', 'ATENDENTE', 'TECNICO') NOT NULL,
  telefone            VARCHAR(30) NULL,
  especialidade       VARCHAR(100) NULL,
  ativo               TINYINT(1) NOT NULL DEFAULT 1,
  deve_trocar_senha   TINYINT(1) NOT NULL DEFAULT 0,
  token_version       INT UNSIGNED NOT NULL DEFAULT 1,
  tentativas_falhas   TINYINT UNSIGNED NOT NULL DEFAULT 0,
  bloqueado_ate       DATETIME NULL,
  ultimo_login_em     DATETIME NULL,
  ultimo_login_ip     VARCHAR(45) NULL,
  ultimo_user_agent   VARCHAR(255) NULL,
  criado_em           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_utilizadores_email (email),
  KEY idx_utilizadores_perfil_ativo (perfil, ativo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 2. TOKENS DE REDEFINIÇÃO DE PALAVRA-PASSE (Hash SHA-256 + Expiração + Uso Único)
-- ------------------------------------------------------------------------------
CREATE TABLE password_reset_tokens (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  utilizador_id INT UNSIGNED NOT NULL,
  token_hash    CHAR(64) NOT NULL,
  expira_em     DATETIME NOT NULL,
  usado_em      DATETIME NULL,
  ip_pedido     VARCHAR(45) NULL,
  criado_em     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reset_token_hash (token_hash),
  KEY idx_reset_utilizador (utilizador_id),
  KEY idx_reset_expira (expira_em),
  CONSTRAINT fk_reset_utilizador FOREIGN KEY (utilizador_id) REFERENCES utilizadores(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 3. SESSÕES REVOGADAS (Logout imediato / invalidação por JTI)
-- ------------------------------------------------------------------------------
CREATE TABLE sessoes_revogadas (
  jti           CHAR(36) NOT NULL,
  utilizador_id INT UNSIGNED NOT NULL,
  expira_em     DATETIME NOT NULL,
  revogado_em   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (jti),
  KEY idx_revogadas_expira (expira_em),
  CONSTRAINT fk_revogadas_utilizador FOREIGN KEY (utilizador_id) REFERENCES utilizadores(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 4. CLIENTES
-- ------------------------------------------------------------------------------
CREATE TABLE clientes (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nome          VARCHAR(150) NOT NULL,
  email         VARCHAR(160) NULL,
  telefone      VARCHAR(30) NOT NULL,
  nif           VARCHAR(30) NULL,
  morada        VARCHAR(255) NULL,
  notas         TEXT NULL,
  ativo         TINYINT(1) NOT NULL DEFAULT 1,
  criado_por    INT UNSIGNED NULL,
  criado_em     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_clientes_nome (nome),
  KEY idx_clientes_telefone (telefone),
  KEY idx_clientes_email (email),
  CONSTRAINT fk_clientes_criado_por FOREIGN KEY (criado_por) REFERENCES utilizadores(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 5. ORDENS DE SERVIÇO (Presencial e Remota)
-- ------------------------------------------------------------------------------
CREATE TABLE ordens_servico (
  id                    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  numero_ordem          VARCHAR(24) NOT NULL,
  tipo                  ENUM('PRESENCIAL', 'REMOTA') NOT NULL,
  cliente_id            INT UNSIGNED NOT NULL,
  atendente_id          INT UNSIGNED NULL,
  tecnico_id            INT UNSIGNED NULL,
  equipamento_tipo      VARCHAR(80) NOT NULL,
  marca                 VARCHAR(80) NULL,
  modelo                VARCHAR(100) NULL,
  numero_serie          VARCHAR(100) NULL,
  acessorios            VARCHAR(255) NULL,
  estado_fisico         TEXT NULL,
  checklist_recepcao    JSON NULL,
  problema_relatado     TEXT NOT NULL,
  diagnostico_tecnico   TEXT NULL,
  solucao_aplicada      TEXT NULL,
  estado                ENUM(
                          'RECEBIDA',
                          'EM_DIAGNOSTICO',
                          'AGUARDANDO_APROVACAO',
                          'AGUARDANDO_PECA',
                          'EM_REPARACAO',
                          'EM_EXECUCAO',
                          'CONTROLO_QUALIDADE',
                          'PRONTO_LEVANTAMENTO',
                          'ENTREGUE',
                          'CANCELADA'
                        ) NOT NULL DEFAULT 'RECEBIDA',
  prioridade            ENUM('BAIXA', 'NORMAL', 'ALTA', 'URGENTE') NOT NULL DEFAULT 'NORMAL',
  qr_token              CHAR(48) NOT NULL,
  subtotal_pecas        DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  mao_de_obra           DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  taxa_iva_percent      DECIMAL(5,2) NOT NULL DEFAULT 14.00,
  valor_iva             DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  total_final           DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  pago                  TINYINT(1) NOT NULL DEFAULT 0,
  metodo_pagamento      VARCHAR(40) NULL,
  referencia_pagamento  VARCHAR(120) NULL,
  pago_em               DATETIME NULL,
  previsao_entrega      DATE NULL,
  entregue_em           DATETIME NULL,
  recebido_por_nome     VARCHAR(120) NULL,
  garantia_dias         SMALLINT UNSIGNED NOT NULL DEFAULT 90,
  criado_em             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ordens_numero (numero_ordem),
  UNIQUE KEY uq_ordens_qr_token (qr_token),
  KEY idx_ordens_estado (estado),
  KEY idx_ordens_tipo (tipo),
  KEY idx_ordens_cliente (cliente_id),
  KEY idx_ordens_tecnico (tecnico_id),
  KEY idx_ordens_atendente (atendente_id),
  KEY idx_ordens_criado_em (criado_em),
  CONSTRAINT fk_ordens_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE RESTRICT,
  CONSTRAINT fk_ordens_atendente FOREIGN KEY (atendente_id) REFERENCES utilizadores(id) ON DELETE SET NULL,
  CONSTRAINT fk_ordens_tecnico FOREIGN KEY (tecnico_id) REFERENCES utilizadores(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 6. HISTÓRICO DE ESTADOS DA ORDEM
-- ------------------------------------------------------------------------------
CREATE TABLE ordens_historico (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ordem_id        INT UNSIGNED NOT NULL,
  estado_anterior VARCHAR(32) NULL,
  estado_novo     VARCHAR(32) NOT NULL,
  utilizador_id   INT UNSIGNED NULL,
  observacoes     TEXT NULL,
  criado_em       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_historico_ordem (ordem_id),
  KEY idx_historico_criado (criado_em),
  CONSTRAINT fk_historico_ordem FOREIGN KEY (ordem_id) REFERENCES ordens_servico(id) ON DELETE CASCADE,
  CONSTRAINT fk_historico_utilizador FOREIGN KEY (utilizador_id) REFERENCES utilizadores(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 7. ANEXOS DA ORDEM (Fotos de receção, anexos remotos, QC)
-- ------------------------------------------------------------------------------
CREATE TABLE ordens_anexos (
  id                    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ordem_id              INT UNSIGNED NOT NULL,
  categoria             ENUM('RECEPCAO', 'REMOTO', 'QC') NOT NULL,
  nome_original_seguro  VARCHAR(180) NOT NULL,
  caminho_relativo      VARCHAR(255) NOT NULL,
  mime_type             VARCHAR(80) NOT NULL,
  tamanho_bytes         INT UNSIGNED NOT NULL,
  sha256_hash           CHAR(64) NOT NULL,
  enviado_por           INT UNSIGNED NULL,
  criado_em             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_anexos_ordem (ordem_id),
  CONSTRAINT fk_anexos_ordem FOREIGN KEY (ordem_id) REFERENCES ordens_servico(id) ON DELETE CASCADE,
  CONSTRAINT fk_anexos_utilizador FOREIGN KEY (enviado_por) REFERENCES utilizadores(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 8. CHECKLIST DE CONTROLO DE QUALIDADE (QC)
-- ------------------------------------------------------------------------------
CREATE TABLE ordens_checklist_qc (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ordem_id      INT UNSIGNED NOT NULL,
  itens         JSON NOT NULL,
  aprovado      TINYINT(1) NOT NULL DEFAULT 0,
  observacoes   TEXT NULL,
  validado_por  INT UNSIGNED NULL,
  validado_em   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_qc_ordem (ordem_id),
  CONSTRAINT fk_qc_ordem FOREIGN KEY (ordem_id) REFERENCES ordens_servico(id) ON DELETE CASCADE,
  CONSTRAINT fk_qc_utilizador FOREIGN KEY (validado_por) REFERENCES utilizadores(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 9. SESSÕES DE SUPORTE REMOTO
-- ------------------------------------------------------------------------------
CREATE TABLE sessoes_remotas (
  id                      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ordem_id                INT UNSIGNED NOT NULL,
  tecnico_id              INT UNSIGNED NULL,
  ferramenta              ENUM('ANYDESK', 'TEAMVIEWER', 'RUSTDESK', 'OUTRA') NOT NULL DEFAULT 'ANYDESK',
  identificador_mascarado VARCHAR(60) NULL,
  consentimento_cliente   TINYINT(1) NOT NULL DEFAULT 0,
  sistema_operativo       VARCHAR(80) NULL,
  estado                  ENUM('AGENDADA', 'EM_EXECUCAO', 'CONCLUIDA', 'CANCELADA') NOT NULL DEFAULT 'AGENDADA',
  inicio_em               DATETIME NULL,
  fim_em                  DATETIME NULL,
  notas                   TEXT NULL,
  criado_em               DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_remotas_ordem (ordem_id),
  KEY idx_remotas_estado (estado),
  CONSTRAINT fk_remotas_ordem FOREIGN KEY (ordem_id) REFERENCES ordens_servico(id) ON DELETE CASCADE,
  CONSTRAINT fk_remotas_tecnico FOREIGN KEY (tecnico_id) REFERENCES utilizadores(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 10. STOCK DE PEÇAS
-- ------------------------------------------------------------------------------
CREATE TABLE pecas (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  sku               VARCHAR(40) NOT NULL,
  nome              VARCHAR(140) NOT NULL,
  categoria         VARCHAR(80) NOT NULL,
  quantidade_stock  INT NOT NULL DEFAULT 0,
  stock_minimo      INT UNSIGNED NOT NULL DEFAULT 3,
  preco_custo       DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  preco_venda       DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  localizacao       VARCHAR(60) NULL,
  ativo             TINYINT(1) NOT NULL DEFAULT 1,
  atualizado_em     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  criado_em         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_pecas_sku (sku),
  KEY idx_pecas_stock_alerta (ativo, quantidade_stock, stock_minimo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 11. PEÇAS UTILIZADAS NA ORDEM (Snapshot de preço calculado no servidor)
-- ------------------------------------------------------------------------------
CREATE TABLE ordem_pecas (
  id                      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ordem_id                INT UNSIGNED NOT NULL,
  peca_id                 INT UNSIGNED NOT NULL,
  quantidade              INT UNSIGNED NOT NULL,
  preco_unitario_snapshot DECIMAL(10,2) NOT NULL,
  subtotal_snapshot       DECIMAL(10,2) NOT NULL,
  adicionado_por          INT UNSIGNED NULL,
  criado_em               DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_ordem_pecas_ordem (ordem_id),
  KEY idx_ordem_pecas_peca (peca_id),
  CONSTRAINT fk_ordem_pecas_ordem FOREIGN KEY (ordem_id) REFERENCES ordens_servico(id) ON DELETE CASCADE,
  CONSTRAINT fk_ordem_pecas_peca FOREIGN KEY (peca_id) REFERENCES pecas(id) ON DELETE RESTRICT,
  CONSTRAINT fk_ordem_pecas_user FOREIGN KEY (adicionado_por) REFERENCES utilizadores(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 12. MOVIMENTOS DE STOCK (Rastreabilidade total)
-- ------------------------------------------------------------------------------
CREATE TABLE movimentos_stock (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  peca_id         INT UNSIGNED NOT NULL,
  ordem_id        INT UNSIGNED NULL,
  tipo            ENUM('ENTRADA', 'SAIDA', 'AJUSTE', 'ESTORNO') NOT NULL,
  quantidade      INT NOT NULL,
  stock_anterior  INT NOT NULL,
  stock_novo      INT NOT NULL,
  motivo          VARCHAR(200) NOT NULL,
  utilizador_id   INT UNSIGNED NULL,
  criado_em       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_mov_peca (peca_id),
  KEY idx_mov_ordem (ordem_id),
  KEY idx_mov_criado (criado_em),
  CONSTRAINT fk_mov_peca FOREIGN KEY (peca_id) REFERENCES pecas(id) ON DELETE RESTRICT,
  CONSTRAINT fk_mov_ordem FOREIGN KEY (ordem_id) REFERENCES ordens_servico(id) ON DELETE SET NULL,
  CONSTRAINT fk_mov_utilizador FOREIGN KEY (utilizador_id) REFERENCES utilizadores(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 13. EVENTOS DE PAGAMENTO (Webhook assinado HMAC + Idempotência)
-- ------------------------------------------------------------------------------
CREATE TABLE pagamentos_eventos (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  webhook_event_id  VARCHAR(120) NOT NULL,
  ordem_id          INT UNSIGNED NULL,
  estado            VARCHAR(40) NOT NULL,
  valor             DECIMAL(10,2) NOT NULL,
  moeda             CHAR(3) NOT NULL DEFAULT 'AOA',
  metodo            VARCHAR(40) NULL,
  referencia        VARCHAR(120) NULL,
  assinatura_valida TINYINT(1) NOT NULL DEFAULT 0,
  payload_hash      CHAR(64) NOT NULL,
  recebido_em       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_pagamentos_event_id (webhook_event_id),
  KEY idx_pagamentos_ordem (ordem_id),
  CONSTRAINT fk_pagamentos_ordem FOREIGN KEY (ordem_id) REFERENCES ordens_servico(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 14. CONFIGURAÇÕES DO SISTEMA (Geridas exclusivamente pelo ADMIN)
-- ------------------------------------------------------------------------------
CREATE TABLE configuracoes_sistema (
  chave          VARCHAR(80) NOT NULL,
  valor          VARCHAR(500) NOT NULL,
  tipo           ENUM('STRING', 'NUMBER', 'BOOLEAN', 'JSON') NOT NULL DEFAULT 'STRING',
  descricao      VARCHAR(255) NOT NULL,
  atualizado_por INT UNSIGNED NULL,
  atualizado_em  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (chave),
  CONSTRAINT fk_config_utilizador FOREIGN KEY (atualizado_por) REFERENCES utilizadores(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 15. LOGS DE AUDITORIA
-- ------------------------------------------------------------------------------
CREATE TABLE logs_auditoria (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  utilizador_id INT UNSIGNED NULL,
  perfil        VARCHAR(20) NULL,
  acao          VARCHAR(80) NOT NULL,
  entidade      VARCHAR(60) NULL,
  entidade_id   VARCHAR(60) NULL,
  detalhes      JSON NULL,
  ip_address    VARCHAR(45) NULL,
  user_agent    VARCHAR(255) NULL,
  severidade    ENUM('INFO', 'WARNING', 'CRITICAL') NOT NULL DEFAULT 'INFO',
  criado_em     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_logs_utilizador (utilizador_id),
  KEY idx_logs_acao (acao),
  KEY idx_logs_severidade (severidade),
  KEY idx_logs_criado (criado_em),
  CONSTRAINT fk_logs_utilizador FOREIGN KEY (utilizador_id) REFERENCES utilizadores(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 16. ALERTAS DE SEGURANÇA (Logins suspeitos, brute force, IP novo, CSRF, etc.)
-- ------------------------------------------------------------------------------
CREATE TABLE alertas_seguranca (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tipo            ENUM(
                    'LOGIN_FALHADO',
                    'CONTA_BLOQUEADA',
                    'LOGIN_IP_NOVO',
                    'LOGIN_NAVEGADOR_NOVO',
                    'TENTATIVA_ADMIN_NAO_AUTORIZADA',
                    'WEBHOOK_ASSINATURA_INVALIDA',
                    'UPLOAD_SUSPEITO',
                    'CSRF_REJEITADO',
                    'TOKEN_INVALIDO'
                  ) NOT NULL,
  utilizador_id   INT UNSIGNED NULL,
  email_tentativa VARCHAR(160) NULL,
  ip_address      VARCHAR(45) NULL,
  user_agent      VARCHAR(255) NULL,
  descricao       VARCHAR(500) NOT NULL,
  resolvido       TINYINT(1) NOT NULL DEFAULT 0,
  resolvido_por   INT UNSIGNED NULL,
  resolvido_em    DATETIME NULL,
  criado_em       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_alertas_resolvido (resolvido),
  KEY idx_alertas_tipo (tipo),
  KEY idx_alertas_criado (criado_em),
  CONSTRAINT fk_alertas_utilizador FOREIGN KEY (utilizador_id) REFERENCES utilizadores(id) ON DELETE SET NULL,
  CONSTRAINT fk_alertas_resolvido_por FOREIGN KEY (resolvido_por) REFERENCES utilizadores(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- TRIGGERS DE INTEGRIDADE E AUDITORIA
-- ------------------------------------------------------------------------------
DELIMITER $$

CREATE TRIGGER trg_pecas_prevent_negative_stock
BEFORE UPDATE ON pecas
FOR EACH ROW
BEGIN
  IF NEW.quantidade_stock < 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Operação bloqueada: stock não pode ficar negativo.';
  END IF;
END$$

CREATE TRIGGER trg_ordens_audit_estado
AFTER UPDATE ON ordens_servico
FOR EACH ROW
BEGIN
  IF OLD.estado <> NEW.estado THEN
    INSERT INTO ordens_historico (ordem_id, estado_anterior, estado_novo, utilizador_id, observacoes)
    VALUES (
      NEW.id,
      OLD.estado,
      NEW.estado,
      @syscare_actor_id,
      COALESCE(@syscare_actor_note, 'Transição registada automaticamente.')
    );
  END IF;
END$$

DELIMITER ;

-- ==============================================================================
-- DADOS FICTÍCIOS DE DEMONSTRAÇÃO (Apenas para desenvolvimento/avaliação!)
-- NOTA: Todos os utilizadores abaixo partilham hashes bcrypt (cost 12) válidos
-- que devem ser imediatamente alterados em qualquer ambiente real.
--   admin@syscare.local     -> SysCare@Admin2026!
--   gestor@syscare.local    -> SysCare@Gestor2026!
--   mariana@syscare.local   -> SysCare@Atend2026!
--   joao@syscare.local      -> SysCare@Tec2026!
--   ricardo@syscare.local   -> SysCare@Tec2026!
--   sofia@syscare.local     -> SysCare@Tec2026!
-- ==============================================================================

INSERT INTO utilizadores (nome, email, password_hash, perfil, telefone, especialidade, ativo, deve_trocar_senha) VALUES
('Administrador SysCare', 'admin@syscare.local',   '$2b$12$L1TUT4QS85o5e90uMKhGiOSHGChmmQnKPSUNP0b9WkIqSU/3qY.mq',    'ADMIN',     '+244 923 000 001', 'Segurança e Gestão Global', 1, 1),
('Helena Costa',          'gestor@syscare.local',  '$2b$12$m0XIxNQApOmEUqdGU0ETo.Ne6xM0f/97zr4BZwx94II4TvL5PHcfW',   'GESTOR',    '+244 923 000 002', 'Operações e Qualidade',     1, 1),
('Mariana Silva',         'mariana@syscare.local', '$2b$12$rLYTgu1RDYv6iCQHMgyuxOAFII7hMWBQKkeUk3wtGA2512.FpI8qS','ATENDENTE', '+244 923 000 003', 'Receção e Atendimento',     1, 1),
('João Pereira',          'joao@syscare.local',    '$2b$12$aOas15kHpeH8U5IBic1INOgcBCN5urB3b856rm8UmhzzKyAK.rJo2',  'TECNICO',   '+244 923 000 004', 'Hardware & Portáteis',      1, 1),
('Ricardo Sousa',         'ricardo@syscare.local', '$2b$12$aOas15kHpeH8U5IBic1INOgcBCN5urB3b856rm8UmhzzKyAK.rJo2',  'TECNICO',   '+244 923 000 005', 'Apple & Desktops',          1, 1),
('Sofia Martins',         'sofia@syscare.local',   '$2b$12$aOas15kHpeH8U5IBic1INOgcBCN5urB3b856rm8UmhzzKyAK.rJo2',  'TECNICO',   '+244 923 000 006', 'Sistemas Operativos & Remoto', 1, 1);

INSERT INTO configuracoes_sistema (chave, valor, tipo, descricao) VALUES
('nome_oficina',          'SysCare Assistência Técnica', 'STRING',  'Nome comercial exibido nos comprovativos e tracking'),
('taxa_iva_padrao',       '14',                          'NUMBER',  'Taxa de IVA (%) aplicada no cálculo servidor das ordens'),
('mao_de_obra_padrao',    '15000',                       'NUMBER',  'Valor base sugerido de mão de obra (AOA)'),
('moeda',                 'AOA',                         'STRING',  'Código da moeda principal'),
('garantia_padrao_dias',  '90',                          'NUMBER',  'Dias de garantia padrão após entrega'),
('sla_horas_normal',      '48',                          'NUMBER',  'Prazo alvo (horas) para diagnóstico normal'),
('sla_horas_urgente',     '12',                          'NUMBER',  'Prazo alvo (horas) para ordens urgentes'),
('stock_alerta_ativo',    'true',                        'BOOLEAN', 'Ativar alertas de stock baixo no painel'),
('max_tentativas_login',  '5',                           'NUMBER',  'Máximo de tentativas falhadas antes de bloquear a conta'),
('minutos_bloqueio_login','15',                          'NUMBER',  'Duração do bloqueio temporário de conta em minutos'),
('permitir_tracking_qr',  'true',                        'BOOLEAN', 'Ativar consulta pública via QR Code');

INSERT INTO clientes (nome, email, telefone, nif, morada, criado_por) VALUES
('Carlos Mendes',  'carlos.mendes@exemplo.local',  '+244 923 111 222', '5412345678', 'Talatona, Luanda', 3),
('Ana Fonseca',    'ana.fonseca@exemplo.local',    '+244 924 333 444', '5487654321', 'Miramar, Luanda', 3),
('Pedro Almeida',  'pedro.almeida@exemplo.local',  '+244 925 555 666', '5400112233', 'Maianga, Luanda', 3),
('Marta Ribeiro',  'marta.ribeiro@exemplo.local',  '+244 926 777 888', '5499887766', 'Alvalade, Luanda', 3),
('Bruno Tavares',  'bruno.tavares@exemplo.local',  '+244 927 999 000', '5433445566', 'Benfica, Luanda', 3);

INSERT INTO pecas (sku, nome, categoria, quantidade_stock, stock_minimo, preco_custo, preco_venda, localizacao) VALUES
('SSD-500-SATA', 'Disco SSD 500GB',        'Armazenamento', 2,  5, 28000.00, 42000.00, 'Prateleira A1'),
('PST-MX4-4G',   'Pasta Térmica MX-4',     'Arrefecimento', 1,  4,  3500.00,  7500.00, 'Gaveta B2'),
('RAM-8GB-DDR4', 'Memória RAM 8GB DDR4',   'Memória',       2,  4, 18000.00, 29000.00, 'Prateleira A3'),
('BATT-HP-PAV',  'Bateria HP Pavilion',    'Energia',       6,  3, 25000.00, 39500.00, 'Prateleira C1'),
('SRC-156-FHD',  'Ecrã 15.6" Full HD IPS', 'Ecrãs',         4,  2, 45000.00, 68000.00, 'Armário D1'),
('FON-65W-USBC', 'Carregador USB-C 65W',   'Energia',       9,  3, 12000.00, 22000.00, 'Prateleira C2');

INSERT INTO ordens_servico (
  numero_ordem, tipo, cliente_id, atendente_id, tecnico_id,
  equipamento_tipo, marca, modelo, numero_serie, acessorios, estado_fisico,
  checklist_recepcao, problema_relatado, diagnostico_tecnico, solucao_aplicada,
  estado, prioridade, qr_token,
  subtotal_pecas, mao_de_obra, taxa_iva_percent, valor_iva, total_final, pago, previsao_entrega
) VALUES
(
  'OS-2026-1048', 'PRESENCIAL', 1, 3, 4,
  'Portátil', 'HP', 'Pavilion 15', 'HP5CD2048XK', 'Carregador original',
  'Pequeno risco superficial na tampa superior.',
  JSON_OBJECT('liga', true, 'ecra_intacto', true, 'teclado_ok', true, 'carregador_entregue', true, 'bateria_carrega', false),
  'Equipamento muito lento e aquece bastante em uso normal.',
  'SSD degradado e pasta térmica ressecada. Necessita substituição de SSD 500GB.',
  NULL,
  'AGUARDANDO_PECA', 'ALTA', 'a9f3e7c1b4d82e60593ac71df284be95017c6d3a4b8f2e10',
  49500.00, 15000.00, 14.00, 9030.00, 73530.00, 0, DATE_ADD(CURDATE(), INTERVAL 2 DAY)
),
(
  'OS-2026-1047', 'PRESENCIAL', 2, 3, 5,
  'All-in-One', 'Apple', 'iMac 27" 2019', 'C02YM1ABJV3Q', 'Cabo de alimentação',
  'Excelente estado estético.',
  JSON_OBJECT('liga', true, 'ecra_intacto', true, 'teclado_ok', false, 'carregador_entregue', true, 'bateria_carrega', true),
  'Sistema não arranca após atualização.',
  'Sistema de ficheiros corrompido com necessidade de limpeza interna e reinstalação.',
  'Limpeza interna, manutenção preventiva e reinstalação completa do macOS com backup validado.',
  'PRONTO_LEVANTAMENTO', 'NORMAL', 'c4b82e10f7a39d5612e84cb7093af5218de60c47a1b3f920',
  7500.00, 28000.00, 14.00, 4970.00, 40470.00, 1, CURDATE()
),
(
  'OS-2026-1046', 'REMOTA', 3, 3, 6,
  'Computador', 'Custom', 'Windows 11 Suporte OS', NULL, 'Sem acessórios físicos',
  'Atendimento remoto autorizado pelo cliente.',
  NULL,
  'Erro crítico no Windows Update e lentidão após instalação de drivers.',
  'Conflito de driver de rede e cache do Windows Update corrompido.',
  'Em remoção de drivers antigos e reparação via DISM/SFC.',
  'EM_EXECUCAO', 'NORMAL', 'f1d704a8c39b5e620a14d87c6f32b90e5147c8a2d6b03e94',
  0.00, 12000.00, 14.00, 1680.00, 13680.00, 0, CURDATE()
),
(
  'OS-2026-1045', 'PRESENCIAL', 4, 3, 4,
  'Portátil', 'Lenovo', 'ThinkPad T14', 'PF3LNV9921', 'Bolsa e carregador USB-C',
  'Sem marcas de queda.',
  JSON_OBJECT('liga', true, 'ecra_intacto', true, 'teclado_ok', true, 'carregador_entregue', true, 'bateria_carrega', true),
  'Ecrã pisca ao inclinar a tampa.',
  'Cabo eDP com mau contacto no ecrã.',
  NULL,
  'EM_REPARACAO', 'URGENTE', 'e82c91a4d0f73b568e12a94c7d60f31b25e84a7c9d1f0b36',
  0.00, 18000.00, 14.00, 2520.00, 20520.00, 0, DATE_ADD(CURDATE(), INTERVAL 1 DAY)
),
(
  'OS-2026-1044', 'REMOTA', 5, 3, 6,
  'Portátil', 'Dell', 'Latitude 5420', 'DL5420-883', 'Sem acessórios físicos',
  'Sessão remota agendada.',
  NULL,
  'Configuração de VPN corporativa e otimização de segurança.',
  NULL,
  NULL,
  'EM_DIAGNOSTICO', 'BAIXA', '7b3e05f9a2d41c86e095b37d1a4c8f6290e5b3a7d1c4f820',
  0.00, 15000.00, 14.00, 2100.00, 17100.00, 0, DATE_ADD(CURDATE(), INTERVAL 3 DAY)
);

INSERT INTO ordem_pecas (ordem_id, peca_id, quantidade, preco_unitario_snapshot, subtotal_snapshot, adicionado_por) VALUES
(1, 1, 1, 42000.00, 42000.00, 4),
(1, 2, 1,  7500.00,  7500.00, 4),
(2, 2, 1,  7500.00,  7500.00, 5);

INSERT INTO ordens_historico (ordem_id, estado_anterior, estado_novo, utilizador_id, observacoes) VALUES
(1, NULL, 'RECEBIDA', 3, 'Receção presencial com checklist e geração de QR Code.'),
(1, 'RECEBIDA', 'EM_DIAGNOSTICO', 4, 'Equipamento atribuído para diagnóstico.'),
(1, 'EM_DIAGNOSTICO', 'AGUARDANDO_PECA', 4, 'Aguardando confirmação de disponibilidade de SSD 500GB.'),
(2, NULL, 'RECEBIDA', 3, 'Receção presencial concluída.'),
(2, 'RECEBIDA', 'EM_REPARACAO', 5, 'Manutenção preventiva e reinstalação macOS.'),
(2, 'EM_REPARACAO', 'CONTROLO_QUALIDADE', 5, 'Testes de arranque e temperatura aprovados.'),
(2, 'CONTROLO_QUALIDADE', 'PRONTO_LEVANTAMENTO', 2, 'Pronto para levantamento pelo cliente.'),
(3, NULL, 'RECEBIDA', 3, 'Ordem remota aberta.'),
(3, 'RECEBIDA', 'EM_EXECUCAO', 6, 'Sessão remota em andamento com consentimento do cliente.');

INSERT INTO sessoes_remotas (ordem_id, tecnico_id, ferramenta, identificador_mascarado, consentimento_cliente, sistema_operativo, estado, inicio_em, notas) VALUES
(3, 6, 'ANYDESK', '***-***-482', 1, 'Windows 11 Pro 24H2', 'EM_EXECUCAO', NOW(), 'Consentimento confirmado por telefone antes do início.'),
(5, 6, 'RUSTDESK', '***-***-915', 1, 'Windows 11 Enterprise', 'AGENDADA', NULL, 'Cliente solicitou intervenção às 15:00.');

INSERT INTO logs_auditoria (utilizador_id, perfil, acao, entidade, entidade_id, detalhes, ip_address, severidade) VALUES
(1, 'ADMIN', 'SISTEMA_INICIALIZADO', 'sistema', '1', JSON_OBJECT('versao', '1.0.0'), '127.0.0.1', 'INFO'),
(3, 'ATENDENTE', 'ORDEM_CRIADA', 'ordens_servico', 'OS-2026-1048', JSON_OBJECT('tipo', 'PRESENCIAL'), '127.0.0.1', 'INFO'),
(2, 'GESTOR', 'QC_APROVADO', 'ordens_servico', 'OS-2026-1047', JSON_OBJECT('aprovado', true), '127.0.0.1', 'INFO');
