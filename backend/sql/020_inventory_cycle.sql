-- ============================================================================
-- 020_inventory_cycle.sql
--
-- Fundação do "Ciclo de Inventário" (item #10 do roadmap).
--
-- Introduz o conceito formal de CICLO: cada inventário por filial tem um
-- início (Admin cria), um bloqueio de operações e do sync Protheus
-- enquanto está ativo, e um encerramento (Finalizar ou Cancelar).
--
-- O que essa migração FAZ (seguro rodar em prod):
--   1. Cria tabela tdb_inventory_cycle (o ciclo em si)
--   2. Cria tabelas *_archive clones estruturais das operacionais, pra
--      receber os dados "antigos" ao abrir novo ciclo
--   3. Adiciona coluna sync_frozen_at em db_branch (trava do Protheus)
--
-- O que essa migração NÃO FAZ:
--   - Não move nenhum dado existente
--   - Não dispara nenhuma trava
--   - Não cria ciclo pra nenhuma filial
--   - Backend e frontend seguem funcionando exatamente como antes
--
-- Depois dessa migração, as entidades existem mas ninguém escreve nelas
-- ainda — a escrita vem na sub-entrega 2 (endpoints do ciclo).
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) tdb_inventory_cycle — o ciclo por filial
-- ---------------------------------------------------------------------------
-- Estados possíveis:
--   active     → ciclo aberto, filial com sync Protheus congelado e
--                operações bloqueadas. Pode haver no máximo UM active
--                por filial (garantido pelo partial unique index abaixo).
--   finished   → ciclo encerrado normalmente, com sobreposição aplicada.
--   cancelled  → ciclo abortado; o estado pré-ciclo foi restaurado do
--                histórico pelas tabelas *_archive.
--
-- cancelled_at e finished_at são mutuamente exclusivos (só um pode estar
-- preenchido), enforçado pelo CHECK em cycle_status_consistency.
CREATE TABLE tdb_inventory_cycle (
    id              BIGSERIAL     PRIMARY KEY,
    branch_id       BIGINT        NOT NULL REFERENCES db_branch(id) ON DELETE RESTRICT,

    status          VARCHAR(20)   NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active', 'finished', 'cancelled')),

    started_by      BIGINT        NOT NULL REFERENCES db_user(id) ON DELETE RESTRICT,
    started_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),

    finished_by     BIGINT        REFERENCES db_user(id) ON DELETE SET NULL,
    finished_at     TIMESTAMPTZ,

    cancelled_by    BIGINT        REFERENCES db_user(id) ON DELETE SET NULL,
    cancelled_at    TIMESTAMPTZ,

    -- Garante coerência: status 'active' não pode ter finished_at/cancelled_at;
    -- status 'finished' tem que ter finished_at; status 'cancelled' tem que ter
    -- cancelled_at. Nenhum ciclo pode ter os dois preenchidos ao mesmo tempo.
    CONSTRAINT cycle_status_consistency CHECK (
        (status = 'active'    AND finished_at IS NULL     AND cancelled_at IS NULL) OR
        (status = 'finished'  AND finished_at IS NOT NULL AND cancelled_at IS NULL) OR
        (status = 'cancelled' AND cancelled_at IS NOT NULL AND finished_at IS NULL)
    )
);

-- Só pode existir 1 ciclo active por filial. Partial index no status = 'active'
-- permite N ciclos finished/cancelled históricos convivendo com 1 active.
CREATE UNIQUE INDEX uq_one_active_cycle_per_branch
    ON tdb_inventory_cycle(branch_id)
    WHERE status = 'active';

CREATE INDEX idx_cycle_branch    ON tdb_inventory_cycle(branch_id);
CREATE INDEX idx_cycle_status    ON tdb_inventory_cycle(status);
CREATE INDEX idx_cycle_started   ON tdb_inventory_cycle(started_at DESC);

COMMENT ON TABLE  tdb_inventory_cycle
    IS 'Ciclo formal de inventário por filial. Só 1 "active" por filial. Ciclos finalizados/cancelados preservados pra auditoria.';
COMMENT ON COLUMN tdb_inventory_cycle.status
    IS 'active = em andamento; finished = encerrado com sobreposição aplicada; cancelled = abortado (estado pré-ciclo restaurado).';


-- ---------------------------------------------------------------------------
-- 2) db_branch.sync_frozen_at — trava do sync do Protheus por filial
-- ---------------------------------------------------------------------------
-- Timestamp de quando o sync Protheus foi congelado pra essa filial.
-- NULL = sync rolando normal; NOT NULL = sync não atualiza db_sb8 dessa
-- filial. O service de sync vai consultar esse campo antes de aplicar
-- cada batch de SB8 e pular filiais congeladas.
--
-- Mantido na db_branch (não em tdb_inventory_cycle) porque:
--   - O sync não precisa saber do CICLO; só precisa saber se está congelado
--   - Permite congelar/descongelar manualmente em emergência sem mexer no ciclo
ALTER TABLE db_branch
    ADD COLUMN sync_frozen_at TIMESTAMPTZ;

COMMENT ON COLUMN db_branch.sync_frozen_at
    IS 'Timestamp em que o sync do SB8 foi congelado pra essa filial (ciclo de inventário ativo). NULL = sync rodando normal.';


-- ---------------------------------------------------------------------------
-- 3) Tabelas de histórico (archive)
-- ---------------------------------------------------------------------------
-- Clones estruturais das tabelas operacionais, com 2 colunas extras:
--   cycle_id      → ciclo a que pertencia (quando foi arquivada)
--   archived_at   → momento do arquivamento
--
-- Deliberadamente sem FKs apontando pras tabelas operacionais:
--   - Permite apagar linhas das operacionais sem quebrar o histórico
--   - Mantém integridade histórica mesmo que tdb_inventory_count seja
--     limpa/reestruturada no futuro
--   - FKs internas (count_archive → count_item_archive via archived_count_id)
--     ficam entre as próprias archives pra preservar as relações originais
-- ---------------------------------------------------------------------------

-- 3a) tdb_inventory_count_archive — sessões de contagem arquivadas
CREATE TABLE tdb_inventory_count_archive (
    id                 BIGSERIAL     PRIMARY KEY,

    -- Metadados do arquivamento
    cycle_id           BIGINT        NOT NULL REFERENCES tdb_inventory_cycle(id) ON DELETE RESTRICT,
    archived_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    original_count_id  BIGINT        NOT NULL,   -- id na tdb_inventory_count antes de mover

    -- Snapshot do schema de tdb_inventory_count
    street_id          BIGINT        NOT NULL,   -- sem FK — faixa pode ser removida
    user_id            BIGINT,                    -- sem FK — usuário pode ser removido
    count_number       SMALLINT      NOT NULL,
    status             VARCHAR(20)   NOT NULL,
    started_at         TIMESTAMPTZ   NOT NULL,
    finalized_at       TIMESTAMPTZ
);

CREATE INDEX idx_count_arch_cycle    ON tdb_inventory_count_archive(cycle_id);
CREATE INDEX idx_count_arch_street   ON tdb_inventory_count_archive(street_id);
CREATE INDEX idx_count_arch_original ON tdb_inventory_count_archive(original_count_id);

COMMENT ON TABLE tdb_inventory_count_archive
    IS 'Sessões de contagem arquivadas na abertura de ciclos. Sem FK na tdb_inventory_count original — histórico imutável.';


-- 3b) tdb_inventory_count_item_archive — itens das sessões arquivadas
CREATE TABLE tdb_inventory_count_item_archive (
    id                      BIGSERIAL      PRIMARY KEY,

    -- Metadados do arquivamento
    cycle_id                BIGINT         NOT NULL REFERENCES tdb_inventory_cycle(id) ON DELETE RESTRICT,
    archived_at             TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    original_item_id        BIGINT         NOT NULL,

    -- Liga com a sessão arquivada correspondente (FK dentro das archives)
    archive_count_id        BIGINT         NOT NULL
                              REFERENCES tdb_inventory_count_archive(id) ON DELETE CASCADE,

    -- Snapshot do schema de tdb_inventory_count_item
    product                 VARCHAR(15)    NOT NULL,
    batch                   VARCHAR(20)    NOT NULL,
    quantity                NUMERIC(16, 4) NOT NULL,
    batch_id                BIGINT,                 -- sem FK
    without_label           BOOLEAN        NOT NULL DEFAULT FALSE,
    from_sb8                BOOLEAN        NOT NULL DEFAULT FALSE,
    sb8_saldo_snapshot      NUMERIC(16, 4),         -- adicionado em 006, incluído aqui
    created_at              TIMESTAMPTZ    NOT NULL
);

CREATE INDEX idx_item_arch_cycle           ON tdb_inventory_count_item_archive(cycle_id);
CREATE INDEX idx_item_arch_archive_count   ON tdb_inventory_count_item_archive(archive_count_id);
CREATE INDEX idx_item_arch_batch           ON tdb_inventory_count_item_archive(product, batch);

COMMENT ON TABLE tdb_inventory_count_item_archive
    IS 'Itens (lotes contados) arquivados na abertura de ciclos. archive_count_id liga com tdb_inventory_count_archive.';


-- 3c) tdb_inventory_conference_archive — resoluções de conferência arquivadas
-- Inclui conferências APLICADAS (histórico final) E PENDENTES não-aplicadas
-- (trabalho em andamento que foi descartado ao abrir novo ciclo — fica no
-- histórico pra auditoria em caso de contestação).
CREATE TABLE tdb_inventory_conference_archive (
    id                       BIGSERIAL      PRIMARY KEY,

    -- Metadados do arquivamento
    cycle_id                 BIGINT         NOT NULL REFERENCES tdb_inventory_cycle(id) ON DELETE RESTRICT,
    archived_at              TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    original_conference_id   BIGINT         NOT NULL,

    -- Snapshot do schema de tdb_inventory_conference
    street_id                BIGINT         NOT NULL,   -- sem FK
    product                  VARCHAR(15)    NOT NULL,
    batch                    VARCHAR(20)    NOT NULL,
    batch_id                 BIGINT,
    quantity_c1              NUMERIC(16, 4),
    quantity_c2              NUMERIC(16, 4),
    quantity_c3              NUMERIC(16, 4),
    final_quantity           NUMERIC(16, 4) NOT NULL,
    divergence_type          VARCHAR(20)    NOT NULL,
    without_label            BOOLEAN        NOT NULL DEFAULT FALSE,
    sb8_saldo_snapshot       NUMERIC(16, 4),           -- incluído aqui também

    conferred_by             BIGINT,                    -- sem FK
    conferred_at             TIMESTAMPTZ    NOT NULL,

    applied_at               TIMESTAMPTZ,              -- NULL = era pendente quando arquivada
    applied_by               BIGINT                    -- sem FK
);

CREATE INDEX idx_conf_arch_cycle         ON tdb_inventory_conference_archive(cycle_id);
CREATE INDEX idx_conf_arch_street        ON tdb_inventory_conference_archive(street_id);
CREATE INDEX idx_conf_arch_was_pending   ON tdb_inventory_conference_archive(cycle_id)
    WHERE applied_at IS NULL;

COMMENT ON TABLE tdb_inventory_conference_archive
    IS 'Conferências arquivadas na abertura de ciclos. Inclui tanto aplicadas (histórico final) quanto pendentes descartadas.';


COMMIT;

-- ============================================================================
-- Fim da migração 020.
--
-- Checagem rápida pós-execução (opcional):
--   SELECT COUNT(*) FROM tdb_inventory_cycle;                      -- deve ser 0
--   SELECT COUNT(*) FROM tdb_inventory_count_archive;              -- deve ser 0
--   SELECT COUNT(*) FROM tdb_inventory_count_item_archive;         -- deve ser 0
--   SELECT COUNT(*) FROM tdb_inventory_conference_archive;         -- deve ser 0
--   SELECT column_name FROM information_schema.columns
--     WHERE table_name = 'db_branch' AND column_name = 'sync_frozen_at';
--     -- deve retornar 1 linha
-- ============================================================================
