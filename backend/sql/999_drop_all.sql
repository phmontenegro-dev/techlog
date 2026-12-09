-- ============================================================================
-- 999_drop_all.sql
-- Reset completo do schema Techlog v2. USE COM CUIDADO.
-- Não roda em produção — só em ambiente de dev/homologação.
-- ============================================================================
--   psql -h 192.168.0.162 -U postgres -d db_techlog_v2 -f 999_drop_all.sql
-- ============================================================================

BEGIN;

-- Views
DROP VIEW IF EXISTS v_movement_extract  CASCADE;
DROP VIEW IF EXISTS v_current_inventory CASCADE;

-- Transacionais (dependem do log central)
DROP TABLE IF EXISTS tdb_dispatch      CASCADE;
DROP TABLE IF EXISTS tdb_moviment      CASCADE;
DROP TABLE IF EXISTS tdb_separation    CASCADE;
DROP TABLE IF EXISTS tdb_addressing    CASCADE;
DROP TABLE IF EXISTS db_inventory      CASCADE;

-- Log central
DROP TABLE IF EXISTS db_movement_log   CASCADE;

-- Espelho Protheus
DROP TABLE IF EXISTS db_protheus_sync_log CASCADE;
DROP TABLE IF EXISTS db_sb8            CASCADE;
DROP TABLE IF EXISTS db_sys            CASCADE;

-- Cadastros
DROP TABLE IF EXISTS db_user           CASCADE;
DROP TABLE IF EXISTS db_batch          CASCADE;
DROP TABLE IF EXISTS db_truck          CASCADE;
DROP TABLE IF EXISTS db_machine        CASCADE;
DROP TABLE IF EXISTS db_street         CASCADE;
DROP TABLE IF EXISTS db_branch         CASCADE;

-- Função utilitária
DROP FUNCTION IF EXISTS set_updated_at() CASCADE;

-- Tipos ENUM (devem vir por último)
DROP TYPE IF EXISTS user_role_enum;
DROP TYPE IF EXISTS mov_type_enum;

COMMIT;
