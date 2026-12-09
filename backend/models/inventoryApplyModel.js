// ============================================================================
// models/inventoryApplyModel.js
//
// A operação mais delicada do sistema — APLICAR o inventário.
//
// O que acontece em UMA transação:
//   1. Lê tdb_inventory_conference da faixa (só as não-aplicadas)
//   2. Marca as db_inventory 'ok' anteriores da faixa como 'nok'
//      (o inventário atual sobrescreve a posição anterior)
//   3. Pra cada linha de conferência:
//      a. Garante que existe em db_batch (cria se novo)
//      b. Cria linha em db_movement_log (mov_type=INVENTARIO)
//      c. Se final_quantity > 0, cria linha em db_inventory (status=ok)
//   4. Recalcula db_batch.quantity de cada lote como soma das posições ok
//   5. Marca conferência como applied_at=NOW(), applied_by=userId
//
// Se qualquer coisa falha, ROLLBACK completo — a faixa fica exatamente
// como estava antes.
// ============================================================================
const db = require('../config/database');

const ApplyModel = {

    /**
     * Aplica uma faixa. Retorna o resumo do que foi feito.
     * Lança se não há nada pra aplicar.
     */
    async applyStreet(streetId, userId) {
        const client = await db.getClient();
        try {
            await client.query('BEGIN');

            // 1) Carrega conferências pendentes
            const pending = await client.query(
                `SELECT id, product, batch, batch_id, final_quantity,
                        divergence_type, without_label, sb8_saldo_snapshot
                   FROM tdb_inventory_conference
                  WHERE street_id = $1 AND applied_at IS NULL
                  ORDER BY id`,
                [streetId]
            );
            if (pending.rows.length === 0) {
                throw Object.assign(new Error(
                    'Nada pra aplicar — não existem conferências pendentes nessa faixa.'
                ), { status: 404, errorCode: 'nothing_to_apply' });
            }

            // Metadados da faixa (branch_id) e do usuário aplicando
            const streetInfo = await client.query(
                `SELECT branch_id FROM db_street WHERE id = $1`, [streetId]
            );
            if (streetInfo.rows.length === 0) {
                throw Object.assign(new Error('Faixa não encontrada.'),
                    { status: 404, errorCode: 'street_not_found' });
            }
            const branchId = streetInfo.rows[0].branch_id;

            // 2) Marca 'ok' anteriores como 'nok' — a nova conferência substitui
            const nokResult = await client.query(
                `UPDATE db_inventory
                    SET inventory_status = 'nok'
                  WHERE street_destination_id = $1
                    AND inventory_status = 'ok'
                RETURNING id, batch_id`,
                [streetId]
            );
            const previousNokBatches = new Set(
                nokResult.rows.map(r => String(r.batch_id))
            );

            // 3) Cria movement_log + inventory + garante batch pra cada linha
            const created = [];
            for (const c of pending.rows) {
                // 3a) Garante db_batch (product, batch)
                //     Se já existe, pega o id; senão cria.
                let batchId = c.batch_id;
                if (!batchId) {
                    const existing = await client.query(
                        `SELECT id FROM db_batch
                          WHERE product = $1 AND batch = $2 LIMIT 1`,
                        [c.product, c.batch]
                    );
                    if (existing.rows.length > 0) {
                        batchId = existing.rows[0].id;
                    } else {
                        const newBatch = await client.query(
                            `INSERT INTO db_batch (product, batch, quantity)
                             VALUES ($1, $2, 0) RETURNING id`,
                            [c.product, c.batch]
                        );
                        batchId = newBatch.rows[0].id;
                    }
                }

                // 3b) db_movement_log
                const logRow = await client.query(
                    `INSERT INTO db_movement_log
                        (user_id, branch_id, mov_type, product, batch,
                         batch_id, street_destination_id, quantity)
                     VALUES ($1, $2, 'INVENTARIO', $3, $4, $5, $6, $7)
                     RETURNING id`,
                    [userId, branchId, c.product, c.batch, batchId,
                     streetId, c.final_quantity]
                );

                // 3c) Se quantidade > 0, cria posição atual
                if (Number(c.final_quantity) > 0) {
                    await client.query(
                        `INSERT INTO db_inventory
                            (movement_log_id, user_id, batch_id,
                             street_destination_id, mov_type, inventory_status, quantity)
                         VALUES ($1, $2, $3, $4, 'INVENTARIO', 'ok', $5)`,
                        [logRow.rows[0].id, userId, batchId, streetId, c.final_quantity]
                    );
                }
                // Se final_quantity == 0, não cria db_inventory
                // (lote não está mais aqui) — mas o log fica de audit trail

                created.push({
                    conference_id: c.id,
                    product: c.product,
                    batch: c.batch,
                    batch_id: batchId,
                    quantity: c.final_quantity,
                    log_id: logRow.rows[0].id
                });
            }

            // 4) Marca conferência como aplicada
            await client.query(
                `UPDATE tdb_inventory_conference
                    SET applied_at = NOW(),
                        applied_by = $2,
                        batch_id   = COALESCE(tdb_inventory_conference.batch_id, sub.batch_id)
                   FROM (SELECT UNNEST($3::bigint[]) AS conf_id,
                                UNNEST($4::bigint[]) AS batch_id) sub
                  WHERE tdb_inventory_conference.id = sub.conf_id
                    AND tdb_inventory_conference.street_id = $1`,
                [streetId, userId,
                 created.map(x => x.conference_id),
                 created.map(x => x.batch_id)]
            );

            // 5) Recalcula db_batch.quantity de cada lote tocado
            //    (novos + antigos que foram marcados nok)
            const affectedBatches = new Set([
                ...created.map(x => String(x.batch_id)),
                ...previousNokBatches
            ]);
            for (const bId of affectedBatches) {
                if (!bId || bId === 'null') continue;
                await client.query(
                    `UPDATE db_batch
                        SET quantity = COALESCE((
                                SELECT SUM(quantity)
                                  FROM db_inventory
                                 WHERE batch_id = $1
                                   AND inventory_status = 'ok'
                            ), 0)
                      WHERE id = $1`,
                    [bId]
                );
            }

            await client.query('COMMIT');

            return {
                street_id: streetId,
                branch_id: branchId,
                conferences_applied: created.length,
                previous_positions_marked_nok: nokResult.rowCount,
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
     * Aplica todas as faixas com conferência pendente numa filial. Loop
     * pelas faixas, cada uma em sua própria transação — assim se uma faixa
     * dá pau, as outras já aplicadas ficam intactas.
     */
    async applyBranch(branchId, userId) {
        // Descobre quais faixas têm pendências
        const { rows: pending } = await db.query(
            `SELECT DISTINCT c.street_id
               FROM tdb_inventory_conference c
               JOIN db_street s ON s.id = c.street_id
              WHERE s.branch_id = $1 AND c.applied_at IS NULL
              ORDER BY c.street_id`,
            [branchId]
        );

        const results = { success: [], failed: [] };
        for (const { street_id } of pending) {
            try {
                const r = await this.applyStreet(street_id, userId);
                results.success.push(r);
            } catch (err) {
                results.failed.push({
                    street_id,
                    error: err.message,
                    code: err.errorCode || 'unknown'
                });
            }
        }
        return {
            branch_id: branchId,
            streets_attempted: pending.length,
            streets_succeeded: results.success.length,
            streets_failed: results.failed.length,
            results
        };
    },

    /**
     * Preview do que será aplicado — pra confirmação da UI antes de rodar.
     *
     * IMPORTANTE: filtra final_quantity > 0. Lotes marcados como "excluído"
     * na conferência (bandeirinha, final_quantity=0) não aparecem aqui —
     * eles não representam posição física real, então não fazem sentido
     * na tela de aplicar. Ainda são materializados no applyStreet (pra
     * fechar o ciclo da conferência), só não são exibidos.
     */
    async previewApply(streetId) {
        const { rows } = await db.query(
            `SELECT c.product, c.batch, c.final_quantity,
                    c.divergence_type, c.sb8_saldo_snapshot,
                    c.without_label
               FROM tdb_inventory_conference c
              WHERE c.street_id = $1 AND c.applied_at IS NULL
                AND c.final_quantity > 0
              ORDER BY c.product, c.batch`,
            [streetId]
        );
        return rows;
    },

    async history({ branchId = null, limit = 50 } = {}) {
        const conds = ['c.applied_at IS NOT NULL', 'c.final_quantity > 0'];
        const params = [];
        if (branchId) { params.push(branchId); conds.push(`s.branch_id = $${params.length}`); }
        params.push(limit); const pL = params.length;
        const { rows } = await db.query(
            `SELECT c.street_id, s.street_name, s.branch_id, b.branch_name,
                    MAX(c.applied_at) AS last_applied_at,
                    u.user_name AS applied_by_name,
                    COUNT(*) AS items_count
               FROM tdb_inventory_conference c
               JOIN db_street s ON s.id = c.street_id
               JOIN db_branch b ON b.id = s.branch_id
               JOIN db_user   u ON u.id = c.applied_by
              WHERE ${conds.join(' AND ')}
              GROUP BY c.street_id, s.street_name, s.branch_id, b.branch_name, u.user_name
              ORDER BY last_applied_at DESC
              LIMIT $${pL}`,
            params
        );
        return rows;
    }
};

module.exports = ApplyModel;
