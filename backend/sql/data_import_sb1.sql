-- ============================================================================
-- data_import_sb1.sql  (v3 — corrige palavra reservada "desc")
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS _sb1_import;
CREATE TEMP TABLE _sb1_import (
    b1_cod      TEXT,
    b1_desc     TEXT,
    b1_um       TEXT,
    b1_localiz  TEXT,
    b1_rastro   TEXT,
    b1_locpad   TEXT,
    b1_tipo     TEXT
);

\copy _sb1_import FROM 'C:/Users/pedro.montenegro/Documents/Techlog/dados_iniciais/sb1.csv' WITH (FORMAT csv, HEADER true, ENCODING 'UTF8');

-- DISTINCT ON garante uma linha por produto (dedup)
WITH unicos AS (
    SELECT DISTINCT ON (TRIM(b1_cod))
           TRIM(b1_cod)      AS cod,
           TRIM(b1_desc)     AS descricao,
           TRIM(b1_um)       AS um,
           TRIM(b1_localiz)  AS localiz,
           TRIM(b1_rastro)   AS rastro,
           TRIM(b1_locpad)   AS locpad,
           TRIM(b1_tipo)     AS tipo
      FROM _sb1_import
     WHERE TRIM(COALESCE(b1_cod, '')) <> ''
     ORDER BY TRIM(b1_cod)
)
INSERT INTO db_sb1 (cod_produto, desc_produto, un_produto,
                    cntr_endereco, cntr_lote,
                    local_padrao, tipo,
                    synced_at)
SELECT cod,
       NULLIF(descricao, ''),
       NULLIF(um, ''),
       NULLIF(localiz, ''),
       NULLIF(rastro, ''),
       NULLIF(locpad, ''),
       NULLIF(tipo, ''),
       NOW()
  FROM unicos
ON CONFLICT (cod_produto)
DO UPDATE
   SET desc_produto  = EXCLUDED.desc_produto,
       un_produto    = EXCLUDED.un_produto,
       cntr_endereco = EXCLUDED.cntr_endereco,
       cntr_lote     = EXCLUDED.cntr_lote,
       local_padrao  = EXCLUDED.local_padrao,
       tipo          = EXCLUDED.tipo,
       synced_at     = NOW();

COMMIT;

SELECT COUNT(*) AS total_produtos FROM db_sb1;

SELECT cod_produto, desc_produto, un_produto,
       cntr_endereco, cntr_lote, local_padrao, tipo
  FROM db_sb1
 ORDER BY synced_at DESC
 LIMIT 5;
