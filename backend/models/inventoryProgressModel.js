// ============================================================================
// models/inventoryProgressModel.js
// Lê a view v_inventory_progress. Uma linha por faixa ativa, com todos os
// contadores prontos pro frontend pintar o "semáforo" da tela de acompanhamento.
// ============================================================================
const db = require('../config/database');

const InventoryProgressModel = {

    /**
     * Progresso agregado por faixa. Filtros opcionais:
     *   - branchId : filtra por filial
     *   - state    : filtra por estado agregado da faixa
     *                'not_started' | 'in_progress' | 'ready_to_confer' |
     *                'conferred'   | 'applied'
     * O `state` é derivado das colunas base — deixo a lógica aqui pra não
     * poluir a view.
     */
    async list({ branchId = null, state = null } = {}) {
        const conds  = [];
        const params = [];
        if (branchId) { params.push(branchId); conds.push(`branch_id = $${params.length}`); }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

        const { rows } = await db.query(
            `SELECT * FROM v_inventory_progress ${where}
              ORDER BY branch_name, street_name`,
            params
        );

        const enriched = rows.map(r => ({
            ...r,
            state: deriveState(r)
        }));

        return state
            ? enriched.filter(r => r.state === state)
            : enriched;
    },

    /**
     * Resumo agregado por filial. Útil pro dashboard top-level.
     */
    async summaryByBranch({ branchId = null } = {}) {
        const conds  = [];
        const params = [];
        if (branchId) { params.push(branchId); conds.push(`branch_id = $${params.length}`); }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

        const { rows } = await db.query(
            `SELECT branch_id, branch_code, branch_name,
                    COUNT(*)                                                              AS total_streets,
                    COUNT(*) FILTER (WHERE count_1_done > 0)                              AS with_c1,
                    COUNT(*) FILTER (WHERE count_2_done > 0)                              AS with_c2,
                    COUNT(*) FILTER (WHERE count_3_done > 0)                              AS with_c3,
                    COUNT(*) FILTER (WHERE has_in_progress)                               AS in_progress,
                    COUNT(*) FILTER (WHERE conference_state = 'pending')                  AS pending_conference,
                    COUNT(*) FILTER (WHERE apply_state = 'complete')                      AS fully_applied
               FROM v_inventory_progress ${where}
              GROUP BY branch_id, branch_code, branch_name
              ORDER BY branch_name`,
            params
        );
        return rows;
    }
};

function deriveState(r) {
    if (r.apply_state === 'complete')        return 'applied';
    if (r.conference_state === 'complete' ||
        r.conference_state === 'pending')    return r.apply_state === 'partial'
                                                    ? 'partially_applied'
                                                    : 'conferred';
    if (r.total_counts_finalized >= 2)       return 'ready_to_confer';
    if (r.total_counts_finalized > 0 ||
        r.has_in_progress)                   return 'in_progress';
    return 'not_started';
}

module.exports = InventoryProgressModel;
