// ============================================================================
// controllers/inventoryApplyController.js
// ============================================================================
const ApplyModel = require('../models/inventoryApplyModel');

module.exports = {

    /**
     * GET /api/inventory/apply/preview/street/:street_id
     * Mostra o que vai ser aplicado antes de rodar.
     */
    async preview(req, res) {
        try {
            const rows = await ApplyModel.previewApply(req.params.street_id);
            const summary = {
                items: rows.length,
                positive: rows.filter(r => Number(r.final_quantity) > 0).length,
                zeroed: rows.filter(r => Number(r.final_quantity) === 0).length
            };
            return res.json({ rows, summary });
        } catch (err) {
            console.error('[inventory.apply.preview]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * POST /api/inventory/apply/street/:street_id
     */
    async applyStreet(req, res) {
        try {
            const result = await ApplyModel.applyStreet(
                req.params.street_id,
                req.user.userId
            );
            return res.status(200).json({
                message: `Inventário aplicado na faixa. ${result.conferences_applied} lotes registrados.`,
                ...result
            });
        } catch (err) {
            if (err.status) {
                return res.status(err.status).json({
                    error: err.message,
                    code: err.errorCode
                });
            }
            console.error('[inventory.apply.applyStreet]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    /**
     * POST /api/inventory/apply/branch/:branch_id
     * Aplica em cascata — cada faixa em sua transação.
     */
    async applyBranch(req, res) {
        try {
            const result = await ApplyModel.applyBranch(
                req.params.branch_id,
                req.user.userId
            );
            const httpStatus = result.streets_failed > 0 ? 207 : 200;
            return res.status(httpStatus).json({
                message: result.streets_failed > 0
                    ? `Aplicação parcial: ${result.streets_succeeded}/${result.streets_attempted} faixas aplicadas.`
                    : `${result.streets_succeeded} faixas aplicadas com sucesso.`,
                ...result
            });
        } catch (err) {
            console.error('[inventory.apply.applyBranch]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    /**
     * GET /api/inventory/apply/history
     * Histórico de aplicações (últimas 50).
     */
    async history(req, res) {
        try {
            const branchId = req.query.branch_id
                ? parseInt(req.query.branch_id, 10)
                : null;
            const limit = req.query.limit
                ? Math.min(500, parseInt(req.query.limit, 10))
                : 50;
            const rows = await ApplyModel.history({ branchId, limit });
            return res.json({ history: rows });
        } catch (err) {
            console.error('[inventory.apply.history]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};
