// ============================================================================
// controllers/gerencialController.js
// ============================================================================
const GerencialModel = require('../models/gerencialModel');
const AuditLogModel  = require('../models/auditLogModel');

const VALID_ACTIONS = ['CRIACAO', 'ALTERACAO', 'EXCLUSAO'];
const VALID_ENTITIES = ['Filiais', 'Faixas', 'Máquinas', 'Caminhões', 'Lotes', 'Usuários'];

const gerencialController = {

    /**
     * GET /api/gerencial/kpis?days=7|30|90&branch_id=
     */
    async kpis(req, res) {
        try {
            const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
            const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
            const data = await GerencialModel.kpis({ days, branchId });
            return res.json(data);
        } catch (err) {
            console.error('[gerencial.kpis]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/gerencial/occupancy?branch_id=
     */
    async occupancy(req, res) {
        try {
            const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
            if (!branchId) {
                return res.status(400).json({ error: 'branch_id é obrigatório.' });
            }
            const data = await GerencialModel.occupancy({ branchId });
            return res.json(data);
        } catch (err) {
            console.error('[gerencial.occupancy]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/gerencial/audit?entity_type=&action=&from=&to=&limit=
     */
    async audit(req, res) {
        try {
            const { entity_type, action, from, to, limit } = req.query;
            if (entity_type && !VALID_ENTITIES.includes(entity_type)) {
                return res.status(400).json({ error: `entity_type inválido. Válidos: ${VALID_ENTITIES.join(', ')}.` });
            }
            if (action && !VALID_ACTIONS.includes(action)) {
                return res.status(400).json({ error: `action inválido. Válidos: ${VALID_ACTIONS.join(', ')}.` });
            }
            const events = await AuditLogModel.list({
                entityType: entity_type || null, action: action || null,
                from: from || null, to: to || null, limit
            });
            return res.json({ events, total: events.length });
        } catch (err) {
            console.error('[gerencial.audit]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};

module.exports = gerencialController;
