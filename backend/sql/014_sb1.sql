-- ============================================================================
-- 014_sb1.sql
--
-- Cria tabela db_sb1 espelhando os campos do cadastro de produto (SB1010) do
-- Protheus. Sincronizada pelo protheusSyncService.syncProducts, junto com
-- SB8. Serve pra consulta rápida de produto por descrição na área de
-- relatórios, sem depender de round-trip ao Oracle a cada busca.
--
-- Campos:
--   cod_produto     — chave (B1_COD do Protheus)
--   desc_produto    — descrição comercial (B1_DESC)
--   un_produto      — unidade de medida (B1_UM) — mesma UM usada em SB8
--   cntr_endereco   — 'S'/'N' — se o produto controla endereço (B1_LOCALIZ)
--   cntr_lote       — 'S'/'N'/'L' — se controla lote/lote com validade (B1_RASTRO)
--   synced_at       — última vez que o sync tocou essa linha
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS db_sb1 (
    id               BIGSERIAL PRIMARY KEY,
    cod_produto      VARCHAR(30)  NOT NULL UNIQUE,
    desc_produto     VARCHAR(200),
    un_produto       VARCHAR(4),
    cntr_endereco    VARCHAR(1),
    cntr_lote        VARCHAR(1),
    synced_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Busca por descrição usa ILIKE '%texto%'; um índice trigram ajuda muito
-- (extensão pg_trgm). Se pg_trgm não estiver disponível, o CREATE INDEX
-- ainda funciona sem o operador de similaridade — só que fica sequential
-- scan em bases grandes. Vale conferir se pg_trgm existe no ambiente.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_db_sb1_desc_trgm
    ON db_sb1 USING gin (desc_produto gin_trgm_ops);

-- Índice por código também — busca combinada por cód/desc no relatório.
CREATE INDEX IF NOT EXISTS idx_db_sb1_cod
    ON db_sb1 (cod_produto);

COMMENT ON TABLE  db_sb1                IS 'Cadastro de produto (SB1010) sincronizado do Protheus.';
COMMENT ON COLUMN db_sb1.cntr_endereco  IS 'B1_LOCALIZ: S se controla endereço.';
COMMENT ON COLUMN db_sb1.cntr_lote      IS 'B1_RASTRO: S/N/L (L = lote com validade).';

COMMIT;
