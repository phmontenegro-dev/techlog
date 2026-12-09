-- ============================================================================
-- 002_seed_dev_v3.sql
--
-- Seed de desenvolvimento SEM o usuário admin — quem cria o admin agora é o
-- script `npm run create-admin` (fantasma, id_totvs NULL).
--
-- Rode DEPOIS de 001_schema.sql (e 003_login_by_user_totvs.sql se aplicável).
-- ============================================================================

BEGIN;

INSERT INTO db_branch (branch_code, branch_name, branch_doc, protheus_code, plant_address)
VALUES ('MATRIZ', 'Techlog Matriz', '00000000000000', '01', 'Endereço da planta')
ON CONFLICT (branch_code) DO NOTHING;

INSERT INTO db_street (branch_id, street_name)
SELECT id, s FROM db_branch, unnest(ARRAY['A01','A02','A03','B01','B02']) AS s
 WHERE branch_code = 'MATRIZ'
ON CONFLICT DO NOTHING;

INSERT INTO db_machine (branch_id, machine_name)
SELECT id, m FROM db_branch, unnest(ARRAY['Linha 1','Linha 2','Linha 3']) AS m
 WHERE branch_code = 'MATRIZ'
ON CONFLICT DO NOTHING;

INSERT INTO db_truck (truck_plate, truck_driver, truck_model, truck_capacity) VALUES
    ('ABC1D23', 'Motorista Teste 1', 'Volvo FH',    27.0),
    ('XYZ9E87', 'Motorista Teste 2', 'Scania R450', 25.0)
ON CONFLICT (truck_plate) DO NOTHING;

INSERT INTO db_batch (batch, product, quantity) VALUES
    ('LOTE001', 'PROD001', 1000.00),
    ('LOTE002', 'PROD001',  500.00),
    ('LOTE003', 'PROD002', 2000.00)
ON CONFLICT (product, batch) DO NOTHING;

COMMIT;

SELECT 'branches' AS tabela, COUNT(*) FROM db_branch
UNION ALL SELECT 'streets',  COUNT(*) FROM db_street
UNION ALL SELECT 'machines', COUNT(*) FROM db_machine
UNION ALL SELECT 'trucks',   COUNT(*) FROM db_truck
UNION ALL SELECT 'batches',  COUNT(*) FROM db_batch;
