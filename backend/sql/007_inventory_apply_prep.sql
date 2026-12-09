-- ============================================================================
-- 007_inventory_apply_prep.sql
--
-- Ajustes de schema pra o APLICAR funcionar direito:
--
--  1. db_movement_log ganha `quantity`. É contextual — pra INVENTARIO é
--     a quantidade contada; pra ENDERECAMENTO é a recebida; e por aí vai.
--
--  2. db_inventory ganha `quantity`. É quanto de um lote está fisicamente
--     naquela faixa. Preenchido pelo APLICAR.
--
--  3. tdb_inventory_conference ganha `sb8_saldo_snapshot`, congelado no
--     momento da confirmação. Torna o relatório Protheus reprodutível —
--     mesmo relatório em qualquer momento devolve os mesmos números.
-- ============================================================================

BEGIN;

ALTER TABLE db_movement_log         ADD COLUMN IF NOT EXISTS quantity NUMERIC(16, 4);
ALTER TABLE db_inventory            ADD COLUMN IF NOT EXISTS quantity NUMERIC(16, 4);
ALTER TABLE tdb_inventory_conference ADD COLUMN IF NOT EXISTS sb8_saldo_snapshot NUMERIC(16, 4);

-- Índice pra o relatório filtrar por período de aplicação com rapidez
CREATE INDEX IF NOT EXISTS idx_conf_applied_at
    ON tdb_inventory_conference(applied_at)
 WHERE applied_at IS NOT NULL;

COMMENT ON COLUMN db_movement_log.quantity IS
    'Quantidade da operação (contextual: contada em INVENTARIO, recebida em ENDERECAMENTO, etc.).';
COMMENT ON COLUMN db_inventory.quantity IS
    'Quantidade do lote naquela faixa no momento do inventário. Atualizada pelo APLICAR.';
COMMENT ON COLUMN tdb_inventory_conference.sb8_saldo_snapshot IS
    'Saldo Protheus congelado no momento da confirmação da conferência.';

COMMIT;
