// ============================================================================
// controllers/branchController.js
// ============================================================================
const BranchModel = require('../models/branchModel');
const UserBranchModel = require('../models/userBranchModel');
const { logAudit } = require('../utils/audit');

const branchController = {

    async list(req, res) {
        try {
            const includeInactive = req.query.includeInactive === 'true';
            const branches = await BranchModel.list({ includeInactive });
            return res.json({ branches, total: branches.length });
        } catch (err) {
            console.error('[branches.list]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/branches/mine
     * Filiais que o usuário logado pode acessar. Administrador = todas as
     * ativas automaticamente. Demais roles = só as vinculadas.
     * Usado pela tela de seleção de unidade, logo após o login.
     */
    async mine(req, res) {
        try {
            const branches = await UserBranchModel.accessibleBranches(
                req.user.userId, req.user.role
            );
            return res.json({ branches, total: branches.length, role: req.user.role });
        } catch (err) {
            console.error('[branches.mine]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async getById(req, res) {
        try {
            const branch = await BranchModel.findById(req.params.id);
            if (!branch) return res.status(404).json({ error: 'Filial não encontrada.' });
            return res.json({ branch });
        } catch (err) {
            console.error('[branches.getById]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async create(req, res) {
        try {
            const { branch_code, branch_name, branch_doc,
                    protheus_code, plant_address } = req.body || {};

            if (!branch_code || !branch_name) {
                return res.status(400).json({
                    error: 'branch_code e branch_name são obrigatórios.'
                });
            }

            const existing = await BranchModel.findByCode(branch_code);
            if (existing) {
                return res.status(409).json({
                    error: 'Já existe filial com esse branch_code.',
                    id: existing.id
                });
            }

            const branch = await BranchModel.create({
                branch_code, branch_name, branch_doc, protheus_code, plant_address
            });
            await logAudit(req, { action: 'CRIACAO', entityType: 'Filiais',
                entityId: branch.id, label: branch.branch_name });
            return res.status(201).json({ message: 'Filial criada.', branch });
        } catch (err) {
            console.error('[branches.create]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    async update(req, res) {
        try {
            const { branch_name, branch_doc, protheus_code,
                    plant_address, active } = req.body || {};

            const updated = await BranchModel.update(req.params.id, {
                branch_name, branch_doc, protheus_code, plant_address, active
            });
            if (!updated) return res.status(404).json({ error: 'Filial não encontrada.' });
            await logAudit(req, { action: 'ALTERACAO', entityType: 'Filiais',
                entityId: updated.id, label: updated.branch_name });
            return res.json({ branch: updated });
        } catch (err) {
            console.error('[branches.update]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async remove(req, res) {
        try {
            const branch = await BranchModel.findById(req.params.id);
            const ok = await BranchModel.deactivate(req.params.id);
            if (!ok) return res.status(404).json({ error: 'Filial não encontrada.' });
            await logAudit(req, { action: 'EXCLUSAO', entityType: 'Filiais',
                entityId: req.params.id, label: branch?.branch_name });
            return res.json({ message: 'Filial desativada.' });
        } catch (err) {
            console.error('[branches.remove]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};

module.exports = branchController;
