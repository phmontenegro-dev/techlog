-- ============================================================================
-- 010_gerencial.sql
--
-- Suporte à aba Gerencial (Indicadores, Ocupação, Auditoria):
--   1. db_street.zone — agrupamento opcional dentro de uma filial/armazém
--      (ex: "Zona A", "Picking", "Pulmão"). Livre-texto, sem cadastro à
--      parte — simplicidade em vez de rigidez.
--   2. Views de estoque atual — derivadas do db_movement_log (fonte única
--      de verdade de tudo que já aconteceu). Pega, por lote, o evento mais
--      recente; se esse evento deixou o lote numa faixa (endereçamento,
--      recebimento, movimentação ou inventário), ele "está" lá. Se o
--      evento mais recente foi separação ou expedição, o lote saiu do
--      armazém e não conta mais como estoque posicionado.
--   3. db_audit_log — trilha de criação/alteração/exclusão nos cadastros
--      (filiais, faixas, máquinas, caminhões, lotes, usuários).
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Zona da faixa
-- ---------------------------------------------------------------------------
ALTER TABLE db_street ADD COLUMN IF NOT EXISTS zone VARCHAR(60);

COMMENT ON COLUMN db_street.zone IS
    'Agrupamento livre dentro da filial — "Zona A", "Picking", "Pulmão" etc. Opcional, só pra exibição/relatório.';

-- ---------------------------------------------------------------------------
-- 2) Views de estoque atual
-- ---------------------------------------------------------------------------

-- Último evento de cada lote (qualquer tipo de movimento)
CREATE OR REPLACE VIEW v_latest_movement AS
SELECT DISTINCT ON (m.batch_id)
       m.batch_id, m.product, m.batch, m.branch_id, m.mov_type,
       m.street_destination_id, m.user_id, m.created_at AS moved_at
  FROM db_movement_log m
 WHERE m.batch_id IS NOT NULL
 ORDER BY m.batch_id, m.created_at DESC;

-- Só os lotes cujo último evento os deixou POSICIONADOS numa faixa —
-- exclui os que saíram (última ação foi separação pra máquina ou
-- expedição pra caminhão, que zeram street_destination_id).
CREATE OR REPLACE VIEW v_current_stock AS
SELECT * FROM v_latest_movement
 WHERE street_destination_id IS NOT NULL;

COMMENT ON VIEW v_current_stock IS
    'Posição atual de cada lote em estoque, derivada do último evento em db_movement_log. Fonte única pros indicadores gerenciais e pela tela de ocupação.';

-- ---------------------------------------------------------------------------
-- 3) Log de auditoria — CRUD dos cadastros
-- ---------------------------------------------------------------------------
CREATE TABLE db_audit_log (
    id            BIGSERIAL     PRIMARY KEY,
    user_id       BIGINT        REFERENCES db_user(id) ON DELETE SET NULL,
    action        VARCHAR(20)   NOT NULL CHECK (action IN ('CRIACAO', 'ALTERACAO', 'EXCLUSAO')),
    entity_type   VARCHAR(30)   NOT NULL,   -- 'Filiais' | 'Faixas' | 'Máquinas' | 'Caminhões' | 'Lotes' | 'Usuários'
    entity_id     BIGINT        NOT NULL,
    entity_label  VARCHAR(200),             -- nome/código legível no momento da ação
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_created   ON db_audit_log(created_at DESC);
CREATE INDEX idx_audit_entity    ON db_audit_log(entity_type);
CREATE INDEX idx_audit_action    ON db_audit_log(action);

COMMENT ON TABLE db_audit_log IS
    'Trilha de auditoria dos cadastros — quem criou/alterou/excluiu o quê e quando. Melhor esforço: se o log falhar, a operação principal não é revertida.';

COMMIT;
