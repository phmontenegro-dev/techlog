// ============================================================================
// controllers/machineController.js
// ============================================================================
const MachineModel = require('../models/machineModel');
const { logAudit } = require('../utils/audit');
const BranchModel  = require('../models/branchModel');

const machineController = {

    async list(req, res) {
        try {
            const branchId        = req.query.branch_id ? parseInt(req.query.branch_id, 10) : null;
            const includeInactive = req.query.includeInactive === 'true';
            const machines = await MachineModel.list({ branchId, includeInactive });
            return res.json({ machines, total: machines.length });
        } catch (err) {
            console.error('[machines.list]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async getById(req, res) {
        try {
            const machine = await MachineModel.findById(req.params.id);
            if (!machine) return res.status(404).json({ error: 'Máquina não encontrada.' });
            return res.json({ machine });
        } catch (err) {
            console.error('[machines.getById]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async create(req, res) {
        try {
            const { branch_id, machine_name } = req.body || {};
            if (!branch_id || !machine_name) {
                return res.status(400).json({
                    error: 'branch_id e machine_name são obrigatórios.'
                });
            }

            const branch = await BranchModel.findById(branch_id);
            if (!branch) return res.status(404).json({ error: 'Filial não encontrada.' });
            if (!branch.active) {
                return res.status(400).json({
                    error: 'Não é possível criar máquina em filial inativa.'
                });
            }

            const dup = await MachineModel.findByNameInBranch(branch_id, machine_name);
            if (dup) {
                return res.status(409).json({
                    error: 'Já existe máquina com esse nome nessa filial.',
                    id: dup.id
                });
            }

            const machine = await MachineModel.create({ branch_id, machine_name });
            await logAudit(req, { action: 'CRIACAO', entityType: 'Máquinas',
                entityId: machine.id, label: machine.machine_name });
            return res.status(201).json({ message: 'Máquina criada.', machine });
        } catch (err) {
            console.error('[machines.create]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    async update(req, res) {
        try {
            const { machine_name, active } = req.body || {};
            const updated = await MachineModel.update(req.params.id, { machine_name, active });
            if (!updated) return res.status(404).json({ error: 'Máquina não encontrada.' });
            await logAudit(req, { action: 'ALTERACAO', entityType: 'Máquinas',
                entityId: updated.id, label: updated.machine_name });
            return res.json({ machine: updated });
        } catch (err) {
            if (err.code === '23505') {
                return res.status(409).json({
                    error: 'Já existe máquina com esse nome nessa filial.'
                });
            }
            console.error('[machines.update]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async remove(req, res) {
        try {
            const machine = await MachineModel.findById(req.params.id);
            const ok = await MachineModel.deactivate(req.params.id);
            if (!ok) return res.status(404).json({ error: 'Máquina não encontrada.' });
            await logAudit(req, { action: 'EXCLUSAO', entityType: 'Máquinas',
                entityId: req.params.id, label: machine?.machine_name });
            return res.json({ message: 'Máquina desativada.' });
        } catch (err) {
            console.error('[machines.remove]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};

module.exports = machineController;
