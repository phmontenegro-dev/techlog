-- ============================================================================
-- 013a_migration_preview.sql (versão pgAdmin/DBeaver/qualquer cliente)
--
-- APENAS LEITURA. Mostra quantas linhas seriam afetadas pela migração da
-- Etapa 2 (conversão de UM). NÃO altera dado nenhum.
--
-- Cutoff: 2026-08-19 16:29:00 (momento em que a Etapa 1 subiu)
-- ============================================================================


-- ============================================================================
-- 1) tdb_inventory_count_item — quantos itens vão ser afetados
-- ============================================================================
SELECT
    'tdb_inventory_count_item' AS tabela,
    COUNT(*) AS total_antigos,
    COUNT(*) FILTER (WHERE sb8.unit = 'TN')                                AS um_tn_afetados,
    COUNT(*) FILTER (WHERE sb8.unit IS NOT NULL AND sb8.unit <> 'TN')      AS um_outros_intactos,
    COUNT(*) FILTER (WHERE sb8.unit IS NULL)                               AS sem_um_intactos
  FROM tdb_inventory_count_item i
  LEFT JOIN LATERAL (
    SELECT unit FROM db_sb8
     WHERE b8_produto = i.product AND b8_lotectl = i.batch
     LIMIT 1
  ) sb8 ON TRUE
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00';


-- ============================================================================
-- 2) Amostra de 5 itens TN antigos — mostra antes/depois
-- ============================================================================
SELECT i.id,
       i.product,
       i.batch,
       i.quantity                            AS antes,
       ROUND(i.quantity / 1000, 4)           AS depois,
       i.sb8_saldo_snapshot                  AS snapshot_antes,
       ROUND(i.sb8_saldo_snapshot * 1000, 4) AS snapshot_depois
  FROM tdb_inventory_count_item i
  JOIN LATERAL (
    SELECT unit FROM db_sb8
     WHERE b8_produto = i.product AND b8_lotectl = i.batch AND unit = 'TN'
     LIMIT 1
  ) sb8 ON TRUE
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00'
 ORDER BY i.id
 LIMIT 5;


-- ============================================================================
-- 3) tdb_inventory_conference — quantos vão ser afetados
-- ============================================================================
SELECT
    'tdb_inventory_conference' AS tabela,
    COUNT(*) AS total_antigos,
    COUNT(*) FILTER (WHERE sb8.unit = 'TN')                              AS um_tn_afetados,
    COUNT(*) FILTER (WHERE applied_at IS NOT NULL AND sb8.unit = 'TN')   AS um_tn_aplicadas,
    COUNT(*) FILTER (WHERE sb8.unit IS NOT NULL AND sb8.unit <> 'TN')    AS um_outros_intactos,
    COUNT(*) FILTER (WHERE sb8.unit IS NULL)                             AS sem_um_intactos
  FROM tdb_inventory_conference c
  LEFT JOIN LATERAL (
    SELECT unit FROM db_sb8
     WHERE b8_produto = c.product AND b8_lotectl = c.batch
     LIMIT 1
  ) sb8 ON TRUE
 WHERE c.conferred_at < TIMESTAMP '2026-08-19 16:29:00';


-- ============================================================================
-- 4) Amostra de 5 conferências TN antigas
-- ============================================================================
SELECT c.id,
       c.product,
       c.batch,
       c.final_quantity                            AS final_antes,
       ROUND(c.final_quantity / 1000, 4)           AS final_depois,
       c.quantity_c1                               AS c1_antes,
       ROUND(c.quantity_c1 / 1000, 4)              AS c1_depois,
       c.sb8_saldo_snapshot                        AS snap_antes,
       ROUND(c.sb8_saldo_snapshot * 1000, 4)       AS snap_depois,
       (c.applied_at IS NOT NULL)                  AS foi_aplicada
  FROM tdb_inventory_conference c
  JOIN LATERAL (
    SELECT unit FROM db_sb8
     WHERE b8_produto = c.product AND b8_lotectl = c.batch AND unit = 'TN'
     LIMIT 1
  ) sb8 ON TRUE
 WHERE c.conferred_at < TIMESTAMP '2026-08-19 16:29:00'
 ORDER BY c.id
 LIMIT 5;


-- ============================================================================
-- 5) tdb_operation_draft_item — quantos vão ser afetados
-- ============================================================================
SELECT
    'tdb_operation_draft_item' AS tabela,
    COUNT(*) AS total_antigos,
    COUNT(*) FILTER (WHERE sb8.unit = 'TN')                              AS um_tn_afetados,
    COUNT(*) FILTER (WHERE sb8.unit IS NOT NULL AND sb8.unit <> 'TN')    AS um_outros_intactos,
    COUNT(*) FILTER (WHERE sb8.unit IS NULL)                             AS sem_um_intactos
  FROM tdb_operation_draft_item i
  LEFT JOIN LATERAL (
    SELECT unit FROM db_sb8
     WHERE b8_produto = i.product AND b8_lotectl = i.batch
     LIMIT 1
  ) sb8 ON TRUE
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00';


-- ============================================================================
-- 6) Sanity: itens PÓS-cutoff (não serão tocados)
-- ============================================================================
SELECT 'tdb_inventory_count_item' AS tabela,
       COUNT(*) AS pos_cutoff_intactos
  FROM tdb_inventory_count_item
 WHERE created_at >= TIMESTAMP '2026-08-19 16:29:00'
UNION ALL
SELECT 'tdb_inventory_conference',
       COUNT(*)
  FROM tdb_inventory_conference
 WHERE conferred_at >= TIMESTAMP '2026-08-19 16:29:00'
UNION ALL
SELECT 'tdb_operation_draft_item',
       COUNT(*)
  FROM tdb_operation_draft_item
 WHERE created_at >= TIMESTAMP '2026-08-19 16:29:00';
