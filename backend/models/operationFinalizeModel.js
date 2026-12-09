// ============================================================================
// models/operationFinalizeModel.js
//
// Materializa uma sessão de operação em db_movement_log + tdb_<específico>.
// UMA transação por operação — se qualquer INSERT falha, ROLLBACK completo.
//
// Um draft com N itens vira:
//   - N linhas em db_movement_log (uma por lote)
//   - N linhas na tdb_<tipo> específica (linkadas via movement_log_id)
//
// Mapeamento draft → destino:
//   ENDERECAMENTO / RECEBIMENTO → tdb_addressing
//   MOVIMENTACAO                → tdb_moviment
//   SEPARACAO                   → tdb_separation
//   EXPEDICAO                   → tdb_dispatch
// ============================================================================
const db = require('../config/database');

const OperationFinalizeModel = {

    /**
     * Executa a materialização em transação. Retorna resumo do que foi criado.
     */
    async finalize(draftId, userId) {
        const client = await db.getClient();
        try {
            await client.query('BEGIN');

            // Trava a sessão (evita duas finalizações concorrentes)
            const draftRes = await client.query(
                `SELECT * FROM tdb_operation_draft WHERE id = $1 FOR UPDATE`,
                [draftId]
            );
            if (draftRes.rows.length === 0) {
                throw Object.assign(new Error('Sessão não encontrada.'),
                    { status: 404, errorCode: 'draft_not_found' });
            }
            const draft = draftRes.rows[0];
            if (draft.status !== 'in_progress') {
                throw Object.assign(new Error(
                    `Sessão está com status "${draft.status}" — não pode finalizar.`
                ), { status: 400, errorCode: 'not_in_progress' });
            }

            // Carrega itens
            const itemsRes = await client.query(
                `SELECT * FROM tdb_operation_draft_item WHERE draft_id = $1
                  ORDER BY created_at`,
                [draftId]
            );
            const items = itemsRes.rows;
            if (items.length === 0) {
                throw Object.assign(new Error(
                    'Sessão vazia — adicione pelo menos 1 lote antes de finalizar.'
                ), { status: 400, errorCode: 'no_items' });
            }

            // Materializa cada item
            const created = [];
            for (const item of items) {
                const persisted = await this._persistItem(client, draft, item, userId);
                created.push(persisted);
            }

            // Marca draft como finalized
            await client.query(
                `UPDATE tdb_operation_draft
                    SET status = 'finalized', finalized_at = NOW()
                  WHERE id = $1`,
                [draftId]
            );

            await client.query('COMMIT');

            return {
                draft_id: draftId,
                operation_type: draft.operation_type,
                items_persisted: created.length,
                movement_log_ids: created.map(c => c.movement_log_id),
                items: created
            };
        } catch (err) {
            try { await client.query('ROLLBACK'); } catch {}
            throw err;
        } finally {
            client.release();
        }
    },

    /**
     * Para UM item:
     *   1. Garante que db_batch existe (cria se novo lote no sistema)
     *   2. Cria linha em db_movement_log com todos os FKs contextuais
     *   3. Cria linha na tdb_<tipo> apontando pra movement_log
     */
    async _persistItem(client, draft, item, userId) {
        // 1) Garante db_batch
        let batchId = item.batch_id;
        if (!batchId) {
            const existing = await client.query(
                `SELECT id FROM db_batch WHERE product = $1 AND batch = $2 LIMIT 1`,
                [item.product, item.batch]
            );
            if (existing.rows.length > 0) {
                batchId = existing.rows[0].id;
            } else {
                const newBatch = await client.query(
                    `INSERT INTO db_batch (product, batch, quantity)
                     VALUES ($1, $2, $3) RETURNING id`,
                    [item.product, item.batch, item.quantity]
                );
                batchId = newBatch.rows[0].id;
            }
        }

        // 2) db_movement_log — inclui FKs contextuais conforme o tipo
        const logRow = await client.query(
            `INSERT INTO db_movement_log
                (user_id, branch_id, mov_type, product, batch, batch_id,
                 street_origin_id, street_destination_id,
                 machine_id, truck_id, quantity)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             RETURNING id`,
            [userId, draft.branch_id, draft.operation_type,
             item.product, item.batch, batchId,
             draft.street_origin_id, draft.street_destination_id,
             draft.machine_id, draft.truck_id, item.quantity]
        );
        const movementLogId = logRow.rows[0].id;

        // 3) tdb_<específico>
        switch (draft.operation_type) {
            case 'ENDERECAMENTO':
            case 'RECEBIMENTO': {
                // address_doc guarda OP (produção) ou NF (recebimento)
                const doc = draft.operation_type === 'ENDERECAMENTO'
                    ? draft.op_doc : draft.nf_doc;
                await client.query(
                    `INSERT INTO tdb_addressing
                        (movement_log_id, user_id, batch_id,
                         street_destination_id, truck_id, address_doc, mov_type)
                     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                    [movementLogId, userId, batchId,
                     draft.street_destination_id, draft.truck_id, doc,
                     draft.operation_type]
                );
                break;
            }
            case 'MOVIMENTACAO':
                await client.query(
                    `INSERT INTO tdb_moviment
                        (movement_log_id, user_id, batch_id,
                         street_origin_id, street_destination_id)
                     VALUES ($1, $2, $3, $4, $5)`,
                    [movementLogId, userId, batchId,
                     draft.street_origin_id, draft.street_destination_id]
                );
                break;
            case 'SEPARACAO':
                await client.query(
                    `INSERT INTO tdb_separation
                        (movement_log_id, user_id, batch_id,
                         street_origin_id, machine_id, op_doc)
                     VALUES ($1, $2, $3, $4, $5, $6)`,
                    [movementLogId, userId, batchId,
                     draft.street_origin_id, draft.machine_id, draft.op_doc]
                );
                break;
            case 'EXPEDICAO':
                await client.query(
                    `INSERT INTO tdb_dispatch
                        (movement_log_id, user_id, batch_id, truck_id,
                         street_origin_id, dispatch_doc)
                     VALUES ($1, $2, $3, $4, $5, $6)`,
                    [movementLogId, userId, batchId, draft.truck_id,
                     draft.street_origin_id, draft.nf_doc]
                );
                break;
            default:
                throw new Error(`Tipo desconhecido: ${draft.operation_type}`);
        }

        return {
            product: item.product,
            batch: item.batch,
            batch_id: batchId,
            quantity: item.quantity,
            movement_log_id: movementLogId
        };
    }
};

module.exports = OperationFinalizeModel;
