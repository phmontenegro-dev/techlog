-- ============================================================================
-- 012_sb8_unit.sql
--
-- Adiciona a unidade de medida do produto (B1_UM, via SB1010) ao espelho
-- local do SB8. Vem junto no sync — não é uma tabela nova, é uma coluna a
-- mais no upsert que já existia.
--
-- Serve de base pra regra de conversão: quando a UM do produto NÃO é KG,
-- o saldo do Protheus vem multiplicado por 1000 (convenção do Protheus pra
-- representar fração sem usar float) — o backend divide de volta antes de
-- usar como quantidade.
-- ============================================================================

BEGIN;

ALTER TABLE db_sb8 ADD COLUMN IF NOT EXISTS unit VARCHAR(4);

COMMENT ON COLUMN db_sb8.unit IS
    'Unidade de medida do produto (B1_UM via SB1010), trazida junto no sync via INNER JOIN por B8_PRODUTO = B1_COD. Usada pra decidir a conversão de quantidade (÷1000 quando != KG).';

COMMIT;
