-- ============================================================================
-- Import manual da SBF010 → db_sbf
-- ============================================================================
--
-- Mesmo padrão staging dos imports SB1/SB8/SBZ: COPY pra temp table sem
-- constraint, depois INSERT com TRIM/NULLIF pra limpar padding do Protheus.
--
-- PRÉ-REQUISITO: rodar antes a migração 022_create_sbf.sql.
--
-- Formato esperado do CSV:
--   - Separador: ponto-e-vírgula (;)
--   - Encoding : Windows-1252
--   - Header   : sim
--   - Colunas (nessa ordem): bf_filial;bf_produto;bf_lotectl;bf_local;bf_localiz
-- ============================================================================

BEGIN;

DO $$
DECLARE qtd INT;
BEGIN
    SELECT COUNT(*) INTO qtd FROM db_sbf;
    RAISE NOTICE 'Linhas em db_sbf antes do import: %', qtd;
END $$;

TRUNCATE TABLE db_sbf;

CREATE TEMP TABLE _sbf_raw (
    bf_filial   TEXT,
    bf_produto  TEXT,
    bf_lotectl  TEXT,
    bf_local    TEXT,
    bf_localiz  TEXT
) ON COMMIT DROP;

\copy _sbf_raw (bf_filial, bf_produto, bf_lotectl, bf_local, bf_localiz) FROM 'C:/Users/pedro.montenegro/Documents/Techlog/dados_iniciais/sbf.csv' WITH (FORMAT csv, HEADER true, DELIMITER ';', ENCODING 'WIN1252', NULL '');

-- Insere na final com limpeza:
--   - TRIM remove padding do Protheus
--   - NULLIF(..., '') converte string vazia pra NULL
--   - WHERE descarta linhas inteiramente vazias (sem filial/produto/lote)
--   - ON CONFLICT DO NOTHING tolera duplicatas que escaparem
INSERT INTO db_sbf (bf_filial, bf_produto, bf_lotectl, bf_local, bf_localiz)
SELECT TRIM(bf_filial),
       TRIM(bf_produto),
       TRIM(bf_lotectl),
       NULLIF(TRIM(bf_local),   ''),
       NULLIF(TRIM(bf_localiz), '')
  FROM _sbf_raw
 WHERE TRIM(bf_filial)  <> ''
   AND TRIM(bf_produto) <> ''
   AND TRIM(bf_lotectl) <> ''
ON CONFLICT DO NOTHING;

DO $$
DECLARE
    qtd        INT;
    qtd_raw    INT;
    qtd_fil    INT;
    qtd_sem    INT;  -- lotes sem endereço
    qtd_com    INT;  -- lotes com endereço
BEGIN
    SELECT COUNT(*) INTO qtd_raw FROM _sbf_raw;
    SELECT COUNT(*) INTO qtd     FROM db_sbf;
    SELECT COUNT(*) INTO qtd_com FROM db_sbf WHERE bf_localiz IS NOT NULL;
    SELECT COUNT(*) INTO qtd_sem FROM db_sbf WHERE bf_localiz IS NULL;
    SELECT COUNT(DISTINCT bf_filial) INTO qtd_fil FROM db_sbf;

    RAISE NOTICE '====================================';
    RAISE NOTICE 'Import SBF concluído:';
    RAISE NOTICE '  Linhas no CSV    : %', qtd_raw;
    RAISE NOTICE '  Inseridas        : % (descartadas %)', qtd, (qtd_raw - qtd);
    RAISE NOTICE '  Filiais distintas: %', qtd_fil;
    RAISE NOTICE '  Com endereço     : %', qtd_com;
    RAISE NOTICE '  Sem endereço     : %', qtd_sem;
    RAISE NOTICE '====================================';
END $$;

COMMIT;

-- ============================================================================
-- Query sugerida pra extrair do Protheus (Oracle):
--
--   SELECT BF_FILIAL, BF_PRODUTO, BF_LOTECTL, BF_LOCAL, BF_LOCALIZ
--     FROM SBF010
--    WHERE D_E_L_E_T_ = ' '
--      AND BF_QUANT > 0            -- (opcional) só endereços com saldo
--    ORDER BY BF_FILIAL, BF_PRODUTO, BF_LOTECTL;
--
-- Spot-check:
--   SELECT * FROM db_sbf WHERE bf_lotectl = '10' LIMIT 20;
--   SELECT bf_filial, COUNT(*) FROM db_sbf GROUP BY bf_filial ORDER BY 1;
-- ============================================================================
