-- ============================================================================
-- 013b_migration_apply.sql (versão pgAdmin/DBeaver)
--
-- APLICA a conversão de UM nos dados antigos (pré Etapa 1). Só rode depois
-- que 013a_migration_preview.sql confirmou os números.
--
-- REGRAS:
--   - Cutoff = 2026-08-19 16:29:00 (momento em que a Etapa 1 subiu)
--   - Só produtos com UM = 'TN' são afetados
--   - Itens de contagem/operação: quantity /= 1000
--   - Conferência: quantity_c1, quantity_c2, quantity_c3, final_quantity /= 1000
--   - Conferência: sb8_saldo_snapshot *= 1000 (corrige "dividido²" antigo)
--
-- IMPORTANTE:
--   1. Faça pg_dump ANTES.
--   2. Rode este arquivo INTEIRO de uma vez (Execute -> Execute script,
--      não linha por linha). O BEGIN/COMMIT precisam estar juntos.
--   3. No pgAdmin, se você usa "Query Tool", ele já roda tudo em uma
--      transação — mas o BEGIN explícito garante isso em qualquer cliente.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1) tdb_inventory_count_item — quantity /= 1000 pros TN antigos
-- ----------------------------------------------------------------------------
UPDATE tdb_inventory_count_item i
   SET quantity = ROUND(i.quantity / 1000, 4)
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00'
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product
           AND b8_lotectl = i.batch
           AND unit = 'TN'
   );

-- ----------------------------------------------------------------------------
-- 2) tdb_inventory_conference — quantidades /= 1000 pros TN antigos
-- ----------------------------------------------------------------------------
UPDATE tdb_inventory_conference c
   SET quantity_c1     = CASE WHEN c.quantity_c1     IS NOT NULL THEN ROUND(c.quantity_c1     / 1000, 4) END,
       quantity_c2     = CASE WHEN c.quantity_c2     IS NOT NULL THEN ROUND(c.quantity_c2     / 1000, 4) END,
       quantity_c3     = CASE WHEN c.quantity_c3     IS NOT NULL THEN ROUND(c.quantity_c3     / 1000, 4) END,
       final_quantity  = CASE WHEN c.final_quantity  IS NOT NULL THEN ROUND(c.final_quantity  / 1000, 4) END
 WHERE c.conferred_at < TIMESTAMP '2026-08-19 16:29:00'
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = c.product
           AND b8_lotectl = c.batch
           AND unit = 'TN'
   );

-- ----------------------------------------------------------------------------
-- 3) tdb_inventory_conference — sb8_saldo_snapshot *= 1000 (corrige "dividido²")
-- ----------------------------------------------------------------------------
UPDATE tdb_inventory_conference c
   SET sb8_saldo_snapshot = ROUND(c.sb8_saldo_snapshot * 1000, 4)
 WHERE c.conferred_at < TIMESTAMP '2026-08-19 16:29:00'
   AND c.sb8_saldo_snapshot IS NOT NULL
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = c.product
           AND b8_lotectl = c.batch
           AND unit = 'TN'
   );

-- ----------------------------------------------------------------------------
-- 4) tdb_operation_draft_item — quantity /= 1000 pros TN antigos
-- ----------------------------------------------------------------------------
UPDATE tdb_operation_draft_item i
   SET quantity = ROUND(i.quantity / 1000, 4)
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00'
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product
           AND b8_lotectl = i.batch
           AND unit = 'TN'
   );

-- ----------------------------------------------------------------------------
-- 5) tdb_operation_draft_item — sb8_saldo_snapshot *= 1000
-- ----------------------------------------------------------------------------
UPDATE tdb_operation_draft_item i
   SET sb8_saldo_snapshot = ROUND(i.sb8_saldo_snapshot * 1000, 4)
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00'
   AND i.sb8_saldo_snapshot IS NOT NULL
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product
           AND b8_lotectl = i.batch
           AND unit = 'TN'
   );

-- ============================================================================
-- Sanity — confira as amostras abaixo ANTES de dar COMMIT
-- ============================================================================

-- Amostra de contagens TN após migração — quantity e snapshot devem estar
-- na mesma escala (decimais < 10 tipicamente)
SELECT i.id, i.product, i.batch, i.quantity, i.sb8_saldo_snapshot
  FROM tdb_inventory_count_item i
  JOIN db_sb8 sb8 ON sb8.b8_produto = i.product
                 AND sb8.b8_lotectl = i.batch
                 AND sb8.unit = 'TN'
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00'
 ORDER BY i.id
 LIMIT 5;

-- Amostra de conferências TN aplicadas após migração
SELECT c.id, c.product, c.batch,
       c.final_quantity,
       c.sb8_saldo_snapshot,
       (c.final_quantity - COALESCE(c.sb8_saldo_snapshot, 0)) AS diferenca
  FROM tdb_inventory_conference c
  JOIN db_sb8 sb8 ON sb8.b8_produto = c.product
                 AND sb8.b8_lotectl = c.batch
                 AND sb8.unit = 'TN'
 WHERE c.conferred_at < TIMESTAMP '2026-08-19 16:29:00'
   AND c.applied_at IS NOT NULL
 ORDER BY c.id
 LIMIT 5;

-- ============================================================================
-- >>> STOP <<<
--
-- CONFIRA AS DUAS AMOSTRAS ACIMA.
--
-- Se os valores fazem sentido (números tipo 0.8720, e não 872 nem 0.0009),
-- rode AGORA em uma query SEPARADA:
--
--    COMMIT;
--
-- Se algo estiver estranho, rode:
--
--    ROLLBACK;
--
-- ATÉ VOCÊ RODAR UM DOS DOIS, A TRANSAÇÃO ESTÁ ABERTA E OS UPDATES NÃO
-- FORAM PERSISTIDOS.
-- ============================================================================
