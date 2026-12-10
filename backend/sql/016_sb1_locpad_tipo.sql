-- ============================================================================
-- 016_sb1_locpad_tipo.sql
--
-- Adiciona colunas em db_sb1 pra alimentar o export SB7:
--   local_padrao  — B1_LOCPAD (local padrão de estoque do produto)
--   tipo          — B1_TIPO   (tipo do produto, ex: "MP", "PA", "PI")
--
-- São campos do Protheus SB1010 que a gente ainda não sincronizava.
-- O próximo ciclo do syncProducts já vai popular eles.
-- ============================================================================

BEGIN;

ALTER TABLE db_sb1
    ADD COLUMN IF NOT EXISTS local_padrao VARCHAR(4),
    ADD COLUMN IF NOT EXISTS tipo         VARCHAR(4);

COMMENT ON COLUMN db_sb1.local_padrao IS 'B1_LOCPAD — local padrão de estoque (ex: "01").';
COMMENT ON COLUMN db_sb1.tipo         IS 'B1_TIPO — tipo do produto (ex: "MP", "PA", "PI").';

COMMIT;
