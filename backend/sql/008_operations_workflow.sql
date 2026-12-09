-- ============================================================================
-- 008_operations_workflow.sql
--
-- Suporte às 4 operações do log central (fora do inventário):
--   ENDERECAMENTO (produção) | RECEBIMENTO (entrada de carga) |
--   MOVIMENTACAO | SEPARACAO | EXPEDICAO
--
-- Cada operação vira uma "sessão" com o mesmo padrão do inventário:
--   START → adiciona itens (lote+quantidade, com lookup SB8) → FINALIZE
--
-- FINALIZE persiste em db_movement_log + tdb_<tipo> específico, em UMA
-- transação. Se falhar, ROLLBACK.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Adiciona op_doc a tdb_separation — o fluxograma mostra que separação
--    termina informando "OP" (Ordem de Produção). O schema atual não tinha.
-- ---------------------------------------------------------------------------
ALTER TABLE tdb_separation
    ADD COLUMN IF NOT EXISTS op_doc VARCHAR(30);

COMMENT ON COLUMN tdb_separation.op_doc IS
    'Ordem de Produção — informada no final da operação de separação.';

-- ---------------------------------------------------------------------------
-- 2) tdb_operation_draft — sessão de operação em andamento
-- ---------------------------------------------------------------------------
-- Uma linha aqui = "usuário X está no meio da operação Y agora".
-- Campos são nulos até o momento certo do fluxo (start pede uns, finalize
-- pede outros). Validação de "todos os campos necessários preenchidos" é
-- feita no controller no momento do finalize.
--
-- EXCLUDE constraint garante que UM usuário não pode ter DUAS sessões
-- in_progress do MESMO tipo. Pode ter uma de MOVIMENTACAO e uma de
-- SEPARACAO ao mesmo tempo (fluxos independentes), mas não duas de
-- MOVIMENTACAO (evita confusão).
-- ---------------------------------------------------------------------------
CREATE TABLE tdb_operation_draft (
    id                    BIGSERIAL       PRIMARY KEY,

    operation_type        mov_type_enum   NOT NULL
        CHECK (operation_type IN ('ENDERECAMENTO', 'RECEBIMENTO',
                                   'MOVIMENTACAO', 'SEPARACAO', 'EXPEDICAO')),

    user_id               BIGINT          NOT NULL REFERENCES db_user(id)   ON DELETE RESTRICT,
    branch_id             BIGINT          NOT NULL REFERENCES db_branch(id) ON DELETE RESTRICT,

    -- Contexto (preenchido de acordo com operation_type — algumas colunas
    -- ficam sempre nulas por design). Validação do quê é obrigatório fica
    -- no controller no momento do finalize.
    machine_id            BIGINT          REFERENCES db_machine(id) ON DELETE SET NULL,
    truck_id              BIGINT          REFERENCES db_truck(id)   ON DELETE SET NULL,
    street_origin_id      BIGINT          REFERENCES db_street(id)  ON DELETE SET NULL,
    street_destination_id BIGINT          REFERENCES db_street(id)  ON DELETE SET NULL,
    op_doc                VARCHAR(30),                        -- Ordem de Produção
    nf_doc                VARCHAR(30),                        -- Nota Fiscal

    status                VARCHAR(20)     NOT NULL DEFAULT 'in_progress'
        CHECK (status IN ('in_progress', 'finalized', 'discarded')),
    started_at            TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
    finalized_at          TIMESTAMPTZ,

    -- Só UMA sessão in_progress por (usuário, tipo) em qualquer momento
    CONSTRAINT uq_user_op_in_progress
        EXCLUDE USING gist (user_id WITH =, operation_type WITH =)
        WHERE (status = 'in_progress')
);

CREATE INDEX idx_op_draft_user       ON tdb_operation_draft(user_id, status);
CREATE INDEX idx_op_draft_branch     ON tdb_operation_draft(branch_id);
CREATE INDEX idx_op_draft_type       ON tdb_operation_draft(operation_type, status);

COMMENT ON TABLE tdb_operation_draft IS
    'Sessão de operação em andamento (endereçamento, movimentação, separação, expedição). Materializada em db_movement_log e tdb_* correspondente quando finalizada.';


-- ---------------------------------------------------------------------------
-- 3) tdb_operation_draft_item — itens da sessão
-- ---------------------------------------------------------------------------
CREATE TABLE tdb_operation_draft_item (
    id                  BIGSERIAL       PRIMARY KEY,
    draft_id            BIGINT          NOT NULL REFERENCES tdb_operation_draft(id) ON DELETE CASCADE,

    product             VARCHAR(15)     NOT NULL,
    batch               VARCHAR(20)     NOT NULL,
    quantity            NUMERIC(16, 4)  NOT NULL CHECK (quantity > 0),

    batch_id            BIGINT          REFERENCES db_batch(id) ON DELETE SET NULL,
    from_sb8            BOOLEAN         NOT NULL DEFAULT FALSE,
    sb8_saldo_snapshot  NUMERIC(16, 4),

    created_at          TIMESTAMPTZ     NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_draft_item UNIQUE (draft_id, product, batch)
);

CREATE INDEX idx_op_item_draft ON tdb_operation_draft_item(draft_id);

COMMENT ON COLUMN tdb_operation_draft_item.sb8_saldo_snapshot IS
    'Saldo Protheus congelado no momento em que o lote foi adicionado (mesmo pattern do inventário). Serve pra rastreabilidade e comparação.';


COMMIT;
