// ============================================================================
// controllers/streetController.js
// ============================================================================
const StreetModel = require('../models/streetModel');
const BranchModel = require('../models/branchModel');
const { logAudit } = require('../utils/audit');

const streetController = {

    /**
     * GET /api/streets?branch_id=1&includeInactive=false
     */
    async list(req, res) {
        try {
            const branchId        = req.query.branch_id ? parseInt(req.query.branch_id, 10) : null;
            const includeInactive = req.query.includeInactive === 'true';
            const streets = await StreetModel.list({ branchId, includeInactive });
            return res.json({ streets, total: streets.length });
        } catch (err) {
            console.error('[streets.list]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async getById(req, res) {
        try {
            const street = await StreetModel.findById(req.params.id);
            if (!street) return res.status(404).json({ error: 'Faixa não encontrada.' });
            return res.json({ street });
        } catch (err) {
            console.error('[streets.getById]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async create(req, res) {
        try {
            const { branch_id, street_name, zone } = req.body || {};
            if (!branch_id || !street_name) {
                return res.status(400).json({
                    error: 'branch_id e street_name são obrigatórios.'
                });
            }

            // Confere que a filial existe e está ativa (evita FK error feio)
            const branch = await BranchModel.findById(branch_id);
            if (!branch) return res.status(404).json({ error: 'Filial não encontrada.' });
            if (!branch.active) {
                return res.status(400).json({
                    error: 'Não é possível criar faixa em filial inativa.'
                });
            }

            // Confere duplicidade na mesma filial
            const dup = await StreetModel.findByNameInBranch(branch_id, street_name);
            if (dup) {
                return res.status(409).json({
                    error: 'Já existe faixa com esse nome nessa filial.',
                    id: dup.id
                });
            }

            const street = await StreetModel.create({ branch_id, street_name, zone });
            await logAudit(req, { action: 'CRIACAO', entityType: 'Faixas',
                entityId: street.id, label: street.street_name });
            return res.status(201).json({ message: 'Faixa criada.', street });
        } catch (err) {
            console.error('[streets.create]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    async update(req, res) {
        try {
            const { street_name, zone, active } = req.body || {};
            const updated = await StreetModel.update(req.params.id, { street_name, zone, active });
            if (!updated) return res.status(404).json({ error: 'Faixa não encontrada.' });
            await logAudit(req, { action: 'ALTERACAO', entityType: 'Faixas',
                entityId: updated.id, label: updated.street_name });
            return res.json({ street: updated });
        } catch (err) {
            // Postgres: violação de unique constraint = code 23505
            if (err.code === '23505') {
                return res.status(409).json({
                    error: 'Já existe faixa com esse nome nessa filial.'
                });
            }
            console.error('[streets.update]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async remove(req, res) {
        try {
            const street = await StreetModel.findById(req.params.id);
            const ok = await StreetModel.deactivate(req.params.id);
            if (!ok) return res.status(404).json({ error: 'Faixa não encontrada.' });
            await logAudit(req, { action: 'EXCLUSAO', entityType: 'Faixas',
                entityId: req.params.id, label: street?.street_name });
            return res.json({ message: 'Faixa desativada.' });
        } catch (err) {
            console.error('[streets.remove]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};

module.exports = streetController;
