-- ============================================================================
-- 011_reports.sql
--
-- Estoque atual precisa da quantidade de cada lote, não só sua posição.
-- v_current_stock (migration 010) não trazia isso — recriando com
-- `quantity` incluído. CREATE OR REPLACE VIEW permite adicionar coluna
-- no fim sem quebrar nada que já dependa dela.
-- ============================================================================

BEGIN;

CREATE OR REPLACE VIEW v_latest_movement AS
SELECT DISTINCT ON (m.batch_id)
       m.batch_id, m.product, m.batch, m.branch_id, m.mov_type,
       m.street_destination_id, m.user_id, m.created_at AS moved_at, m.quantity
  FROM db_movement_log m
 WHERE m.batch_id IS NOT NULL
 ORDER BY m.batch_id, m.created_at DESC;

CREATE OR REPLACE VIEW v_current_stock AS
SELECT * FROM v_latest_movement
 WHERE street_destination_id IS NOT NULL;

COMMIT;
