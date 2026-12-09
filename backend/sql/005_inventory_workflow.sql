-- ============================================================================
-- 005_inventory_workflow.sql
--
-- Tabelas do workflow de inventário (contagem em rounds + conferência).
--
--   tdb_inventory_count       — sessão de contagem (C1/C2/C3 por faixa)
--   tdb_inventory_count_item  — itens dentro de uma sessão
--   tdb_inventory_conference  — decisão final por (faixa, produto, lote)
--
-- A tabela db_inventory (que já existe) continua sendo a "foto de posição"
-- oficial e só é escrita pelo APLICAR — não é usada no draft de contagem.
-- ============================================================================
--   psql -h $DB_HOST -U postgres -d db_techlog -f 005_inventory_workflow.sql
-- ============================================================================

BEGIN;

-- Extensão para a EXCLUDE constraint com "WITH ="
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------------------
-- 1) tdb_inventory_count — sessão de contagem
-- ---------------------------------------------------------------------------
-- Uma sessão = um operador contando UMA faixa numa das rodadas (1ª, 2ª, 3ª).
-- Status:
--   in_progress — operador está contando, adiciona itens ao vivo
--   finalized   — operador clicou "finalizar", virou registro imutável
--   discarded   — sessão descartada (redo, cancelado, erro)
--
-- Constraint EXCLUDE garante que só existe UMA sessão FINALIZED por
-- (street, count_number). Múltiplas discarded/in_progress são OK — permite
-- refazer se a primeira deu problema.
-- ---------------------------------------------------------------------------
CREATE TABLE tdb_inventory_count (
    id             BIGSERIAL     PRIMARY KEY,
    street_id      BIGINT        NOT NULL REFERENCES db_street(id) ON DELETE RESTRICT,
    user_id        BIGINT        NOT NULL REFERENCES db_user(id)   ON DELETE RESTRICT,
    count_number   SMALLINT      NOT NULL
                     CHECK (count_number BETWEEN 1 AND 3),
    status         VARCHAR(20)   NOT NULL DEFAULT 'in_progress'
                     CHECK (status IN ('in_progress', 'finalized', 'discarded')),
    started_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    finalized_at   TIMESTAMPTZ,

    CONSTRAINT uq_one_finalized_per_count
        EXCLUDE USING gist (street_id WITH =, count_number WITH =)
        WHERE (status = 'finalized')
);

CREATE INDEX idx_inv_count_street ON tdb_inventory_count(street_id);
CREATE INDEX idx_inv_count_status ON tdb_inventory_count(status);
CREATE INDEX idx_inv_count_user   ON tdb_inventory_count(user_id);

COMMENT ON TABLE tdb_inventory_count IS
    'Sessão de contagem de inventário (LEITURA). Uma sessão = uma rodada (C1/C2/C3) por operador em uma faixa.';


-- ---------------------------------------------------------------------------
-- 2) tdb_inventory_count_item — itens contados dentro de uma sessão
-- ---------------------------------------------------------------------------
-- Cada item = 1 lote contado, com quantidade.
--
-- Fluxo do formulário:
--   - Etiqueta OK, lote existe em db_batch  →  batch_id preenchido, without_label=false
--   - Etiqueta OK, lote existe só em SB8    →  batch_id nulo (a gente cria em db_batch
--                                                depois no APLICAR), without_label=false,
--                                                from_sb8=true
--   - Etiqueta OK, lote não existe          →  operador digita produto+lote,
--                                                without_label=false, from_sb8=false
--   - Sem etiqueta                          →  product='SEM_ETIQ', batch auto-gerado,
--                                                without_label=true
--
-- UNIQUE (count_id, product, batch) impede o operador bipar o mesmo lote 2x.
-- ---------------------------------------------------------------------------
CREATE TABLE tdb_inventory_count_item (
    id             BIGSERIAL      PRIMARY KEY,
    count_id       BIGINT         NOT NULL REFERENCES tdb_inventory_count(id) ON DELETE CASCADE,
    product        VARCHAR(15)    NOT NULL,
    batch          VARCHAR(20)    NOT NULL,
    quantity       NUMERIC(16, 4) NOT NULL CHECK (quantity > 0),
    batch_id       BIGINT         REFERENCES db_batch(id) ON DELETE SET NULL,
    without_label  BOOLEAN        NOT NULL DEFAULT FALSE,
    from_sb8       BOOLEAN        NOT NULL DEFAULT FALSE,
    created_at     TIMESTAMPTZ    NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_item_per_count UNIQUE (count_id, product, batch)
);

CREATE INDEX idx_inv_item_count ON tdb_inventory_count_item(count_id);
CREATE INDEX idx_inv_item_batch ON tdb_inventory_count_item(product, batch);

COMMENT ON COLUMN tdb_inventory_count_item.without_label IS
    'true = lote sem etiqueta, product/batch auto-gerados pelo sistema';
COMMENT ON COLUMN tdb_inventory_count_item.from_sb8 IS
    'true = lote não existia em db_batch, foi puxado do espelho SB8 pra criar posterior';


-- ---------------------------------------------------------------------------
-- 3) tdb_inventory_conference — decisão final por (faixa, produto, lote)
-- ---------------------------------------------------------------------------
-- Uma linha aqui = "para esta faixa, o lote X do produto Y foi conferido
-- com quantidade final Z". Se C1 e C2 batem sozinhos, cria com
-- divergence_type='none'. Se precisou C3, 'resolved_c3'. Se precisou admin
-- escolher manualmente, 'manual'.
--
-- applied_at NULL enquanto o APLICAR não rodou. Depois de aplicado, fica
-- gravada como histórico e não é apagada.
-- ---------------------------------------------------------------------------
CREATE TABLE tdb_inventory_conference (
    id                BIGSERIAL      PRIMARY KEY,
    street_id         BIGINT         NOT NULL REFERENCES db_street(id) ON DELETE RESTRICT,
    product           VARCHAR(15)    NOT NULL,
    batch             VARCHAR(20)    NOT NULL,
    batch_id          BIGINT         REFERENCES db_batch(id) ON DELETE SET NULL,

    quantity_c1       NUMERIC(16, 4),
    quantity_c2       NUMERIC(16, 4),
    quantity_c3       NUMERIC(16, 4),
    final_quantity    NUMERIC(16, 4) NOT NULL CHECK (final_quantity >= 0),

    divergence_type   VARCHAR(20)    NOT NULL DEFAULT 'none'
                        CHECK (divergence_type IN ('none', 'resolved_c3', 'manual')),
    without_label     BOOLEAN        NOT NULL DEFAULT FALSE,

    conferred_by      BIGINT         NOT NULL REFERENCES db_user(id) ON DELETE RESTRICT,
    conferred_at      TIMESTAMPTZ    NOT NULL DEFAULT NOW(),

    applied_at        TIMESTAMPTZ,
    applied_by        BIGINT         REFERENCES db_user(id) ON DELETE SET NULL,

    CONSTRAINT uq_conference_per_batch UNIQUE (street_id, product, batch)
);

CREATE INDEX idx_conf_street       ON tdb_inventory_conference(street_id);
CREATE INDEX idx_conf_pending      ON tdb_inventory_conference(street_id) WHERE applied_at IS NULL;
CREATE INDEX idx_conf_divergent    ON tdb_inventory_conference(divergence_type)
    WHERE divergence_type != 'none';


-- ---------------------------------------------------------------------------
-- 4) VIEW: v_inventory_progress — indicador por faixa
-- ---------------------------------------------------------------------------
-- Uma linha por faixa ativa com o estado geral do inventário nela:
--   - counts_finalized: quantas rodadas finalizadas (0, 1, 2, ou 3)
--   - has_in_progress:  true se tem sessão in_progress agora
--   - conference_state: 'none' | 'pending' | 'complete'  (visão da conferência)
--   - apply_state:      'none' | 'partial' | 'complete'
--   - last_activity_at: timestamp mais recente de qualquer atividade
-- Frontend usa isso pra pintar semáforo por faixa.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_inventory_progress AS
WITH counts AS (
    SELECT
        street_id,
        SUM(CASE WHEN count_number = 1 AND status = 'finalized' THEN 1 ELSE 0 END) AS c1_done,
        SUM(CASE WHEN count_number = 2 AND status = 'finalized' THEN 1 ELSE 0 END) AS c2_done,
        SUM(CASE WHEN count_number = 3 AND status = 'finalized' THEN 1 ELSE 0 END) AS c3_done,
        SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END)                    AS in_progress,
        MAX(finalized_at)                                                          AS last_finalized_at,
        MAX(started_at)                                                            AS last_started_at
    FROM tdb_inventory_count
    GROUP BY street_id
),
conferences AS (
    SELECT
        street_id,
        COUNT(*)                                          AS total_rows,
        COUNT(*) FILTER (WHERE applied_at IS NULL)        AS pending_apply,
        COUNT(*) FILTER (WHERE applied_at IS NOT NULL)    AS applied_rows,
        COUNT(*) FILTER (WHERE divergence_type != 'none') AS divergent_rows,
        MAX(conferred_at)                                 AS last_conferred_at,
        MAX(applied_at)                                   AS last_applied_at
    FROM tdb_inventory_conference
    GROUP BY street_id
)
SELECT
    s.id                            AS street_id,
    s.street_name,
    s.branch_id,
    b.branch_code,
    b.branch_name,

    COALESCE(c.c1_done, 0)          AS count_1_done,
    COALESCE(c.c2_done, 0)          AS count_2_done,
    COALESCE(c.c3_done, 0)          AS count_3_done,
    (COALESCE(c.c1_done,0) + COALESCE(c.c2_done,0) + COALESCE(c.c3_done,0)) AS total_counts_finalized,
    COALESCE(c.in_progress, 0)      AS in_progress_sessions,
    COALESCE(c.in_progress, 0) > 0  AS has_in_progress,

    CASE
        WHEN cf.total_rows IS NULL                    THEN 'none'
        WHEN cf.pending_apply > 0                     THEN 'pending'
        ELSE                                               'complete'
    END                             AS conference_state,

    CASE
        WHEN cf.applied_rows IS NULL OR cf.applied_rows = 0 THEN 'none'
        WHEN cf.pending_apply > 0                           THEN 'partial'
        ELSE                                                     'complete'
    END                             AS apply_state,

    COALESCE(cf.divergent_rows, 0)  AS divergent_rows,

    GREATEST(
        c.last_finalized_at,
        c.last_started_at,
        cf.last_conferred_at,
        cf.last_applied_at
    )                               AS last_activity_at

FROM db_street s
JOIN db_branch b ON b.id = s.branch_id
LEFT JOIN counts      c  ON c.street_id  = s.id
LEFT JOIN conferences cf ON cf.street_id = s.id
WHERE s.active = TRUE;

COMMENT ON VIEW v_inventory_progress IS
    'Estado agregado do inventário por faixa. Usado pelo indicador de progresso.';


COMMIT;
