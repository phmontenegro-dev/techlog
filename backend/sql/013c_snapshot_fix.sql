-- ============================================================================
-- 013c_snapshot_fix.sql
--
-- Correção adicional: multiplica sb8_saldo_snapshot por 1000 para produtos
-- com UM em (FL, M2, PC, LT, ML, UN).
--
-- Motivo: o comportamento antigo (normalizeSb8Quantity) dividia por 1000
-- para qualquer UM ≠ KG. A migração 013b só corrigiu TN. Ficou faltando
-- FL, M2, PC, LT, ML, UN — que também ficaram com snapshot 1000x menor
-- que o valor real do SB8.
--
-- Cutoff = 2026-08-19 16:29:00 (mesmo da 013b — só toca no que foi criado
-- antes da Etapa 1). Dados novos já vêm corretos as-is.
--
-- NÃO mexe em quantidades contadas (final_quantity, quantity_c1/c2/c3,
-- quantity) — essas foram digitadas cru pelo operador em KG. Como FL/M2/
-- PC/LT/ML/UN têm fator 1 na nova regra (não dividem), estão corretas.
--
-- COMO RODAR (psql via cmd/PowerShell):
--   "C:\Program Files\PostgreSQL\XX\bin\psql.exe" -h localhost -U postgres \
--       -d techlog_prod -f 013c_snapshot_fix.sql
--
-- Já contém COMMIT no final.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1) tdb_inventory_conference — snapshot × 1000 pras UMs alvo
-- ----------------------------------------------------------------------------
UPDATE tdb_inventory_conference c
   SET sb8_saldo_snapshot = ROUND(c.sb8_saldo_snapshot * 1000, 4)
 WHERE c.conferred_at < TIMESTAMP '2026-08-19 16:29:00'
   AND c.sb8_saldo_snapshot IS NOT NULL
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = c.product
           AND b8_lotectl = c.batch
           AND unit IN ('FL', 'M2', 'PC', 'LT', 'ML', 'UN')
   );

-- ----------------------------------------------------------------------------
-- 2) tdb_inventory_count_item — snapshot × 1000 pras UMs alvo
-- ----------------------------------------------------------------------------
UPDATE tdb_inventory_count_item i
   SET sb8_saldo_snapshot = ROUND(i.sb8_saldo_snapshot * 1000, 4)
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00'
   AND i.sb8_saldo_snapshot IS NOT NULL
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product
           AND b8_lotectl = i.batch
           AND unit IN ('FL', 'M2', 'PC', 'LT', 'ML', 'UN')
   );

-- ----------------------------------------------------------------------------
-- 3) tdb_operation_draft_item — snapshot × 1000 pras UMs alvo
-- ----------------------------------------------------------------------------
UPDATE tdb_operation_draft_item i
   SET sb8_saldo_snapshot = ROUND(i.sb8_saldo_snapshot * 1000, 4)
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00'
   AND i.sb8_saldo_snapshot IS NOT NULL
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product
           AND b8_lotectl = i.batch
           AND unit IN ('FL', 'M2', 'PC', 'LT', 'ML', 'UN')
   );

-- ----------------------------------------------------------------------------
-- Sanity — mostra amostra após correção pra confirmar
-- ----------------------------------------------------------------------------
SELECT c.id, c.product, c.batch,
       c.final_quantity, c.sb8_saldo_snapshot AS snap_novo,
       sb8.b8_saldo AS saldo_sb8, sb8.unit
  FROM tdb_inventory_conference c
  JOIN db_sb8 sb8 ON sb8.b8_produto = c.product AND sb8.b8_lotectl = c.batch
 WHERE sb8.unit IN ('FL', 'M2', 'PC', 'LT', 'ML', 'UN')
   AND sb8.b8_saldo > 0
   AND c.applied_at IS NOT NULL
 ORDER BY sb8.unit, c.id
 LIMIT 20;

COMMIT;
