-- ============================================================================
-- Import manual da SBZ010 → db_sbz
-- ============================================================================
--
-- Padrão staging: COPY pra tabela temporária sem constraint, depois INSERT
-- fazendo TRIM/NULLIF pra limpar os campos do Protheus (vêm com espaços de
-- padding por ser texto de tamanho fixo).
--
-- PRÉ-REQUISITO: rodar antes a migração 021_create_sbz.sql.
--
-- Formato esperado do CSV:
--   - Separador: ponto-e-vírgula (;)
--   - Encoding : Windows-1252 (padrão Protheus)
--   - Header   : sim, na primeira linha
--   - Colunas (nessa ordem): bz_filial;bz_cod;bz_localiz
-- ============================================================================

BEGIN;

DO $$
DECLARE qtd INT;
BEGIN
    SELECT COUNT(*) INTO qtd FROM db_sbz;
    RAISE NOTICE 'Linhas em db_sbz antes do import: %', qtd;
END $$;

TRUNCATE TABLE db_sbz;

-- Staging sem constraint: aceita o lixo do Protheus como veio
CREATE TEMP TABLE _sbz_raw (
    bz_filial   TEXT,
    bz_cod      TEXT,
    bz_localiz  TEXT
) ON COMMIT DROP;

\copy _sbz_raw (bz_filial, bz_cod, bz_localiz) FROM 'C:/Users/pedro.montenegro/Documents/Techlog/dados_iniciais/sbz.csv' WITH (FORMAT csv, HEADER true, DELIMITER ';', ENCODING 'WIN1252', NULL '');

-- Insere na final com limpeza:
--   - TRIM remove espaços de padding do Protheus
--   - NULLIF(..., '') converte string vazia pra NULL (compatível com CHECK)
--   - UPPER pra normalizar S/N (às vezes vem minúsculo)
--   - WHERE descarta linhas inteiramente vazias
--   - ON CONFLICT DO NOTHING tolera duplicatas (não deveria ter, mas safe)
INSERT INTO db_sbz (bz_filial, bz_cod, bz_localiz)
SELECT TRIM(bz_filial),
       TRIM(bz_cod),
       NULLIF(UPPER(TRIM(bz_localiz)), '')
  FROM _sbz_raw
 WHERE TRIM(bz_filial) <> ''
   AND TRIM(bz_cod)    <> ''
ON CONFLICT (bz_filial, bz_cod) DO NOTHING;

-- Verificação
DO $$
DECLARE
    qtd        INT;
    qtd_raw    INT;
    qtd_s      INT;
    qtd_n      INT;
    qtd_null   INT;
    qtd_fil    INT;
BEGIN
    SELECT COUNT(*) INTO qtd_raw FROM _sbz_raw;
    SELECT COUNT(*) INTO qtd      FROM db_sbz;
    SELECT COUNT(*) INTO qtd_s    FROM db_sbz WHERE bz_localiz = 'S';
    SELECT COUNT(*) INTO qtd_n    FROM db_sbz WHERE bz_localiz = 'N';
    SELECT COUNT(*) INTO qtd_null FROM db_sbz WHERE bz_localiz IS NULL;
    SELECT COUNT(DISTINCT bz_filial) INTO qtd_fil FROM db_sbz;

    RAISE NOTICE '====================================';
    RAISE NOTICE 'Import SBZ concluído:';
    RAISE NOTICE '  Linhas no CSV    : %', qtd_raw;
    RAISE NOTICE '  Inseridas        : % (descartadas %)', qtd, (qtd_raw - qtd);
    RAISE NOTICE '  Filiais distintas: %', qtd_fil;
    RAISE NOTICE '  bz_localiz=S     : %', qtd_s;
    RAISE NOTICE '  bz_localiz=N     : %', qtd_n;
    RAISE NOTICE '  bz_localiz NULL  : %', qtd_null;
    RAISE NOTICE '====================================';
END $$;

COMMIT;

-- ============================================================================
-- Spot-check:
--   SELECT bz_filial, COUNT(*) FROM db_sbz GROUP BY bz_filial ORDER BY 1;
--   SELECT * FROM db_sbz WHERE bz_cod = '202.020.393' ORDER BY bz_filial;
-- ============================================================================
