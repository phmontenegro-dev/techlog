-- ============================================================================
-- 009_user_branch_access.sql
--
-- Vínculo usuário ↔ filial. Define quais unidades um usuário NÃO-ADMIN pode
-- acessar. Administradores ignoram esta tabela — têm acesso automático a
-- todas as filiais ativas (checado na aplicação, não aqui).
-- ============================================================================

BEGIN;

CREATE TABLE db_user_branch (
    user_id    BIGINT      NOT NULL REFERENCES db_user(id)   ON DELETE CASCADE,
    branch_id  BIGINT      NOT NULL REFERENCES db_branch(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, branch_id)
);

CREATE INDEX idx_user_branch_branch ON db_user_branch(branch_id);

COMMENT ON TABLE db_user_branch IS
    'Vínculo usuário-filial. Só é consultada para roles não-Administrador — Admin sempre vê todas as filiais ativas.';

COMMIT;
