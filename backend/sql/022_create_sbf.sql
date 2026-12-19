-- ============================================================================
-- Migração 022 — Criação da tabela db_sbf
-- ============================================================================
--
-- Contexto: pra lotes de produtos que controlam endereço, o SB7 precisa saber
-- EM QUAL endereço (B7_LOCALIZ) o lote está. Isso vem da SBF010 do Protheus,
-- que mantém saldo de lote por endereço.
--
-- Regra efetiva no sb7Export (Fase 2, implementada junto):
--   Se controla_endereco = 'S':
--       B7_LOCALIZ = COALESCE(sbf.bf_localiz, 'A01')
--   Senão:
--       B7_LOCALIZ = ''
--
-- Escopo acordado em 19/12/2026: 5 campos (essencial + bf_local), sem bf_quant.
-- Quando o lote estiver em mais de 1 endereço, pega o primeiro (LIMIT 1).
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS db_sbf;

CREATE TABLE db_sbf (
    bf_filial   TEXT      NOT NULL,   -- ex: '0101001' (01010 + protheus_code)
    bf_produto  TEXT      NOT NULL,   -- código do produto (= sb1.cod_produto)
    bf_lotectl  TEXT      NOT NULL,   -- lote
    bf_local    TEXT,                 -- armazém (ex: '01', '04', '89')
    bf_localiz  TEXT,                 -- endereço físico (ex: 'A01B05')
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- PK composta: um mesmo lote pode estar em vários (local, localiz).
    -- Não incluímos bf_localiz como NOT NULL, então a PK precisa tolerar
    -- NULLs — por isso usamos UNIQUE em (filial, produto, lote, local, localiz)
    -- e ID surrogate pra PK.
    id          BIGSERIAL PRIMARY KEY
);

-- Chave natural — mantém como UNIQUE pra bloquear duplicatas sem forçar
-- NOT NULL em bf_localiz (lotes às vezes vêm sem endereço preenchido).
-- COALESCE pra NULLs virarem string vazia na chave (Postgres trata NULL
-- como distinto em UNIQUE, então 2 linhas com mesma filial/produto/lote/local
-- e localiz NULL seriam permitidas sem o COALESCE).
CREATE UNIQUE INDEX uq_db_sbf_natural
    ON db_sbf (bf_filial, bf_produto, bf_lotectl,
               COALESCE(bf_local, ''), COALESCE(bf_localiz, ''));

-- Lookup principal do sb7Export: busca o endereço por (filial, produto, lote).
-- Como a PK natural inclui local/localiz, criamos índice dedicado pros 3
-- primeiros campos.
CREATE INDEX idx_db_sbf_lookup
    ON db_sbf (bf_filial, bf_produto, bf_lotectl);

COMMENT ON TABLE  db_sbf            IS 'Controle de lote por endereço (SBF010). Diz em qual B7_LOCALIZ o lote está, pros produtos que controlam endereço.';
COMMENT ON COLUMN db_sbf.bf_filial  IS 'Código completo da filial Protheus (ex: 0101001)';
COMMENT ON COLUMN db_sbf.bf_produto IS 'Código do produto — mesma convenção do db_sb1.cod_produto';
COMMENT ON COLUMN db_sbf.bf_lotectl IS 'Código do lote';
COMMENT ON COLUMN db_sbf.bf_local   IS 'Armazém (BF_LOCAL)';
COMMENT ON COLUMN db_sbf.bf_localiz IS 'Endereço físico (BF_LOCALIZ). NULL ou vazio = sem endereço cadastrado.';

CREATE OR REPLACE FUNCTION trg_db_sbf_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER db_sbf_updated_at
    BEFORE UPDATE ON db_sbf
    FOR EACH ROW EXECUTE FUNCTION trg_db_sbf_updated_at();

COMMIT;

-- Aplicar (PowerShell):
--   & $PSQL -U postgres -d techlog_test -v ON_ERROR_STOP=1 -f backend\sql\022_create_sbf.sql
