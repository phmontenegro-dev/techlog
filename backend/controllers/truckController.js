// ============================================================================
// controllers/truckController.js
// ============================================================================
const TruckModel = require('../models/truckModel');
const { logAudit } = require('../utils/audit');

// Aceita placa antiga (AAA0000) e Mercosul (AAA0A00).
const PLATE_RE = /^[A-Z]{3}[0-9][0-9A-Z][0-9]{2}$/;

const truckController = {

    async list(req, res) {
        try {
            const includeInactive = req.query.includeInactive === 'true';
            const plateLike       = req.query.plate ? req.query.plate.trim().toUpperCase() : null;
            const trucks = await TruckModel.list({ includeInactive, plateLike });
            return res.json({ trucks, total: trucks.length });
        } catch (err) {
            console.error('[trucks.list]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async getById(req, res) {
        try {
            const truck = await TruckModel.findById(req.params.id);
            if (!truck) return res.status(404).json({ error: 'Caminhão não encontrado.' });
            return res.json({ truck });
        } catch (err) {
            console.error('[trucks.getById]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async create(req, res) {
        try {
            const { truck_plate, truck_driver,
                    truck_model, truck_capacity } = req.body || {};

            if (!truck_plate) {
                return res.status(400).json({ error: 'truck_plate é obrigatório.' });
            }
            const plate = TruckModel.normalizePlate(truck_plate);
            if (!PLATE_RE.test(plate)) {
                return res.status(400).json({
                    error: 'Placa inválida. Aceita AAA0000 (antiga) ou AAA0A00 (Mercosul).'
                });
            }

            const existing = await TruckModel.findByPlate(plate);
            if (existing) {
                return res.status(409).json({
                    error: 'Caminhão já cadastrado com essa placa.',
                    id: existing.id
                });
            }

            if (truck_capacity !== undefined && truck_capacity !== null) {
                if (isNaN(truck_capacity) || Number(truck_capacity) < 0) {
                    return res.status(400).json({
                        error: 'truck_capacity deve ser numérico e não-negativo.'
                    });
                }
            }

            const truck = await TruckModel.create({
                truck_plate: plate, truck_driver, truck_model, truck_capacity
            });
            await logAudit(req, { action: 'CRIACAO', entityType: 'Caminhões',
                entityId: truck.id, label: truck.truck_plate });
            return res.status(201).json({ message: 'Caminhão criado.', truck });
        } catch (err) {
            console.error('[trucks.create]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    async update(req, res) {
        try {
            const { truck_driver, truck_model, truck_capacity, active } = req.body || {};

            if (truck_capacity !== undefined && truck_capacity !== null) {
                if (isNaN(truck_capacity) || Number(truck_capacity) < 0) {
                    return res.status(400).json({
                        error: 'truck_capacity deve ser numérico e não-negativo.'
                    });
                }
            }

            const updated = await TruckModel.update(req.params.id, {
                truck_driver, truck_model, truck_capacity, active
            });
            if (!updated) return res.status(404).json({ error: 'Caminhão não encontrado.' });
            await logAudit(req, { action: 'ALTERACAO', entityType: 'Caminhões',
                entityId: updated.id, label: updated.truck_plate });
            return res.json({ truck: updated });
        } catch (err) {
            console.error('[trucks.update]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async remove(req, res) {
        try {
            const truck = await TruckModel.findById(req.params.id);
            const ok = await TruckModel.deactivate(req.params.id);
            if (!ok) return res.status(404).json({ error: 'Caminhão não encontrado.' });
            await logAudit(req, { action: 'EXCLUSAO', entityType: 'Caminhões',
                entityId: req.params.id, label: truck?.truck_plate });
            return res.json({ message: 'Caminhão desativado.' });
        } catch (err) {
            console.error('[trucks.remove]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};

module.exports = truckController;
