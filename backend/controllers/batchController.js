// ============================================================================
// controllers/batchController.js
// ============================================================================
const BatchModel = require('../models/batchModel');
const { logAudit } = require('../utils/audit');
const { isValidNonNegativeIntegerQuantity } = require('../utils/quantity');

const batchController = {

    /**
     * GET /api/batches?q=LOTE&product=PROD001&onlyStock=true
     */
    async list(req, res) {
        try {
            const q         = req.query.q || null;
            const product   = req.query.product || null;
            const onlyStock = req.query.onlyStock === 'true';
            const batches = await BatchModel.list({ q, product, onlyStock });
            return res.json({ batches, total: batches.length });
        } catch (err) {
            console.error('[batches.list]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async getById(req, res) {
        try {
            const batch = await BatchModel.findById(req.params.id);
            if (!batch) return res.status(404).json({ error: 'Lote não encontrado.' });
            return res.json({ batch });
        } catch (err) {
            console.error('[batches.getById]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * POST /api/batches
     * Body: { batch, product, quantity? }
     */
    async create(req, res) {
        try {
            const { batch, product, quantity = 0 } = req.body || {};
            if (!batch || !product) {
                return res.status(400).json({
                    error: 'batch e product são obrigatórios.'
                });
            }
            if (!isValidNonNegativeIntegerQuantity(quantity)) {
                return res.status(400).json({
                    error: 'quantity deve ser um número inteiro maior ou igual a zero.'
                });
            }
            if (existing) {
                return res.status(409).json({
                    error: 'Já existe lote com essa combinação (product + batch).',
                    id: existing.id,
                    current_quantity: existing.quantity
                });
            }

            const created = await BatchModel.create({ batch, product, quantity });
            await logAudit(req, { action: 'CRIACAO', entityType: 'Lotes',
                entityId: created.id, label: `${product}/${batch}` });
            return res.status(201).json({ message: 'Lote criado.', batch: created });
        } catch (err) {
            console.error('[batches.create]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    /**
     * PUT /api/batches/:id  — atualiza SÓ quantity
     * Body: { quantity }
     */
    async update(req, res) {
        try {
            const { quantity } = req.body || {};
            if (quantity === undefined) {
                return res.status(400).json({
                    error: 'Apenas quantity pode ser atualizado.'
                });
            }
            if (!isValidNonNegativeIntegerQuantity(quantity)) {
                return res.status(400).json({
                    error: 'quantity deve ser um número inteiro maior ou igual a zero.'
                });
            }
            if (!updated) return res.status(404).json({ error: 'Lote não encontrado.' });
            await logAudit(req, { action: 'ALTERACAO', entityType: 'Lotes',
                entityId: updated.id, label: `${updated.product}/${updated.batch}` });
            return res.json({ batch: updated });
        } catch (err) {
            console.error('[batches.update]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }

    // Sem `remove`: lotes não são deletáveis. Se preciso "esconder" da UI,
    // filtre por onlyStock=true no list.
};

module.exports = batchController;
