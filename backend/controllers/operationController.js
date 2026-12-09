// ============================================================================
// controllers/operationController.js
// ============================================================================
const DraftModel    = require('../models/operationDraftModel');
const FinalizeModel = require('../models/operationFinalizeModel');
const StreetModel   = require('../models/streetModel');
const BranchModel   = require('../models/branchModel');
const MachineModel  = require('../models/machineModel');
const TruckModel    = require('../models/truckModel');

// Valida FKs contextuais existentes e ativos
async function ensureExists(kind, id) {
    if (!id) return;
    const models = {
        street:  StreetModel,
        branch:  BranchModel,
        machine: MachineModel,
        truck:   TruckModel
    };
    const found = await models[kind].findById(id);
    if (!found) {
        throw Object.assign(new Error(`${kind} ${id} não encontrado.`),
            { status: 404 });
    }
    if (found.active === false) {
        throw Object.assign(new Error(`${kind} ${id} está inativo.`),
            { status: 400 });
    }
}

const operationController = {

    /**
     * POST /api/operations
     * Body: { operation_type, ...campos do início... }
     * Campos por tipo (ver REQUIRED.start no model):
     *   ENDERECAMENTO: op_doc, machine_id
     *   RECEBIMENTO:   nf_doc, truck_id
     *   MOVIMENTACAO:  street_origin_id
     *   SEPARACAO:     street_origin_id
     *   EXPEDICAO:     street_origin_id
     *
     * O branch_id é derivado (da street_origin_id, ou da machine_id, ou
     * da machine que recebeu — sempre pode vir explícito também).
     */
    async start(req, res) {
        try {
            const b = req.body || {};
            const { operation_type } = b;

            if (!DraftModel.OPERATION_TYPES.includes(operation_type)) {
                return res.status(400).json({
                    error: `operation_type inválido. Valores: ${DraftModel.OPERATION_TYPES.join(', ')}.`
                });
            }

            // Campos obrigatórios pra START desse tipo
            const missing = DraftModel.REQUIRED.start[operation_type]
                .filter(f => b[f] === undefined || b[f] === null || b[f] === '');
            if (missing.length > 0) {
                return res.status(400).json({
                    error: `Campos obrigatórios ausentes pra ${operation_type}: ${missing.join(', ')}.`,
                    code: 'missing_start_fields',
                    missing
                });
            }

            // Valida FKs
            await ensureExists('street',  b.street_origin_id);
            await ensureExists('machine', b.machine_id);
            await ensureExists('truck',   b.truck_id);

            // Descobre branch_id — vem explícito, ou derivado da faixa/máquina
            let branchId = b.branch_id;
            if (!branchId) {
                if (b.street_origin_id) {
                    const s = await StreetModel.findById(b.street_origin_id);
                    branchId = s.branch_id;
                } else if (b.machine_id) {
                    const m = await MachineModel.findById(b.machine_id);
                    branchId = m.branch_id;
                }
            }
            if (!branchId) {
                return res.status(400).json({
                    error: 'branch_id é necessário — envie explicitamente ou informe street_origin_id/machine_id.'
                });
            }

            // Impede duas in_progress do mesmo tipo pro mesmo usuário
            const existing = await DraftModel.findInProgress(req.user.userId, operation_type);
            if (existing) {
                return res.status(409).json({
                    error: `Você já tem uma sessão de ${operation_type} em andamento.`,
                    code: 'already_in_progress',
                    draft_id: existing.id
                });
            }

            const draft = await DraftModel.create({
                operation_type,
                user_id:               req.user.userId,
                branch_id:             branchId,
                machine_id:            b.machine_id || null,
                truck_id:              b.truck_id || null,
                street_origin_id:      b.street_origin_id || null,
                street_destination_id: null,   // pra ser preenchido no finalize
                op_doc:                b.op_doc || null,
                nf_doc:                b.nf_doc || null
            });
            const full = await DraftModel.findById(draft.id);
            return res.status(201).json({ message: 'Operação iniciada.', draft: full });
        } catch (err) {
            if (err.status) return res.status(err.status).json({ error: err.message });
            // exclusion_violation — corrida entre duas requests concorrentes
            if (err.code === '23P01') {
                return res.status(409).json({
                    error: 'Já existe sessão in_progress desse tipo pra você.',
                    code: 'already_in_progress'
                });
            }
            console.error('[operations.start]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    async getById(req, res) {
        try {
            const draft = await DraftModel.findById(req.params.id);
            if (!draft) return res.status(404).json({ error: 'Sessão não encontrada.' });
            const items = await DraftModel.listItems(req.params.id);
            return res.json({ draft, items });
        } catch (err) {
            console.error('[operations.getById]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async list(req, res) {
        try {
            const drafts = await DraftModel.list({
                userId:        req.query.user_id  || null,
                operationType: req.query.type     || null,
                status:        req.query.status   || null,
                branchId:      req.query.branch_id || null
            });
            return res.json({ drafts, total: drafts.length });
        } catch (err) {
            console.error('[operations.list]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * POST /api/operations/:id/items
     */
    async addItem(req, res) {
        try {
            const draft = await DraftModel.findById(req.params.id);
            if (!draft) return res.status(404).json({ error: 'Sessão não encontrada.' });
            if (draft.status !== 'in_progress') {
                return res.status(400).json({
                    error: 'Só é possível adicionar itens em sessão in_progress.'
                });
            }
            const isOwner = String(draft.user_id) === String(req.user.userId);
            const isAdmin = req.user.role === 'Administrador';
            if (!isOwner && !isAdmin) {
                return res.status(403).json({ error: 'Apenas dono ou Administrador.' });
            }

            const item = await DraftModel.addItem(req.params.id, req.body || {});
            const sourced = item.from_sb8
                ? { source: 'sb8_product', note: 'Produto puxado do db_sb8.' }
                : { source: 'manual', note: 'Produto informado (lote não existe em SB8).' };
            return res.status(201).json({ item, sourced });
        } catch (err) {
            if (err.status)         return res.status(err.status).json({ error: err.message, code: err.errorCode });
            if (err.code === '23505') {
                return res.status(409).json({
                    error: 'Esse lote já foi adicionado nessa sessão.',
                    code:  'batch_already_in_session'
                });
            }
            console.error('[operations.addItem]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    async updateItem(req, res) {
        try {
            const { quantity } = req.body || {};
            if (quantity === undefined || isNaN(quantity) || Number(quantity) <= 0) {
                return res.status(400).json({ error: 'quantity inválido.' });
            }
            const draft = await DraftModel.findById(req.params.id);
            if (!draft) return res.status(404).json({ error: 'Sessão não encontrada.' });
            if (draft.status !== 'in_progress') {
                return res.status(400).json({ error: 'Sessão não está in_progress.' });
            }
            const isOwner = String(draft.user_id) === String(req.user.userId);
            const isAdmin = req.user.role === 'Administrador';
            if (!isOwner && !isAdmin) return res.status(403).json({ error: 'Apenas dono ou Administrador.' });

            const item = await DraftModel.getItemById(req.params.itemId);
            if (!item || String(item.draft_id) !== String(req.params.id)) {
                return res.status(404).json({ error: 'Item não pertence a essa sessão.' });
            }
            const updated = await DraftModel.updateItemQuantity(req.params.itemId, quantity);
            return res.json({ item: updated });
        } catch (err) {
            console.error('[operations.updateItem]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async removeItem(req, res) {
        try {
            const draft = await DraftModel.findById(req.params.id);
            if (!draft) return res.status(404).json({ error: 'Sessão não encontrada.' });
            if (draft.status !== 'in_progress') {
                return res.status(400).json({ error: 'Sessão não está in_progress.' });
            }
            const isOwner = String(draft.user_id) === String(req.user.userId);
            const isAdmin = req.user.role === 'Administrador';
            if (!isOwner && !isAdmin) return res.status(403).json({ error: 'Apenas dono ou Administrador.' });

            const item = await DraftModel.getItemById(req.params.itemId);
            if (!item || String(item.draft_id) !== String(req.params.id)) {
                return res.status(404).json({ error: 'Item não pertence a essa sessão.' });
            }
            await DraftModel.removeItem(req.params.itemId);
            return res.json({ message: 'Item removido.' });
        } catch (err) {
            console.error('[operations.removeItem]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * POST /api/operations/:id/finalize
     * Body: campos que faltam pra completar o contexto — ver REQUIRED.finalize
     *   ENDERECAMENTO/RECEBIMENTO/MOVIMENTACAO: street_destination_id
     *   SEPARACAO: machine_id + op_doc
     *   EXPEDICAO: truck_id + nf_doc
     */
    async finalize(req, res) {
        try {
            const draft = await DraftModel.findById(req.params.id);
            if (!draft) return res.status(404).json({ error: 'Sessão não encontrada.' });
            if (draft.status !== 'in_progress') {
                return res.status(400).json({ error: 'Sessão não está in_progress.' });
            }
            const isOwner = String(draft.user_id) === String(req.user.userId);
            const isAdmin = req.user.role === 'Administrador';
            if (!isOwner && !isAdmin) return res.status(403).json({ error: 'Apenas dono ou Administrador.' });

            // Valida payload de finalize
            const b = req.body || {};
            const need = DraftModel.REQUIRED.finalize[draft.operation_type] || [];
            const missing = need.filter(f => b[f] === undefined || b[f] === null || b[f] === '');
            if (missing.length > 0) {
                return res.status(400).json({
                    error: `Campos obrigatórios ausentes pra finalizar ${draft.operation_type}: ${missing.join(', ')}.`,
                    code: 'missing_finalize_fields',
                    missing
                });
            }

            // Valida FKs adicionais
            await ensureExists('street',  b.street_destination_id);
            await ensureExists('machine', b.machine_id);
            await ensureExists('truck',   b.truck_id);

            // Se movimentação, evita origem = destino
            if (draft.operation_type === 'MOVIMENTACAO' &&
                String(draft.street_origin_id) === String(b.street_destination_id)) {
                return res.status(400).json({
                    error: 'Movimentação com mesma origem e destino não faz sentido.',
                    code:  'same_origin_destination'
                });
            }

            // Atualiza campos do finalize no draft (destino, doc, etc.)
            await DraftModel.updateFinalizeFields(req.params.id, {
                street_destination_id: b.street_destination_id,
                machine_id:            b.machine_id,
                truck_id:              b.truck_id,
                op_doc:                b.op_doc,
                nf_doc:                b.nf_doc
            });

            // Materializa
            const result = await FinalizeModel.finalize(req.params.id, req.user.userId);
            return res.json({ message: 'Operação finalizada e registrada.', ...result });
        } catch (err) {
            if (err.status) return res.status(err.status).json({
                error: err.message, code: err.errorCode
            });
            console.error('[operations.finalize]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    async discard(req, res) {
        try {
            const draft = await DraftModel.findById(req.params.id);
            if (!draft) return res.status(404).json({ error: 'Sessão não encontrada.' });
            if (draft.status !== 'in_progress') {
                return res.status(400).json({ error: `Sessão já está ${draft.status}.` });
            }
            const isOwner = String(draft.user_id) === String(req.user.userId);
            const isAdmin = req.user.role === 'Administrador';
            if (!isOwner && !isAdmin) return res.status(403).json({ error: 'Apenas dono ou Administrador.' });

            const result = await DraftModel.discard(req.params.id);
            return res.json({ message: 'Sessão descartada.', draft: result });
        } catch (err) {
            console.error('[operations.discard]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};

module.exports = operationController;
