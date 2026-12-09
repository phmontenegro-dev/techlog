// ============================================================================
// controllers/inventoryLookupController.js
// Endpoint que responde ao "BIPA UM LOTE" — bate em db_batch e db_sb8 e
// devolve tudo que sabe daquele lote.
// ============================================================================
const LookupModel = require('../models/inventoryLookupModel');

module.exports = {
    async lookup(req, res) {
        try {
            const batchCode = String(req.params.code || '').trim();
            if (!batchCode) {
                return res.status(400).json({ error: 'código do lote é obrigatório.' });
            }
            const result = await LookupModel.lookupByBatch(batchCode);
            return res.json(result);
        } catch (err) {
            console.error('[inventory.lookup]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};
