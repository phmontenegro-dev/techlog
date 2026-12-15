// ============================================================================
// models/inventoryCycleModel.js
//
// Ciclo formal de inventário por filial (item #10 do roadmap).
//
// Um "ciclo" tem 3 operações principais:
//
//   1) CREATE  → Admin abre o ciclo pra uma filial. Em uma transação única:
//                - Congela o sync do Protheus pra essa filial (sync_frozen_at)
//                - Move TUDO que está em tdb_inventory_count/_item/_conference
//                  pras tabelas *_archive (atribuindo cycle_id aos arquivados)
//                - Deixa as tabelas operacionais "zeradas" pra filial
//                - Cria a linha em tdb_inventory_cycle com status='active'
//
//   2) CANCEL  → Admin aborta. Em transação única:
//                - Descongela o sync
//                - Apaga quaisquer leituras feitas durante o ciclo
//                - Restaura o estado pré-ciclo (move archive → operacional)
//                - Marca ciclo como 'cancelled'
//
//   3) FINALIZE → Admin encerra depois de aplicar todas as conferências.
//                 Implementado na sub-entrega 2b (fora deste arquivo).
//
// Guard rails: só pode haver 1 ciclo 'active' por filial (enforçado no banco
// via partial unique index). Antes de abrir, verificamos que não há sessão
// de contagem 'in_progress' na filial — alguém poderia estar bipando AGORA.
// ============================================================================
const db = require('../config/database');

const InventoryCycleModel = {

    // ------------------------------------------------------------------------
    // Queries de leitura
    // ------------------------------------------------------------------------

    /**
     * Devolve o ciclo 'active' de uma filial, ou null se não houver.
     */
    async findActiveForBranch(branchId) {
        const { rows } = await db.query(
            `SELECT c.id, c.branch_id, c.status,
                    c.started_by, c.started_at,
                    u.user_name AS started_by_name,
                    b.branch_name, b.branch_code, b.protheus_code
               FROM tdb_inventory_cycle c
               JOIN db_user   u ON u.id = c.started_by
               JOIN db_branch b ON b.id = c.branch_id
              WHERE c.branch_id = $1 AND c.status = 'active'
              LIMIT 1`,
            [branchId]
        );
        return rows[0] || null;
    },

    /**
     * Lista ciclos (ativos + histórico), com filtro opcional por filial ou
     * status. Usado pra tela "Gerenciar inventários".
     */
    async list({ branchId = null, status = null, limit = 100 } = {}) {
        const conds = [];
        const params = [];
        if (branchId) { params.push(branchId); conds.push(`c.branch_id = $${params.length}`); }
        if (status)   { params.push(status);   conds.push(`c.status    = $${params.length}`); }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
        params.push(limit);
        const { rows } = await db.query(
            `SELECT c.id, c.branch_id, c.status,
                    c.started_by, c.started_at,
                    c.finished_by, c.finished_at,
                    c.cancelled_by, c.cancelled_at,
                    b.branch_name, b.branch_code,
                    u1.user_name AS started_by_name,
                    u2.user_name AS finished_by_name,
                    u3.user_name AS cancelled_by_name
               FROM tdb_inventory_cycle c
               JOIN db_branch b   ON b.id = c.branch_id
               JOIN db_user   u1  ON u1.id = c.started_by
          LEFT JOIN db_user   u2  ON u2.id = c.finished_by
          LEFT JOIN db_user   u3  ON u3.id = c.cancelled_by
             ${where}
              ORDER BY c.started_at DESC
              LIMIT $${params.length}`,
            params
        );
        return rows;
    },

    async findById(cycleId) {
        const { rows } = await db.query(
            `SELECT c.id, c.branch_id, c.status,
                    c.started_by, c.started_at,
                    c.finished_by, c.finished_at,
                    c.cancelled_by, c.cancelled_at,
                    b.branch_name, b.branch_code, b.protheus_code
               FROM tdb_inventory_cycle c
               JOIN db_branch b ON b.id = c.branch_id
              WHERE c.id = $1`,
            [cycleId]
        );
        return rows[0] || null;
    },

    /**
     * Resumo em tempo real do ciclo ativo de uma filial — alimenta a tela
     * "Gerenciar inventários":
     *   - lotes_lidos   : nº de (produto, lote) distintos bipados
     *   - total_tn      : somatório de quantidade em TN (produtos em outras
     *                     UMs além de KG/TN não contribuem — não daria pra
     *                     consolidar unidades incompatíveis)
     *   - filas_bipadas : nº de faixas com pelo menos 1 item
     *   - filas_total   : nº de faixas ativas na filial
     *
     * A UM vem via subquery no SB8 (coluna `unit` do sync). Produto que
     * nunca apareceu no SB8 assume 'KG' como default seguro.
     */
    async branchSummary(branchId) {
        const { rows: [row] } = await db.query(
            `WITH item_unit AS (
                SELECT i.product, i.batch, i.quantity, c.street_id,
                       COALESCE(
                           (SELECT s.unit FROM db_sb8 s
                             WHERE s.b8_produto = i.product AND s.unit IS NOT NULL
                             LIMIT 1),
                           'KG'
                       ) AS unit
                  FROM tdb_inventory_count c
                  JOIN db_street st ON st.id = c.street_id
                  JOIN tdb_inventory_count_item i ON i.count_id = c.id
                 WHERE st.branch_id = $1
                   AND c.status IN ('in_progress', 'finalized')
             )
             SELECT
                 COUNT(DISTINCT (product, batch))                          AS lotes_lidos,
                 COALESCE(SUM(
                     CASE
                         WHEN unit = 'TN' THEN quantity
                         WHEN unit = 'KG' THEN quantity / 1000
                         ELSE 0
                     END
                 ), 0)                                                     AS total_tn,
                 COUNT(DISTINCT street_id)                                 AS filas_bipadas,
                 (SELECT COUNT(*) FROM db_street
                   WHERE branch_id = $1 AND active = true)                 AS filas_total
               FROM item_unit`,
            [branchId]
        );
        return {
            lotes_lidos:   Number(row.lotes_lidos || 0),
            total_tn:      Number(row.total_tn    || 0),
            filas_bipadas: Number(row.filas_bipadas || 0),
            filas_total:   Number(row.filas_total   || 0)
        };
    },

    // ------------------------------------------------------------------------
    // Validações pré-abertura
    // ------------------------------------------------------------------------

    /**
     * Devolve true se existe alguma sessão de contagem 'in_progress' em
     * qualquer faixa da filial. Bloqueia abertura de novo ciclo — alguém
     * pode estar bipando AGORA e um open-cycle apagaria o trabalho dele.
     */
    async hasInProgressSession(branchId) {
        const { rows } = await db.query(
            `SELECT 1
               FROM tdb_inventory_count c
               JOIN db_street s ON s.id = c.street_id
              WHERE s.branch_id = $1
                AND c.status = 'in_progress'
              LIMIT 1`,
            [branchId]
        );
        return rows.length > 0;
    },

    // ------------------------------------------------------------------------
    // CREATE — abertura do ciclo (transacional)
    // ------------------------------------------------------------------------

    /**
     * Abre um ciclo na filial. Executa como uma única transação:
     *
     *   1. Valida que não existe outro ciclo active (DB também enforça via
     *      partial unique index, mas pegamos antes pra devolver um erro
     *      amigável em vez de "duplicate key violation")
     *   2. Valida que não há sessão in_progress na filial
     *   3. Marca db_branch.sync_frozen_at = NOW()
     *   4. Arquiva conferences da filial (aplicadas + pendentes — ambas vão
     *      pro histórico)
     *   5. Arquiva counts + items da filial (map old_id → new_id pra preservar
     *      a relação pai-filho dentro das archive)
     *   6. Apaga as linhas originais (CASCADE cuida dos items pelo FK)
     *   7. Insere o cycle com status='active'
     *
     * Retorna o ciclo criado.
     *
     * NÃO toca em db_inventory nem db_batch — "libera as filas" significa
     * apenas zerar as contagens/conferências; o estoque atual segue valendo
     * até o Finalize aplicar a sobreposição.
     */
    async create({ branchId, userId }) {
        const client = await db.getClient();
        try {
            await client.query('BEGIN');

            // --- 1 + 2) Guard rails ----------------------------------------
            const { rows: existing } = await client.query(
                `SELECT 1 FROM tdb_inventory_cycle
                  WHERE branch_id = $1 AND status = 'active' LIMIT 1`,
                [branchId]
            );
            if (existing.length > 0) {
                throw this._domainError(409, 'cycle_already_active',
                    'Já existe um ciclo de inventário ativo pra essa filial.');
            }

            const { rows: inProgress } = await client.query(
                `SELECT 1
                   FROM tdb_inventory_count c
                   JOIN db_street s ON s.id = c.street_id
                  WHERE s.branch_id = $1 AND c.status = 'in_progress' LIMIT 1`,
                [branchId]
            );
            if (inProgress.length > 0) {
                throw this._domainError(409, 'in_progress_session_exists',
                    'Existe uma sessão de contagem em andamento — finalize ou descarte antes de abrir ciclo.');
            }

            // --- 3) Congela o sync Protheus pra essa filial ----------------
            await client.query(
                `UPDATE db_branch SET sync_frozen_at = NOW() WHERE id = $1`,
                [branchId]
            );

            // --- 4) Insere o ciclo ANTES dos arquivos pra ter cycle_id -----
            // (archive precisa apontar pro ciclo via FK)
            const { rows: [cycle] } = await client.query(
                `INSERT INTO tdb_inventory_cycle (branch_id, started_by)
                 VALUES ($1, $2)
                 RETURNING id, branch_id, status, started_by, started_at`,
                [branchId, userId]
            );

            // --- 5) Arquiva conferences (aplicadas + pendentes) ------------
            await client.query(
                `INSERT INTO tdb_inventory_conference_archive
                    (cycle_id, original_conference_id,
                     street_id, product, batch, batch_id,
                     quantity_c1, quantity_c2, quantity_c3, final_quantity,
                     divergence_type, without_label, sb8_saldo_snapshot,
                     conferred_by, conferred_at, applied_at, applied_by)
                 SELECT $1, c.id,
                        c.street_id, c.product, c.batch, c.batch_id,
                        c.quantity_c1, c.quantity_c2, c.quantity_c3, c.final_quantity,
                        c.divergence_type, c.without_label, c.sb8_saldo_snapshot,
                        c.conferred_by, c.conferred_at, c.applied_at, c.applied_by
                   FROM tdb_inventory_conference c
                   JOIN db_street s ON s.id = c.street_id
                  WHERE s.branch_id = $2`,
                [cycle.id, branchId]
            );

            // --- 6) Arquiva counts, mapeando old_id → new_id (archive id) --
            // RETURNING no INSERT nos dá o par pra usar nos items.
            const { rows: countMap } = await client.query(
                `INSERT INTO tdb_inventory_count_archive
                    (cycle_id, original_count_id,
                     street_id, user_id, count_number, status,
                     started_at, finalized_at)
                 SELECT $1, c.id,
                        c.street_id, c.user_id, c.count_number, c.status,
                        c.started_at, c.finalized_at
                   FROM tdb_inventory_count c
                   JOIN db_street s ON s.id = c.street_id
                  WHERE s.branch_id = $2
                 RETURNING id AS new_id, original_count_id AS old_id`,
                [cycle.id, branchId]
            );

            // --- 7) Arquiva items usando o mapa -----------------------------
            // Passa o mapa como 2 arrays paralelos pra fazer o JOIN inline via UNNEST
            if (countMap.length > 0) {
                const oldIds = countMap.map(r => r.old_id);
                const newIds = countMap.map(r => r.new_id);
                await client.query(
                    `INSERT INTO tdb_inventory_count_item_archive
                        (cycle_id, original_item_id, archive_count_id,
                         product, batch, quantity, batch_id,
                         without_label, from_sb8, sb8_saldo_snapshot, created_at)
                     SELECT $1, i.id, m.new_id,
                            i.product, i.batch, i.quantity, i.batch_id,
                            i.without_label, i.from_sb8, i.sb8_saldo_snapshot, i.created_at
                       FROM tdb_inventory_count_item i
                       JOIN UNNEST($2::bigint[], $3::bigint[]) AS m(old_id, new_id)
                         ON m.old_id = i.count_id`,
                    [cycle.id, oldIds, newIds]
                );
            }

            // --- 8) Apaga as linhas das tabelas operacionais ----------------
            // Conferences primeiro (sem CASCADE dependente); depois counts
            // (CASCADE apaga items automaticamente)
            await client.query(
                `DELETE FROM tdb_inventory_conference c
                   USING db_street s
                  WHERE s.id = c.street_id AND s.branch_id = $1`,
                [branchId]
            );
            await client.query(
                `DELETE FROM tdb_inventory_count c
                   USING db_street s
                  WHERE s.id = c.street_id AND s.branch_id = $1`,
                [branchId]
            );

            await client.query('COMMIT');
            return cycle;

        } catch (err) {
            try { await client.query('ROLLBACK'); } catch {}
            throw err;
        } finally {
            client.release();
        }
    },

    // ------------------------------------------------------------------------
    // CANCEL — reverte tudo pro estado pré-ciclo (transacional)
    // ------------------------------------------------------------------------

    /**
     * Cancela o ciclo. Em transação:
     *   1. Valida que o ciclo está active
     *   2. Apaga quaisquer leituras feitas DURANTE o ciclo (foram feitas
     *      depois do create, então nunca estiveram arquivadas)
     *   3. Restaura counts + items + conferences do archive de volta pras
     *      tabelas operacionais (ignora o ID original, gera IDs novos)
     *   4. Descongela o sync do Protheus
     *   5. Marca ciclo como 'cancelled'
     *
     * As linhas arquivadas ficam no archive pra auditoria (sempre
     * permanecem). O archive_count_id continua apontando pra count_archive
     * mesmo depois do cancel — não mexemos nisso.
     */
    async cancel({ cycleId, userId }) {
        const client = await db.getClient();
        try {
            await client.query('BEGIN');

            const { rows: [cycle] } = await client.query(
                `SELECT id, branch_id, status FROM tdb_inventory_cycle
                  WHERE id = $1 FOR UPDATE`,
                [cycleId]
            );
            if (!cycle) {
                throw this._domainError(404, 'cycle_not_found', 'Ciclo não encontrado.');
            }
            if (cycle.status !== 'active') {
                throw this._domainError(409, 'cycle_not_active',
                    `Ciclo está "${cycle.status}" — só ciclos active podem ser cancelados.`);
            }

            // --- Apaga leituras feitas durante o ciclo ---------------------
            // (CASCADE cuida dos items; conferences in-progress também somem)
            await client.query(
                `DELETE FROM tdb_inventory_conference c
                   USING db_street s
                  WHERE s.id = c.street_id AND s.branch_id = $1`,
                [cycle.branch_id]
            );
            await client.query(
                `DELETE FROM tdb_inventory_count c
                   USING db_street s
                  WHERE s.id = c.street_id AND s.branch_id = $1`,
                [cycle.branch_id]
            );

            // --- Restaura counts, mapeando archive_id → new_id -------------
            // Preciso do mapeamento confiável pra restaurar os items depois
            // apontando pros IDs novos. Como RETURNING + ORDER BY em paralelo
            // é frágil, faço um por um (volume baixo por ciclo — algumas
            // dezenas, no máximo centenas).
            const { rows: archiveCounts } = await client.query(
                `SELECT id AS archive_id, street_id, user_id, count_number,
                        status, started_at, finalized_at
                   FROM tdb_inventory_count_archive
                  WHERE cycle_id = $1
                  ORDER BY id`,
                [cycle.id]
            );

            // Mapa archive_id → new_id
            const idMap = new Map();
            for (const ac of archiveCounts) {
                const { rows: [newRow] } = await client.query(
                    `INSERT INTO tdb_inventory_count
                        (street_id, user_id, count_number, status,
                         started_at, finalized_at)
                     VALUES ($1, $2, $3, $4, $5, $6)
                     RETURNING id`,
                    [ac.street_id, ac.user_id, ac.count_number,
                     ac.status, ac.started_at, ac.finalized_at]
                );
                idMap.set(String(ac.archive_id), newRow.id);
            }

            // --- Restaura items apontando pros novos counts ----------------
            if (idMap.size > 0) {
                const archiveIds = [...idMap.keys()].map(Number);
                const newIds     = [...idMap.values()];
                await client.query(
                    `INSERT INTO tdb_inventory_count_item
                        (count_id, product, batch, quantity, batch_id,
                         without_label, from_sb8, sb8_saldo_snapshot, created_at)
                     SELECT m.new_id, i.product, i.batch, i.quantity, i.batch_id,
                            i.without_label, i.from_sb8, i.sb8_saldo_snapshot, i.created_at
                       FROM tdb_inventory_count_item_archive i
                       JOIN UNNEST($1::bigint[], $2::bigint[]) AS m(archive_id, new_id)
                         ON m.archive_id = i.archive_count_id
                      WHERE i.cycle_id = $3`,
                    [archiveIds, newIds, cycle.id]
                );
            }

            // --- Restaura conferences --------------------------------------
            await client.query(
                `INSERT INTO tdb_inventory_conference
                    (street_id, product, batch, batch_id,
                     quantity_c1, quantity_c2, quantity_c3, final_quantity,
                     divergence_type, without_label, sb8_saldo_snapshot,
                     conferred_by, conferred_at, applied_at, applied_by)
                 SELECT street_id, product, batch, batch_id,
                        quantity_c1, quantity_c2, quantity_c3, final_quantity,
                        divergence_type, without_label, sb8_saldo_snapshot,
                        conferred_by, conferred_at, applied_at, applied_by
                   FROM tdb_inventory_conference_archive
                  WHERE cycle_id = $1`,
                [cycle.id]
            );

            // --- Descongela sync + marca ciclo como cancelled --------------
            await client.query(
                `UPDATE db_branch SET sync_frozen_at = NULL WHERE id = $1`,
                [cycle.branch_id]
            );
            const { rows: [updated] } = await client.query(
                `UPDATE tdb_inventory_cycle
                    SET status       = 'cancelled',
                        cancelled_at = NOW(),
                        cancelled_by = $2
                  WHERE id = $1
                  RETURNING id, branch_id, status, cancelled_at, cancelled_by`,
                [cycle.id, userId]
            );

            await client.query('COMMIT');
            return updated;

        } catch (err) {
            try { await client.query('ROLLBACK'); } catch {}
            throw err;
        } finally {
            client.release();
        }
    },

    // ------------------------------------------------------------------------
    // FINALIZE — encerra o ciclo aplicando o inventário (sub-entrega 2b)
    // ------------------------------------------------------------------------

    /**
     * Preview do que acontece se o ciclo for finalizado agora. Devolve um
     * resumo pro frontend confirmar antes do ato: quantas faixas têm
     * conferência pendente de apply, quantas não têm conferência alguma
     * (ficarão intocadas), e quantas estão prontas pra aplicar.
     *
     * Use este GET antes do POST /finalize pra mostrar modal informativo.
     */
    async finalizePreview(cycleId) {
        const { rows: [cycle] } = await db.query(
            `SELECT id, branch_id, status FROM tdb_inventory_cycle WHERE id = $1`,
            [cycleId]
        );
        if (!cycle) {
            throw this._domainError(404, 'cycle_not_found', 'Ciclo não encontrado.');
        }
        if (cycle.status !== 'active') {
            throw this._domainError(409, 'cycle_not_active',
                `Ciclo está "${cycle.status}" — só ciclos active podem ser finalizados.`);
        }

        // Conta faixas por estado dentro da filial:
        //   - streets_with_pending_apply : conferência existe + applied_at IS NULL
        //   - streets_already_applied    : conferência existe + applied_at IS NOT NULL
        //   - streets_no_conference      : faixa não tem conferência alguma
        const { rows: [stats] } = await db.query(
            `WITH per_street AS (
                SELECT s.id AS street_id,
                       COUNT(c.*) FILTER (WHERE c.applied_at IS NULL)     AS pending,
                       COUNT(c.*) FILTER (WHERE c.applied_at IS NOT NULL) AS applied
                  FROM db_street s
             LEFT JOIN tdb_inventory_conference c ON c.street_id = s.id
                 WHERE s.branch_id = $1 AND s.active = true
              GROUP BY s.id
             )
             SELECT
                 COUNT(*)                                              AS total_streets,
                 COUNT(*) FILTER (WHERE pending > 0)                   AS streets_with_pending_apply,
                 COUNT(*) FILTER (WHERE applied > 0 AND pending = 0)   AS streets_already_applied,
                 COUNT(*) FILTER (WHERE pending = 0 AND applied = 0)   AS streets_no_conference
               FROM per_street`,
            [cycle.branch_id]
        );

        return {
            cycle_id:                     cycle.id,
            branch_id:                    cycle.branch_id,
            total_streets:                Number(stats.total_streets || 0),
            streets_with_pending_apply:   Number(stats.streets_with_pending_apply || 0),
            streets_already_applied:      Number(stats.streets_already_applied || 0),
            streets_no_conference:        Number(stats.streets_no_conference || 0)
        };
    },

    /**
     * Encerra o ciclo. Passos:
     *
     *   1. Valida ciclo active
     *   2. Aplica todas as conferências pendentes de todas as faixas da
     *      filial, via ApplyModel.applyBranch. Cada faixa é sua própria
     *      transação — se uma falha, as já aplicadas ficam intactas.
     *   3. Se ALGUMA falhou, NÃO finaliza o ciclo — devolve 409 com o
     *      detalhe pra Admin resolver manualmente. Ciclo continua active,
     *      Protheus continua congelado, operações continuam bloqueadas.
     *   4. Se tudo OK: descongela sync Protheus + destrava operações
     *      (via UPDATE do ciclo pra 'finished') numa transação própria.
     *
     * Observação importante sobre a "sobreposição total": faixas que NÃO
     * tiveram conferência (porque não foram contadas) ficam INTOCADAS pelo
     * applyStreet. Isso é intencional — sem conferência registrada, o
     * sistema não tem base pra dizer "esse estoque não existe mais".
     * A finalizePreview reporta essas faixas pra Admin poder decidir se
     * segue ou cancela o ciclo.
     *
     * applyModel é injetado pra evitar ciclo de dependências Node e manter
     * esse model testável — o controller passa `require('./inventoryApplyModel')`.
     */
    async finalize({ cycleId, userId, applyModel }) {
        // --- 1) Valida e trava o ciclo pra leitura (FOR UPDATE) ----------
        // Usa getClient pra pegar a row lock antes de qualquer trabalho.
        const checkClient = await db.getClient();
        let branchId;
        try {
            await checkClient.query('BEGIN');
            const { rows: [cycle] } = await checkClient.query(
                `SELECT id, branch_id, status FROM tdb_inventory_cycle
                  WHERE id = $1 FOR UPDATE`,
                [cycleId]
            );
            if (!cycle) {
                throw this._domainError(404, 'cycle_not_found', 'Ciclo não encontrado.');
            }
            if (cycle.status !== 'active') {
                throw this._domainError(409, 'cycle_not_active',
                    `Ciclo está "${cycle.status}" — só ciclos active podem ser finalizados.`);
            }
            branchId = cycle.branch_id;
            await checkClient.query('COMMIT');
        } catch (err) {
            try { await checkClient.query('ROLLBACK'); } catch {}
            throw err;
        } finally {
            checkClient.release();
        }

        // --- 2) Aplica todas as conferências pendentes da filial ---------
        // ApplyModel.applyBranch já lida com transações por faixa, retry
        // isolado e reporta success/failed. Não envolvemos em transação
        // própria porque applyStreet já gerencia a sua.
        const applyResult = await applyModel.applyBranch(branchId, userId);

        // --- 3) Se alguma faixa falhou, aborta finalize ------------------
        if (applyResult.streets_failed > 0) {
            // Não marcamos o ciclo como finished — Admin vê a lista de
            // falhas no response e decide: resolver manualmente, tentar
            // de novo, ou cancelar o ciclo. Ciclo permanece active +
            // Protheus congelado + operações bloqueadas.
            const err = new Error(
                `${applyResult.streets_failed} faixa(s) falharam no apply. ` +
                `${applyResult.streets_succeeded} aplicaram com sucesso. ` +
                `Resolva as falhas antes de finalizar.`
            );
            err.status    = 409;
            err.errorCode = 'apply_had_failures';
            err.details   = applyResult;
            throw err;
        }

        // --- 4) Finaliza: descongela sync + marca ciclo como finished ----
        // Transação curta, apenas pros 2 UPDATEs que precisam ficar juntos:
        // se um falha (improvável), o ciclo não vira finished "pela metade".
        const finalizeClient = await db.getClient();
        try {
            await finalizeClient.query('BEGIN');

            await finalizeClient.query(
                `UPDATE db_branch SET sync_frozen_at = NULL WHERE id = $1`,
                [branchId]
            );

            const { rows: [updated] } = await finalizeClient.query(
                `UPDATE tdb_inventory_cycle
                    SET status      = 'finished',
                        finished_at = NOW(),
                        finished_by = $2
                  WHERE id = $1
                  RETURNING id, branch_id, status, finished_at, finished_by`,
                [cycleId, userId]
            );

            await finalizeClient.query('COMMIT');

            return {
                cycle: updated,
                apply_summary: {
                    streets_attempted:  applyResult.streets_attempted,
                    streets_succeeded:  applyResult.streets_succeeded
                }
            };
        } catch (err) {
            try { await finalizeClient.query('ROLLBACK'); } catch {}
            throw err;
        } finally {
            finalizeClient.release();
        }
    },

    // ------------------------------------------------------------------------
    // Helper
    // ------------------------------------------------------------------------
    _domainError(status, code, message) {
        const err = new Error(message);
        err.status    = status;
        err.errorCode = code;
        return err;
    }
};

module.exports = InventoryCycleModel;
