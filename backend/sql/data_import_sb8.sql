-- ============================================================================
-- data_import_sb8.sql
--
-- Importação em massa da SB8 (saldos) a partir de CSV exportado do Protheus.
-- Usa COPY → staging → DISTINCT ON → INSERT ON CONFLICT pra ser rápido mesmo
-- com 500k+ linhas.
--
-- Pré-requisitos:
--   1. Migrações 014_sb1.sql e 016_sb1_locpad_tipo.sql aplicadas
--   2. db_sb1 já populada (unit vem de JOIN com SB1 — se SB1 estiver vazia,
--      a coluna unit vai ficar NULL)
--   3. CSV salvo em caminho conhecido
--
-- CSV esperado — header exato:
--   B8_FILIAL,B8_PRODUTO,B8_LOTECTL,B8_LOCAL,B8_SALDO,B8_DTVALID
--
-- Como rodar:
--   & $PSQL -h 127.0.0.1 -U postgres -d techlog_test -f sql\data_import_sb8.sql
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS _sb8_import;
CREATE TEMP TABLE _sb8_import (
    b8_filial   TEXT,
    b8_produto  TEXT,
    b8_lotectl  TEXT,
    b8_local    TEXT,
    b8_saldo    TEXT,
    b8_dtvalid  TEXT
);

-- ============================================================================
-- AJUSTAR CAMINHO AQUI se o CSV estiver em outro lugar
-- ============================================================================
\copy _sb8_import FROM 'C:/Users/pedro.montenegro/Documents/Techlog/dados_iniciais/sb8.csv' WITH (FORMAT csv, HEADER true, ENCODING 'UTF8');

-- Deduplica pela chave composta (igual à unique da db_sb8). Se o Protheus
-- tiver exportado a mesma combinação 2+ vezes (acontece em exports grandes),
-- fica a primeira — o cadastro de saldo é snapshot, qualquer uma serve.
WITH unicos AS (
    SELECT DISTINCT ON (TRIM(b8_filial), TRIM(b8_produto), TRIM(b8_lotectl), TRIM(b8_local))
           TRIM(b8_filial)  AS filial,
           TRIM(b8_produto) AS produto,
           TRIM(b8_lotectl) AS lotectl,
           TRIM(b8_local)   AS localpost,
           b8_saldo         AS saldo,
           TRIM(b8_dtvalid) AS dtvalid
      FROM _sb8_import
     WHERE TRIM(COALESCE(b8_filial,  '')) <> ''
       AND TRIM(COALESCE(b8_produto, '')) <> ''
       AND TRIM(COALESCE(b8_lotectl, '')) <> ''   -- sync não aceita lote vazio
       AND TRIM(COALESCE(b8_local,   '')) <> ''
     ORDER BY TRIM(b8_filial), TRIM(b8_produto), TRIM(b8_lotectl), TRIM(b8_local)
)
INSERT INTO db_sb8 (b8_filial, b8_produto, b8_lotectl, b8_local,
                    b8_saldo, b8_dtvalid, unit, synced_at)
SELECT u.filial,
       u.produto,
       u.lotectl,
       u.localpost,
       COALESCE(NULLIF(TRIM(u.saldo), '')::NUMERIC, 0),
       CASE
           WHEN u.dtvalid IS NULL
             OR u.dtvalid = ''
             OR u.dtvalid = '00000000'
             OR LEFT(u.dtvalid, 4) = '0000'
             THEN NULL
           ELSE TO_DATE(u.dtvalid, 'YYYYMMDD')
       END,
       sb1.un_produto,     -- UM vem via JOIN com SB1 (mesma lógica do sync)
       NOW()
  FROM unicos u
  LEFT JOIN db_sb1 sb1 ON sb1.cod_produto = u.produto
ON CONFLICT (b8_filial, b8_produto, b8_lotectl, b8_local)
DO UPDATE
   SET b8_saldo   = EXCLUDED.b8_saldo,
       b8_dtvalid = EXCLUDED.b8_dtvalid,
       unit       = EXCLUDED.unit,
       synced_at  = NOW();

COMMIT;

-- Sanity checks
SELECT COUNT(*) AS total_saldos FROM db_sb8;

SELECT COUNT(*) AS saldos_com_valor,
       COUNT(*) FILTER (WHERE b8_saldo > 0) AS com_saldo_positivo,
       COUNT(*) FILTER (WHERE unit IS NULL) AS sem_um_lookup
  FROM db_sb8;

-- Amostra de 5 saldos
SELECT b8_filial, b8_produto, b8_lotectl, b8_local,
       b8_saldo, b8_dtvalid, unit
  FROM db_sb8
 WHERE b8_saldo > 0
 ORDER BY synced_at DESC
 LIMIT 5;
