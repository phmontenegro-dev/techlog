// ============================================================================
// controllers/inventoryProgressController.js
// Indicador de progresso — quantas contagens cada faixa tem, em qual estado.
// ============================================================================
const ProgressModel = require('../models/inventoryProgressModel');

module.exports = {

    /**
     * GET /api/inventory/progress
     * Query: ?branch_id=1&state=not_started
     * Estados possíveis: not_started, in_progress, ready_to_confer,
     *                    conferred, partially_applied, applied
     */
    async list(req, res) {
        try {
            const branchId = req.query.branch_id ? parseInt(req.query.branch_id, 10) : null;
            const state    = req.query.state || null;
            const streets  = await ProgressModel.list({ branchId, state });
            return res.json({ streets, total: streets.length });
        } catch (err) {
            console.error('[inventory.progress.list]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/inventory/progress/summary
     * Query: ?branch_id=1
     * Retorna agregado por filial: total_streets, with_c1, with_c2, etc.
     */
    async summary(req, res) {
        try {
            const branchId = req.query.branch_id ? parseInt(req.query.branch_id, 10) : null;
            const summary  = await ProgressModel.summaryByBranch({ branchId });
            return res.json({ summary });
        } catch (err) {
            console.error('[inventory.progress.summary]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};
