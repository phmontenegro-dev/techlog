// ============================================================================
// controllers/inventoryCycleController.js
//
// Endpoints REST do ciclo de inventário. O trabalho pesado (transações,
// arquivamento, restauração) está no model — este controller só valida
// request, chama o model e traduz resultados pra HTTP.
// ============================================================================
const CycleModel  = require('../models/inventoryCycleModel');
const BranchModel = require('../models/branchModel');
const ApplyModel  = require('../models/inventoryApplyModel');

const inventoryCycleController = {

    /**
     * GET /api/inventory/cycle
     * Lista ciclos (ativos + histórico), filtráveis por branch_id e status.
     */
    async list(req, res) {
        try {
            const { branch_id, status, limit } = req.query;
            const rows = await CycleModel.list({
                branchId: branch_id ? Number(branch_id) : null,
                status:   status || null,
                limit:    limit ? Math.min(Number(limit), 500) : 100
            });
            return res.json({ rows, total: rows.length });
        } catch (err) {
            console.error('[inventory.cycle.list]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/inventory/cycle/:id
     * Detalhe de um ciclo + resumo em tempo real (se active).
     * O resumo só faz sentido pra ciclo active — pra finished/cancelled
     * as tabelas operacionais da filial podem ter sido mexidas por outros
     * ciclos subsequentes.
     */
    async getById(req, res) {
        try {
            const cycle = await CycleModel.findById(req.params.id);
            if (!cycle) return res.status(404).json({ error: 'Ciclo não encontrado.' });

            const result = { cycle };
            if (cycle.status === 'active') {
                result.summary = await CycleModel.branchSummary(cycle.branch_id);
            }
            return res.json(result);
        } catch (err) {
            console.error('[inventory.cycle.getById]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * POST /api/inventory/cycle
     * Body: { branch_id }
     *
     * Abre um ciclo na filial. Só Admin (enforçado na rota via middleware
     * requireRole). Operações bloqueadas na filial a partir desse ponto.
     */
    async create(req, res) {
        try {
            const { branch_id } = req.body || {};
            if (!branch_id) {
                return res.status(400).json({ error: 'branch_id é obrigatório.' });
            }

            const branch = await BranchModel.findById(branch_id);
            if (!branch) {
                return res.status(404).json({ error: 'Filial não encontrada.' });
            }

            const cycle = await CycleModel.create({
                branchId: Number(branch_id),
                userId:   req.user.userId
            });

            return res.status(201).json({
                message: `Ciclo de inventário aberto pra filial ${branch.branch_name}.`,
                cycle
            });
        } catch (err) {
            if (err.status) {
                return res.status(err.status).json({
                    error: err.message, code: err.errorCode
                });
            }
            console.error('[inventory.cycle.create]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    /**
     * POST /api/inventory/cycle/:id/cancel
     *
     * Aborta o ciclo e restaura o estado pré-ciclo (archive → operacional).
     * Perde quaisquer leituras feitas durante o ciclo — admin confirma
     * no frontend antes de chamar.
     */
    async cancel(req, res) {
        try {
            const result = await CycleModel.cancel({
                cycleId: req.params.id,
                userId:  req.user.userId
            });
            return res.json({
                message: 'Ciclo cancelado — estado pré-ciclo restaurado.',
                cycle: result
            });
        } catch (err) {
            if (err.status) {
                return res.status(err.status).json({
                    error: err.message, code: err.errorCode
                });
            }
            console.error('[inventory.cycle.cancel]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    /**
     * GET /api/inventory/cycle/:id/finalize-preview
     *
     * Devolve resumo do que vai acontecer se o Admin finalizar agora —
     * usado pra popular o modal de confirmação no frontend com números
     * reais (quantas faixas serão aplicadas, quantas estão intocadas).
     */
    async finalizePreview(req, res) {
        try {
            const preview = await CycleModel.finalizePreview(req.params.id);
            return res.json(preview);
        } catch (err) {
            if (err.status) {
                return res.status(err.status).json({
                    error: err.message, code: err.errorCode
                });
            }
            console.error('[inventory.cycle.finalizePreview]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    /**
     * POST /api/inventory/cycle/:id/finalize
     *
     * Encerra o ciclo:
     *   1. Aplica todas as conferências pendentes da filial (sobreposição
     *      total por faixa — já é o comportamento do applyStreet)
     *   2. Descongela o sync do Protheus pra essa filial
     *   3. Destrava operações (automaticamente — o middleware testa o
     *      ciclo active, que deixa de existir)
     *   4. Marca o ciclo como 'finished'
     *
     * Se alguma faixa falhar no apply, retorna 409 com o detalhe e NÃO
     * finaliza — Admin resolve manualmente e tenta de novo.
     */
    async finalize(req, res) {
        try {
            const result = await CycleModel.finalize({
                cycleId:    req.params.id,
                userId:     req.user.userId,
                applyModel: ApplyModel
            });
            return res.json({
                message: `Ciclo finalizado — ${result.apply_summary.streets_succeeded} faixa(s) aplicadas, sync Protheus e operações destravadas.`,
                ...result
            });
        } catch (err) {
            if (err.status) {
                return res.status(err.status).json({
                    error: err.message,
                    code:   err.errorCode,
                    details: err.details || undefined
                });
            }
            console.error('[inventory.cycle.finalize]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    }
};

module.exports = inventoryCycleController;
