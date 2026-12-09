-- ============================================================================
-- 004_seed_db_sys_dev.sql
--
-- Amostras em db_sys para testes de criação de usuário SEM depender da sync
-- Protheus. USO APENAS EM DEV. Em produção, a tabela é populada pelo job
-- protheusSyncService.
--
-- Depois de rodar isto, você pode fazer:
--   POST /api/users { "login": "joao.silva", "password": "senha123" }
-- e ver o cadastro sendo criado com os dados que estão aqui embaixo.
-- ============================================================================

BEGIN;

INSERT INTO db_sys (usr_id, usr_codigo, usr_nome, usr_email) VALUES
    ('000001', 'joao.silva',     'João Silva',        'joao.silva@techlog.local'),
    ('000002', 'maria.souza',    'Maria Souza',       'maria.souza@techlog.local'),
    ('000003', 'pedro.oliveira', 'Pedro Oliveira',    NULL),
    ('000004', 'ana.costa',      'Ana Costa',         'ana.costa@techlog.local'),
    ('000005', 'carlos.pereira', 'Carlos Pereira',    'carlos.pereira@techlog.local')
ON CONFLICT (usr_id) DO NOTHING;

COMMIT;

SELECT usr_id, usr_codigo, usr_nome, COALESCE(usr_email, '(sem email)') AS email
  FROM db_sys
 ORDER BY usr_id;
