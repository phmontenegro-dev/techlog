-- ============================================================================
--  TECHLOG v2 — SCHEMA COMPLETO
-- ============================================================================
--  Banco recomendado: db_techlog_v2
--  Postgres: 13+
--
--  Como executar:
--      createdb -h 192.168.0.162 -U postgres db_techlog_v2
--      psql -h 192.168.0.162 -U postgres -d db_techlog_v2 -f 001_schema.sql
--
--  Ordem interna do arquivo:
--      1. Extensões e tipos ENUM
--      2. Função utilitária de updated_at
--      3. Cadastros (db_*)
--      4. Espelho Protheus (db_sys, db_sb8, log de sync)
--      5. Log central (db_movement_log)
--      6. Transacionais (tdb_*) e inventário
--      7. Índices auxiliares
--      8. Views de conveniência
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. EXTENSÕES E TIPOS
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";  -- para gen_random_uuid() se precisar

-- Tipos de movimento suportados pelo sistema.
-- Se um dia precisar adicionar um novo tipo, use ALTER TYPE ... ADD VALUE.
CREATE TYPE mov_type_enum AS ENUM (
    'INVENTARIO',      -- contagem física
    'ENDERECAMENTO',   -- lote entrou na faixa (recebimento ou produção)
    'SEPARACAO',       -- lote saiu da faixa para uma máquina (produção)
    'MOVIMENTACAO',    -- lote foi de uma faixa para outra
    'EXPEDICAO',       -- lote saiu da fábrica em um caminhão
    'RECEBIMENTO'      -- lote chegou do fornecedor em um caminhão
);

-- Papel do usuário na aplicação.
CREATE TYPE user_role_enum AS ENUM (
    'Administrador',
    'Operador',
    'Consulta'
);


-- ============================================================================
-- 2. FUNÇÃO utilitária para manter updated_at automaticamente
-- ============================================================================
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;


-- ============================================================================
-- 3. CADASTROS (masters)
-- ============================================================================
-- Todos os cadastros seguem o mesmo padrão:
--   - id BIGSERIAL PK
--   - campos de negócio
--   - active BOOLEAN (soft delete — nunca deletar de verdade, senão FKs quebram)
--   - created_at / updated_at
-- ============================================================================

-- ---------------------------------------------------------------------------
-- db_branch  (filiais / plantas)
-- ---------------------------------------------------------------------------
CREATE TABLE db_branch (
    id             BIGSERIAL     PRIMARY KEY,
    branch_code    VARCHAR(10)   NOT NULL UNIQUE,   -- código interno
    branch_name    VARCHAR(80)   NOT NULL,
    branch_doc     VARCHAR(20),                     -- CNPJ (só dígitos)
    protheus_code  VARCHAR(4),                      -- filial no Protheus (M0_CODFIL)
    plant_address  VARCHAR(200),
    active         BOOLEAN       NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
CREATE TRIGGER trg_db_branch_updated
    BEFORE UPDATE ON db_branch
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE  db_branch                IS 'Filiais/plantas atendidas pelo Techlog.';
COMMENT ON COLUMN db_branch.protheus_code  IS 'Código da filial no Protheus para conciliação.';


-- ---------------------------------------------------------------------------
-- db_street  (faixas / endereços físicos dentro de uma filial)
-- ---------------------------------------------------------------------------
CREATE TABLE db_street (
    id           BIGSERIAL   PRIMARY KEY,
    branch_id    BIGINT      NOT NULL REFERENCES db_branch(id) ON DELETE RESTRICT,
    street_name  VARCHAR(40) NOT NULL,
    active       BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_street_per_branch UNIQUE (branch_id, street_name)
);
CREATE TRIGGER trg_db_street_updated
    BEFORE UPDATE ON db_street
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE db_street IS 'Faixas/endereços físicos onde lotes ficam armazenados.';


-- ---------------------------------------------------------------------------
-- db_machine  (máquinas de produção)
-- ---------------------------------------------------------------------------
CREATE TABLE db_machine (
    id            BIGSERIAL   PRIMARY KEY,
    branch_id     BIGINT      NOT NULL REFERENCES db_branch(id) ON DELETE RESTRICT,
    machine_name  VARCHAR(60) NOT NULL,
    active        BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_machine_per_branch UNIQUE (branch_id, machine_name)
);
CREATE TRIGGER trg_db_machine_updated
    BEFORE UPDATE ON db_machine
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();


-- ---------------------------------------------------------------------------
-- db_truck  (caminhões usados em recebimento e expedição)
-- ---------------------------------------------------------------------------
CREATE TABLE db_truck (
    id             BIGSERIAL      PRIMARY KEY,
    truck_plate    VARCHAR(10)    NOT NULL UNIQUE,   -- placa (AAA0000 ou Mercosul)
    truck_driver   VARCHAR(80),
    truck_model    VARCHAR(60),
    truck_capacity NUMERIC(10, 2),                   -- em toneladas
    active         BOOLEAN        NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);
CREATE TRIGGER trg_db_truck_updated
    BEFORE UPDATE ON db_truck
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();


-- ---------------------------------------------------------------------------
-- db_batch  (lote de produto conhecido pelo Techlog)
-- ---------------------------------------------------------------------------
-- Um lote é único por (product + batch). Podemos ter o mesmo número de lote
-- para produtos diferentes. Se você quiser regra global (batch único), mude
-- a constraint para UNIQUE (batch).
-- ---------------------------------------------------------------------------
CREATE TABLE db_batch (
    id         BIGSERIAL      PRIMARY KEY,
    batch      VARCHAR(20)    NOT NULL,     -- número do lote (B8_LOTECTL no Protheus)
    product    VARCHAR(15)    NOT NULL,     -- código do produto (B8_PRODUTO)
    quantity   NUMERIC(16, 4) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ    NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_batch_per_product UNIQUE (product, batch)
);
CREATE TRIGGER trg_db_batch_updated
    BEFORE UPDATE ON db_batch
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON COLUMN db_batch.quantity IS 'Quantidade conhecida do lote (pode ser conciliada com db_sb8.b8_saldo).';


-- ---------------------------------------------------------------------------
-- db_user  (usuário da aplicação Techlog)
-- ---------------------------------------------------------------------------
CREATE TABLE db_user (
    id            BIGSERIAL       PRIMARY KEY,
    id_totvs      VARCHAR(6),                       -- FK "solta" para db_sys.usr_id
    user_totvs    VARCHAR(30),                      -- login/código no Protheus
    user_name     VARCHAR(80)     NOT NULL,
    user_email    VARCHAR(120)    NOT NULL UNIQUE,
    password_hash VARCHAR(255)    NOT NULL,          -- bcrypt/argon2
    user_role     user_role_enum  NOT NULL DEFAULT 'Operador',
    active        BOOLEAN         NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ,
    created_at    TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);
CREATE TRIGGER trg_db_user_updated
    BEFORE UPDATE ON db_user
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON COLUMN db_user.id_totvs
    IS 'USR_ID do Protheus. Chave natural — não fazemos FK rígida para não travar sync.';


-- ============================================================================
-- 4. ESPELHO PROTHEUS
-- ============================================================================
-- Populados pelo serviço protheusSyncService (Oracle -> Postgres). NÃO
-- escreva neles pela aplicação — a sync sobrescreve.
-- ============================================================================

CREATE TABLE db_sys (
    id          BIGSERIAL     PRIMARY KEY,
    usr_id      VARCHAR(6)    NOT NULL UNIQUE,      -- chave natural do Protheus
    usr_codigo  VARCHAR(6)    NOT NULL,
    usr_nome    VARCHAR(60)   NOT NULL,
    usr_email   VARCHAR(80),
    synced_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE TABLE db_sb8 (
    id_sb8      BIGSERIAL      PRIMARY KEY,
    b8_filial   VARCHAR(4)     NOT NULL,
    b8_produto  VARCHAR(15)    NOT NULL,
    b8_lotectl  VARCHAR(20)    NOT NULL,
    b8_local    VARCHAR(2)     NOT NULL,
    b8_saldo    NUMERIC(16, 4) NOT NULL DEFAULT 0,
    b8_dtvalid  DATE,
    synced_at   TIMESTAMPTZ    NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_db_sb8_natural
        UNIQUE (b8_filial, b8_produto, b8_lotectl, b8_local)
);

CREATE TABLE db_protheus_sync_log (
    id            BIGSERIAL     PRIMARY KEY,
    target_table  VARCHAR(20)   NOT NULL,     -- 'db_sys' | 'db_sb8'
    started_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    finished_at   TIMESTAMPTZ,
    status        VARCHAR(10)   NOT NULL DEFAULT 'running',
    rows_read     INTEGER,
    rows_upserted INTEGER,
    error_message TEXT
);


-- ============================================================================
-- 5. LOG CENTRAL DE MOVIMENTAÇÃO
-- ============================================================================
-- Toda operação da aplicação (endereçamento, separação, movimentação,
-- expedição, recebimento, inventário) grava UMA linha aqui.
-- Os detalhes específicos vão para a tdb_* correspondente.
-- ============================================================================

CREATE TABLE db_movement_log (
    id                  BIGSERIAL       PRIMARY KEY,
    user_id             BIGINT          NOT NULL REFERENCES db_user(id)   ON DELETE RESTRICT,
    branch_id           BIGINT          NOT NULL REFERENCES db_branch(id) ON DELETE RESTRICT,
    mov_type            mov_type_enum   NOT NULL,
    -- desnormalizações para o log ficar auto-suficiente para leitura:
    product             VARCHAR(15)     NOT NULL,   -- copia do db_batch no momento
    batch               VARCHAR(20)     NOT NULL,   -- copia do db_batch no momento
    -- referências opcionais dependendo do tipo:
    batch_id            BIGINT          REFERENCES db_batch(id)   ON DELETE SET NULL,
    street_origin_id    BIGINT          REFERENCES db_street(id)  ON DELETE SET NULL,
    street_destination_id BIGINT        REFERENCES db_street(id)  ON DELETE SET NULL,
    machine_id          BIGINT          REFERENCES db_machine(id) ON DELETE SET NULL,
    truck_id            BIGINT          REFERENCES db_truck(id)   ON DELETE SET NULL,
    created_at          TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE db_movement_log
    IS 'Log central. Product e batch são desnormalizados de propósito, para preservar histórico mesmo se o cadastro mudar.';


-- ============================================================================
-- 6. TABELAS TRANSACIONAIS ESPECÍFICAS
-- ============================================================================
-- Padrão: cada tdb_* tem 1:1 com db_movement_log e carrega apenas os campos
-- que fazem sentido para aquele tipo de movimento.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- db_inventory (contagem física de uma faixa)
-- ---------------------------------------------------------------------------
CREATE TABLE db_inventory (
    id                    BIGSERIAL       PRIMARY KEY,
    movement_log_id       BIGINT          NOT NULL UNIQUE REFERENCES db_movement_log(id) ON DELETE CASCADE,
    user_id               BIGINT          NOT NULL REFERENCES db_user(id)   ON DELETE RESTRICT,
    batch_id              BIGINT          NOT NULL REFERENCES db_batch(id)  ON DELETE RESTRICT,
    street_destination_id BIGINT          NOT NULL REFERENCES db_street(id) ON DELETE RESTRICT,
    mov_type              mov_type_enum   NOT NULL DEFAULT 'INVENTARIO'
                              CHECK (mov_type = 'INVENTARIO'),
    inventory_status      VARCHAR(20)     NOT NULL DEFAULT 'ok'
                              CHECK (inventory_status IN ('ok','nok','enderecado','deleted')),
    created_at            TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);

COMMENT ON COLUMN db_inventory.inventory_status
    IS 'ok=vigente | nok=substituido por contagem mais nova | enderecado=movido | deleted=removido logicamente';


-- ---------------------------------------------------------------------------
-- tdb_addressing (endereçamento — lote entrou numa faixa)
-- ---------------------------------------------------------------------------
CREATE TABLE tdb_addressing (
    id                    BIGSERIAL       PRIMARY KEY,
    movement_log_id       BIGINT          NOT NULL UNIQUE REFERENCES db_movement_log(id) ON DELETE CASCADE,
    user_id               BIGINT          NOT NULL REFERENCES db_user(id)   ON DELETE RESTRICT,
    batch_id              BIGINT          NOT NULL REFERENCES db_batch(id)  ON DELETE RESTRICT,
    street_destination_id BIGINT          NOT NULL REFERENCES db_street(id) ON DELETE RESTRICT,
    truck_id              BIGINT          REFERENCES db_truck(id)           ON DELETE SET NULL,
    address_doc           VARCHAR(30),                     -- nota fiscal / OP
    mov_type              mov_type_enum   NOT NULL DEFAULT 'ENDERECAMENTO'
                              CHECK (mov_type IN ('ENDERECAMENTO','RECEBIMENTO')),
    created_at            TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);


-- ---------------------------------------------------------------------------
-- tdb_separation (separação — lote saiu de uma faixa para uma máquina)
-- ---------------------------------------------------------------------------
CREATE TABLE tdb_separation (
    id               BIGSERIAL       PRIMARY KEY,
    movement_log_id  BIGINT          NOT NULL UNIQUE REFERENCES db_movement_log(id) ON DELETE CASCADE,
    user_id          BIGINT          NOT NULL REFERENCES db_user(id)      ON DELETE RESTRICT,
    batch_id         BIGINT          NOT NULL REFERENCES db_batch(id)     ON DELETE RESTRICT,
    street_origin_id BIGINT          NOT NULL REFERENCES db_street(id)    ON DELETE RESTRICT,
    machine_id       BIGINT          NOT NULL REFERENCES db_machine(id)   ON DELETE RESTRICT,
    mov_type         mov_type_enum   NOT NULL DEFAULT 'SEPARACAO'
                        CHECK (mov_type = 'SEPARACAO'),
    created_at       TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);


-- ---------------------------------------------------------------------------
-- tdb_moviment (movimentação entre faixas — lote foi de A para B)
-- ---------------------------------------------------------------------------
CREATE TABLE tdb_moviment (
    id                    BIGSERIAL       PRIMARY KEY,
    movement_log_id       BIGINT          NOT NULL UNIQUE REFERENCES db_movement_log(id) ON DELETE CASCADE,
    user_id               BIGINT          NOT NULL REFERENCES db_user(id)   ON DELETE RESTRICT,
    batch_id              BIGINT          NOT NULL REFERENCES db_batch(id)  ON DELETE RESTRICT,
    street_origin_id      BIGINT          NOT NULL REFERENCES db_street(id) ON DELETE RESTRICT,
    street_destination_id BIGINT          NOT NULL REFERENCES db_street(id) ON DELETE RESTRICT,
    mov_type              mov_type_enum   NOT NULL DEFAULT 'MOVIMENTACAO'
                              CHECK (mov_type = 'MOVIMENTACAO'),
    created_at            TIMESTAMPTZ     NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_streets_differ CHECK (street_origin_id <> street_destination_id)
);


-- ---------------------------------------------------------------------------
-- tdb_dispatch (expedição — lote saiu da fábrica em um caminhão)
-- ---------------------------------------------------------------------------
CREATE TABLE tdb_dispatch (
    id               BIGSERIAL       PRIMARY KEY,
    movement_log_id  BIGINT          NOT NULL UNIQUE REFERENCES db_movement_log(id) ON DELETE CASCADE,
    user_id          BIGINT          NOT NULL REFERENCES db_user(id)    ON DELETE RESTRICT,
    batch_id         BIGINT          NOT NULL REFERENCES db_batch(id)   ON DELETE RESTRICT,
    truck_id         BIGINT          NOT NULL REFERENCES db_truck(id)   ON DELETE RESTRICT,
    street_origin_id BIGINT          REFERENCES db_street(id)           ON DELETE SET NULL,
    dispatch_doc     VARCHAR(30),                        -- nota fiscal de saída
    mov_type         mov_type_enum   NOT NULL DEFAULT 'EXPEDICAO'
                        CHECK (mov_type = 'EXPEDICAO'),
    created_at       TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);


-- ============================================================================
-- 7. ÍNDICES AUXILIARES
-- ============================================================================
-- FKs já criam índices no lado da tabela pai. Precisamos dos índices no lado
-- filho (colunas FK) e nos campos mais consultados.
-- ============================================================================

-- db_user
CREATE INDEX idx_db_user_active   ON db_user(active) WHERE active = TRUE;
CREATE INDEX idx_db_user_totvs    ON db_user(id_totvs) WHERE id_totvs IS NOT NULL;

-- db_street / db_machine (busca por filial é comum)
CREATE INDEX idx_db_street_branch  ON db_street(branch_id);
CREATE INDEX idx_db_machine_branch ON db_machine(branch_id);

-- db_batch
CREATE INDEX idx_db_batch_batch    ON db_batch(batch);
CREATE INDEX idx_db_batch_product  ON db_batch(product);

-- db_movement_log — a tabela mais consultada em relatórios
CREATE INDEX idx_mov_log_user       ON db_movement_log(user_id);
CREATE INDEX idx_mov_log_branch     ON db_movement_log(branch_id);
CREATE INDEX idx_mov_log_type_date  ON db_movement_log(mov_type, created_at DESC);
CREATE INDEX idx_mov_log_batch      ON db_movement_log(batch);
CREATE INDEX idx_mov_log_product    ON db_movement_log(product);
CREATE INDEX idx_mov_log_origin     ON db_movement_log(street_origin_id);
CREATE INDEX idx_mov_log_dest       ON db_movement_log(street_destination_id);
CREATE INDEX idx_mov_log_created    ON db_movement_log(created_at DESC);

-- tdb_* — todos os FKs
CREATE INDEX idx_addr_batch    ON tdb_addressing(batch_id);
CREATE INDEX idx_addr_dest     ON tdb_addressing(street_destination_id);
CREATE INDEX idx_addr_truck    ON tdb_addressing(truck_id);
CREATE INDEX idx_addr_doc      ON tdb_addressing(address_doc);

CREATE INDEX idx_sep_batch     ON tdb_separation(batch_id);
CREATE INDEX idx_sep_origin    ON tdb_separation(street_origin_id);
CREATE INDEX idx_sep_machine   ON tdb_separation(machine_id);

CREATE INDEX idx_mov_batch     ON tdb_moviment(batch_id);
CREATE INDEX idx_mov_origin    ON tdb_moviment(street_origin_id);
CREATE INDEX idx_mov_dest      ON tdb_moviment(street_destination_id);

CREATE INDEX idx_disp_batch    ON tdb_dispatch(batch_id);
CREATE INDEX idx_disp_truck    ON tdb_dispatch(truck_id);
CREATE INDEX idx_disp_doc      ON tdb_dispatch(dispatch_doc);

-- db_inventory
CREATE INDEX idx_inv_batch          ON db_inventory(batch_id);
CREATE INDEX idx_inv_street         ON db_inventory(street_destination_id);
CREATE INDEX idx_inv_street_status  ON db_inventory(street_destination_id, inventory_status);

-- Espelho Protheus
CREATE INDEX idx_db_sys_codigo  ON db_sys(usr_codigo);
CREATE INDEX idx_db_sys_email   ON db_sys(usr_email);
CREATE INDEX idx_db_sb8_produto ON db_sb8(b8_produto);
CREATE INDEX idx_db_sb8_lote    ON db_sb8(b8_lotectl);
CREATE INDEX idx_db_sb8_local   ON db_sb8(b8_local);
CREATE INDEX idx_sync_log_target ON db_protheus_sync_log(target_table, started_at DESC);


-- ============================================================================
-- 8. VIEWS DE CONVENIÊNCIA
-- ============================================================================

-- v_current_inventory: quais lotes estão fisicamente em cada faixa AGORA
-- (última contagem com status = 'ok').
CREATE OR REPLACE VIEW v_current_inventory AS
SELECT  s.id                AS street_id,
        s.street_name,
        br.branch_name,
        b.batch,
        b.product,
        b.quantity,
        i.created_at         AS counted_at,
        u.user_name          AS counted_by
  FROM db_inventory i
  JOIN db_street  s  ON s.id  = i.street_destination_id
  JOIN db_branch  br ON br.id = s.branch_id
  JOIN db_batch   b  ON b.id  = i.batch_id
  JOIN db_user    u  ON u.id  = i.user_id
 WHERE i.inventory_status = 'ok';

-- v_movement_extract: log central com nomes resolvidos (facilita relatórios)
CREATE OR REPLACE VIEW v_movement_extract AS
SELECT  m.id,
        m.created_at,
        m.mov_type,
        br.branch_name,
        u.user_name,
        m.product,
        m.batch,
        so.street_name AS street_origin,
        sd.street_name AS street_destination,
        ma.machine_name,
        t.truck_plate
  FROM db_movement_log m
  LEFT JOIN db_branch  br ON br.id = m.branch_id
  LEFT JOIN db_user    u  ON u.id  = m.user_id
  LEFT JOIN db_street  so ON so.id = m.street_origin_id
  LEFT JOIN db_street  sd ON sd.id = m.street_destination_id
  LEFT JOIN db_machine ma ON ma.id = m.machine_id
  LEFT JOIN db_truck   t  ON t.id  = m.truck_id;


COMMIT;

-- ============================================================================
-- Fim do schema.
-- Próximos passos:
--   1) Rodar 002_seed_dev.sql se quiser dados de teste
--   2) Rodar 999_drop_all.sql se precisar recomeçar do zero
-- ============================================================================
