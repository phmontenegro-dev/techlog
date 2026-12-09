-- ============================================================================
-- 015_user_heartbeat.sql
--
-- Adiciona coluna last_seen_at em db_user pra rastreamento de sessão ativa.
-- Atualizada pelo endpoint POST /api/auth/heartbeat, chamado a cada 2 min
-- pelo frontend enquanto a aba está aberta.
--
-- Uso: usuário "logado agora" = last_seen_at > NOW() - INTERVAL '5 minutes'.
-- Damos folga de 3x o intervalo (2min * 3 = 6min, arredondado pra 5) pra
-- tolerar perdas ocasionais de ping (WiFi ruim, aba em segundo plano).
-- ============================================================================

BEGIN;

ALTER TABLE db_user
    ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_db_user_last_seen
    ON db_user (last_seen_at DESC)
 WHERE last_seen_at IS NOT NULL;

COMMENT ON COLUMN db_user.last_seen_at IS
    'Último heartbeat recebido do frontend. Se > NOW() - 5min, usuário está com aba aberta.';

COMMIT;
