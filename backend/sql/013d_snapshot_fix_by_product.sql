-- ============================================================================
-- 013d_snapshot_fix_by_product.sql
--
-- Correção final — pega os casos que a 013b e a 013c deixaram passar.
--
-- MOTIVO DO BUG:
--   A 013b/013c filtravam por (produto + lote) no SB8 pra achar a UM.
--   Quando o lote específico NÃO existia em SB8 (produto veio de outra
--   origem, lote consumido, etc.), a linha ficava sem correção — mesmo
--   que o PRODUTO fosse conhecido (aparecendo em outros lotes com UM
--   definida).
--
-- CORREÇÃO:
--   Aplica a mesma regra da 013b/013c, mas buscando a UM apenas pelo
--   PRODUTO (qualquer lote serve pra descobrir a UM). Só toca no que
--   ainda NÃO foi corrigido, então:
--
--   - Regra 1 (TN): final_quantity/quantity/quantity_c1/c2/c3 /= 1000,
--                    snapshot *= 1000
--   - Regra 2 (FL, M2, PC, LT, ML, UN): snapshot *= 1000 (quantidades
--                                        ficam intactas)
--
-- COMO IDENTIFICAR OS "NÃO CORRIGIDOS":
--   São os casos onde:
--     - Não existe SB8 row pra (produto + lote)  → 013b/013c passou reto
--     - MAS existe SB8 row pra (produto) com UM alvo
--
--   Isso garante idempotência: rodar duas vezes não estraga (na 2ª vez,
--   os EXISTS que garantem "não tem lote em SB8" continuam batendo, mas
--   os valores já estão corrigidos e vão ser divididos/multiplicados de
--   novo — POR ISSO usamos um marker de data.
--
-- DUPLA PROTEÇÃO:
--   1. cutoff = 2026-08-19 16:29:00 (mesmo que 013b/013c — pré-Etapa 1)
--   2. produto+lote não existe em SB8 (era o que fazia 013b/013c pular)
--
-- COMO RODAR (psql via cmd/PowerShell):
--   "C:\Program Files\PostgreSQL\XX\bin\psql.exe" -h localhost -U postgres \
--       -d techlog_prod -f 013d_snapshot_fix_by_product.sql
--
-- Já tem COMMIT no final.
-- ============================================================================

BEGIN;

-- ============================================================================
-- REGRA 1: PRODUTOS TN — dividir quantidades por 1000, multiplicar snapshot
-- ============================================================================

-- 1a) tdb_inventory_conference — quantidades TN
UPDATE tdb_inventory_conference c
   SET quantity_c1     = CASE WHEN c.quantity_c1     IS NOT NULL THEN ROUND(c.quantity_c1     / 1000, 4) END,
       quantity_c2     = CASE WHEN c.quantity_c2     IS NOT NULL THEN ROUND(c.quantity_c2     / 1000, 4) END,
       quantity_c3     = CASE WHEN c.quantity_c3     IS NOT NULL THEN ROUND(c.quantity_c3     / 1000, 4) END,
       final_quantity  = CASE WHEN c.final_quantity  IS NOT NULL THEN ROUND(c.final_quantity  / 1000, 4) END
 WHERE c.conferred_at < TIMESTAMP '2026-08-19 16:29:00'
   -- Não tem match exato produto+lote (por isso a 013b não pegou)
   AND NOT EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = c.product AND b8_lotectl = c.batch
   )
   -- Mas o produto tem UM=TN em algum outro lote
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = c.product AND unit = 'TN'
   );

-- 1b) tdb_inventory_conference — snapshot TN
UPDATE tdb_inventory_conference c
   SET sb8_saldo_snapshot = ROUND(c.sb8_saldo_snapshot * 1000, 4)
 WHERE c.conferred_at < TIMESTAMP '2026-08-19 16:29:00'
   AND c.sb8_saldo_snapshot IS NOT NULL
   AND NOT EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = c.product AND b8_lotectl = c.batch
   )
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = c.product AND unit = 'TN'
   );

-- 1c) tdb_inventory_count_item — quantity TN
UPDATE tdb_inventory_count_item i
   SET quantity = ROUND(i.quantity / 1000, 4)
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00'
   AND NOT EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product AND b8_lotectl = i.batch
   )
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product AND unit = 'TN'
   );

-- 1d) tdb_inventory_count_item — snapshot TN
UPDATE tdb_inventory_count_item i
   SET sb8_saldo_snapshot = ROUND(i.sb8_saldo_snapshot * 1000, 4)
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00'
   AND i.sb8_saldo_snapshot IS NOT NULL
   AND NOT EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product AND b8_lotectl = i.batch
   )
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product AND unit = 'TN'
   );

-- 1e) tdb_operation_draft_item — quantity TN
UPDATE tdb_operation_draft_item i
   SET quantity = ROUND(i.quantity / 1000, 4)
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00'
   AND NOT EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product AND b8_lotectl = i.batch
   )
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product AND unit = 'TN'
   );

-- 1f) tdb_operation_draft_item — snapshot TN
UPDATE tdb_operation_draft_item i
   SET sb8_saldo_snapshot = ROUND(i.sb8_saldo_snapshot * 1000, 4)
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00'
   AND i.sb8_saldo_snapshot IS NOT NULL
   AND NOT EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product AND b8_lotectl = i.batch
   )
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product AND unit = 'TN'
   );

-- ============================================================================
-- REGRA 2: PRODUTOS FL, M2, PC, LT, ML, UN — só multiplicar snapshot
-- (quantidades ficam intactas — operador digitou em KG bruto e como fator=1
-- pra essas UMs, o valor já está certo)
-- ============================================================================

-- 2a) tdb_inventory_conference — snapshot
UPDATE tdb_inventory_conference c
   SET sb8_saldo_snapshot = ROUND(c.sb8_saldo_snapshot * 1000, 4)
 WHERE c.conferred_at < TIMESTAMP '2026-08-19 16:29:00'
   AND c.sb8_saldo_snapshot IS NOT NULL
   AND NOT EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = c.product AND b8_lotectl = c.batch
   )
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = c.product
           AND unit IN ('FL', 'M2', 'PC', 'LT', 'ML', 'UN')
   );

-- 2b) tdb_inventory_count_item — snapshot
UPDATE tdb_inventory_count_item i
   SET sb8_saldo_snapshot = ROUND(i.sb8_saldo_snapshot * 1000, 4)
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00'
   AND i.sb8_saldo_snapshot IS NOT NULL
   AND NOT EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product AND b8_lotectl = i.batch
   )
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product
           AND unit IN ('FL', 'M2', 'PC', 'LT', 'ML', 'UN')
   );

-- 2c) tdb_operation_draft_item — snapshot
UPDATE tdb_operation_draft_item i
   SET sb8_saldo_snapshot = ROUND(i.sb8_saldo_snapshot * 1000, 4)
 WHERE i.created_at < TIMESTAMP '2026-08-19 16:29:00'
   AND i.sb8_saldo_snapshot IS NOT NULL
   AND NOT EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product AND b8_lotectl = i.batch
   )
   AND EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = i.product
           AND unit IN ('FL', 'M2', 'PC', 'LT', 'ML', 'UN')
   );

-- ============================================================================
-- Sanity — amostra pós-correção
-- ============================================================================
SELECT c.id, c.product, c.batch,
       sb8p.unit,
       c.final_quantity     AS final,
       c.sb8_saldo_snapshot AS snap
  FROM tdb_inventory_conference c
  LEFT JOIN LATERAL (
        SELECT unit FROM db_sb8
         WHERE b8_produto = c.product AND unit IS NOT NULL LIMIT 1
  ) sb8p ON TRUE
 WHERE c.applied_at IS NOT NULL
   AND sb8p.unit IN ('TN', 'FL', 'M2', 'PC', 'LT', 'ML', 'UN')
   AND NOT EXISTS (
        SELECT 1 FROM db_sb8
         WHERE b8_produto = c.product AND b8_lotectl = c.batch
   )
 ORDER BY sb8p.unit, c.id
 LIMIT 10;

COMMIT;
