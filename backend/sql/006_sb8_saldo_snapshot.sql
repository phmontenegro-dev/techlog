-- ============================================================================
-- 006_sb8_saldo_snapshot.sql
--
-- Adiciona snapshot do saldo SB8 no momento da bipagem em cada item da
-- contagem. Isso permite:
--   • Relatório Protheus comparar contagem física × saldo Protheus congelado
--   • Reprodutibilidade: mesmo relatório dá mesmo número em qualquer momento
--   • Divergências históricas: se sync roda entre C1 e C2, cada uma tem
--     seu "instantâneo" do que Protheus dizia naquele momento
--
-- NULL quando:
--   • lote não existe em db_sb8 (from_sb8 = false)
--   • sem etiqueta (product = SEM_ETIQ)
-- ============================================================================

BEGIN;

ALTER TABLE tdb_inventory_count_item
    ADD COLUMN IF NOT EXISTS sb8_saldo_snapshot NUMERIC(16, 4);

COMMENT ON COLUMN tdb_inventory_count_item.sb8_saldo_snapshot IS
    'Saldo total em db_sb8 no momento da bipagem (soma de todos os armazéns, ou só do produto informado quando desambiguou). NULL quando lote não estava em SB8.';

-- Índice pra relatórios de divergência serem rápidos
CREATE INDEX IF NOT EXISTS idx_item_divergence
    ON tdb_inventory_count_item ((quantity - sb8_saldo_snapshot))
    WHERE sb8_saldo_snapshot IS NOT NULL;

COMMIT;
