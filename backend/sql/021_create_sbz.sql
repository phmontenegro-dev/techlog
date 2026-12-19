-- ============================================================================
-- Migração 021 — Criação da tabela db_sbz
-- ============================================================================
--
-- Contexto: pra decidir se um lote entra com B7_LOCAL/B7_LOCALIZ preenchido
-- no SB7, não basta olhar db_sb1.b1_localiz — o Protheus permite OVERRIDE do
-- controle de endereço por filial via tabela SBZ010 (campo BZ_LOCALIZ).
--
-- Regra efetiva: COALESCE(sbz.bz_localiz, sb1.b1_localiz)
--   - Se o produto tem cadastro na SBZ da filial X, respeita BZ_LOCALIZ.
--   - Senão, cai no B1_LOCALIZ do cadastro mestre (db_sb1).
--
-- Escopo mínimo acordado em 18/12/2026:
--   - Só BZ_FILIAL, BZ_COD e BZ_LOCALIZ.
--   - Sync via protheusSyncService.syncSbz (próximo passo).
--   - Sem tela — consulta direta no banco e, na Fase 2, JOIN no sb7Export.
-- ============================================================================

BEGIN;

-- Idempotente: pode re-aplicar sem explodir
DROP TABLE IF EXISTS db_sbz;

CREATE TABLE db_sbz (
    bz_filial   TEXT      NOT NULL,   -- ex: '0101001' (01010 + protheus_code)
    bz_cod      TEXT      NOT NULL,   -- código do produto (= sb1.cod_produto)
    bz_localiz  CHAR(1),              -- 'S' ou 'N' (controla endereço na filial)
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- A chave do Protheus pra SBZ é (filial, produto), então replica aqui
    PRIMARY KEY (bz_filial, bz_cod)
);

-- Lookup mais comum vai ser "me dá o BZ_LOCALIZ desse produto nessa filial",
-- que já usa a PK composta. Também é frequente "me lista todas as filiais que
-- cadastraram esse produto", então índice em bz_cod isolado ajuda.
CREATE INDEX idx_db_sbz_cod ON db_sbz (bz_cod);

-- Opcional: restringe valores válidos de bz_localiz pra evitar lixo vindo do
-- Protheus (em teoria só vem 'S' ou 'N' ou vazio; vazio normaliza pra NULL)
ALTER TABLE db_sbz
  ADD CONSTRAINT chk_db_sbz_localiz
  CHECK (bz_localiz IS NULL OR bz_localiz IN ('S', 'N'));

COMMENT ON TABLE  db_sbz            IS 'Overlay da SBZ010 por filial — complementa db_sb1 pra decidir se produto controla endereço na filial. Chave composta (filial, produto).';
COMMENT ON COLUMN db_sbz.bz_filial  IS 'Código completo da filial Protheus (ex: 0101001)';
COMMENT ON COLUMN db_sbz.bz_cod     IS 'Código do produto — mesma convenção do db_sb1.cod_produto';
COMMENT ON COLUMN db_sbz.bz_localiz IS 'S/N — controla endereço nessa filial. NULL = sem cadastro específico (cai no B1_LOCALIZ).';

-- Trigger de updated_at (segue o padrão das outras tabelas do schema)
CREATE OR REPLACE FUNCTION trg_db_sbz_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER db_sbz_updated_at
    BEFORE UPDATE ON db_sbz
    FOR EACH ROW EXECUTE FUNCTION trg_db_sbz_updated_at();

COMMIT;

-- ============================================================================
-- Como aplicar (Windows, PowerShell):
--
--   $env:PGPASSWORD = "<senha>"
--   $PSQL = "C:\Program Files\PostgreSQL\18\bin\psql.exe"
--   & $PSQL -U postgres -d db_techlog -v ON_ERROR_STOP=1 -f backend\sql\021_create_sbz.sql
--
-- Verificação:
--   SELECT COUNT(*) FROM db_sbz;   -- 0 (ainda vazio, até rodar o syncSbz)
--   \d db_sbz
-- ============================================================================
