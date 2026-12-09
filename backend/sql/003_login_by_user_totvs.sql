-- ============================================================================
-- 003_login_by_user_totvs.sql
--
-- Ajusta o modelo para login por nome.sobrenome (user_totvs).
-- Duas frentes:
--   (A) db_user: user_totvs vira o login, user_email opcional, id_totvs com
--       UNIQUE parcial permitindo múltiplos fantasmas.
--   (B) db_sys : alarga usr_id e usr_codigo, que originalmente foram
--       modelados com o tamanho CHAR(6) padrão do Protheus. Instalações
--       reais podem usar campos customizados maiores (nome.sobrenome
--       precisa de bem mais que 6 chars).
--
-- Rodar UMA vez, depois do 001_schema.sql.
-- Reentrante — usa IF EXISTS/DO IF NOT quando dá.
-- ============================================================================
--   psql -h 192.168.0.162 -U postgres -d db_techlog -f 003_login_by_user_totvs.sql
-- ============================================================================

BEGIN;

-- ============================================================================
-- (A) db_user
-- ============================================================================

-- 1) user_totvs precisa estar preenchido para ganhar NOT NULL. Se você já
--    tem usuários criados com o modelo antigo, preencha antes de rodar isto:
--        UPDATE db_user SET user_totvs = <valor> WHERE user_totvs IS NULL;
--    Em ambiente novo (só o admin fantasma que vai vir), isso não incomoda.
ALTER TABLE db_user ALTER COLUMN user_totvs SET NOT NULL;

-- 2) user_totvs é único no sistema (login).
ALTER TABLE db_user ADD CONSTRAINT uq_db_user_totvs UNIQUE (user_totvs);

-- 3) user_email agora é OPCIONAL — se você tem email obrigatório em algum
--    lugar, ajuste antes. Removemos NOT NULL e a UNIQUE (que virava
--    problemática com muitos NULLs).
ALTER TABLE db_user ALTER COLUMN user_email DROP NOT NULL;

-- Remove a UNIQUE antiga do email, se existir (nome padrão do Postgres).
DO $$
DECLARE
    cname text;
BEGIN
    SELECT conname INTO cname
      FROM pg_constraint
     WHERE conrelid = 'db_user'::regclass
       AND contype  = 'u'
       AND pg_get_constraintdef(oid) ILIKE '%(user_email)%';
    IF cname IS NOT NULL THEN
        EXECUTE format('ALTER TABLE db_user DROP CONSTRAINT %I', cname);
    END IF;
END $$;

-- 4) id_totvs: UNIQUE parcial (só onde não é nulo). Permite MÚLTIPLOS
--    fantasmas mas impede duplicidade de vínculo com Protheus.
CREATE UNIQUE INDEX IF NOT EXISTS uq_db_user_id_totvs_notnull
    ON db_user (id_totvs)
    WHERE id_totvs IS NOT NULL;

COMMENT ON COLUMN db_user.user_totvs
    IS 'Login do usuário no formato nome.sobrenome. Bate com db_sys.usr_codigo.';
COMMENT ON COLUMN db_user.id_totvs
    IS 'USR_ID do Protheus. NULL apenas para admin fantasma de bootstrap.';
COMMENT ON COLUMN db_user.user_email
    IS 'Opcional. Puxado de db_sys.usr_email na criação, se disponível.';


-- ============================================================================
-- (B) db_sys — mirror precisa acomodar customizações do Protheus
-- ============================================================================

ALTER TABLE db_sys ALTER COLUMN usr_id     TYPE VARCHAR(30);
ALTER TABLE db_sys ALTER COLUMN usr_codigo TYPE VARCHAR(30);

-- ============================================================================
-- (C) db_sb8 — Precisa suportar customizações
-- ============================================================================
ALTER TABLE db_sb8 ALTER COLUMN b8_local DROP NOT NULL;
ALTER TABLE db_sb8 ALTER COLUMN b8_lotectl TYPE VARCHAR(35);
ALTER TABLE db_sb8 ALTER COLUMN b8_filial  TYPE VARCHAR(7);



-- Também precisamos ajustar db_user.id_totvs para acompanhar.
ALTER TABLE db_user ALTER COLUMN id_totvs TYPE VARCHAR(30);

COMMENT ON COLUMN db_sys.usr_codigo
    IS 'Login do usuário no Protheus. Convenção comum: nome.sobrenome.';
COMMENT ON COLUMN db_sys.usr_id
    IS 'Código sequencial único do usuário no Protheus.';

COMMIT;

