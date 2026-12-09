// ============================================================================
// controllers/inventoryCountController.js
// Endpoints do fluxo LEITURA do fluxograma.
// ============================================================================
const CountModel  = require('../models/inventoryCountModel');
const StreetModel = require('../models/streetModel');

const inventoryCountController = {

    // ------------------------------------------------------------------------
    // Sessão
    // ------------------------------------------------------------------------

    /**
     * GET /api/inventory/counts/street/:streetId/current
     *
     * Modo "não-invasivo": responde qual é o estado atual da contagem
     * para uma faixa SEM criar nada no banco.
     *
     * Isso permite ao frontend abrir a tela de leitura sem já ocupar a
     * faixa. A sessão só é criada de fato quando o operador bipar o
     * primeiro lote (via POST /counts + POST /counts/:id/items).
     *
     * Retorna:
     *  - session: sessão in_progress existente (retomada), OU null
     *  - next_count_number: qual C seria criada (1 ou 2), ou null se
     *    C1 e C2 já estão finalizadas
     *  - can_start: boolean — se dá pra começar/retomar
     *  - blocked_by: se houver outra sessão in_progress de OUTRO operador
     */
    async current(req, res) {
        try {
            const { streetId } = req.params;
            if (!streetId) {
                return res.status(400).json({ error: 'streetId é obrigatório.' });
            }

            const street = await StreetModel.findById(streetId);
            if (!street)          return res.status(404).json({ error: 'Faixa não encontrada.' });
            if (!street.active)   return res.status(400).json({ error: 'Faixa inativa.' });

            const cn = await CountModel.nextCountNumber(streetId);
            if (!cn) {
                // C1 e C2 já finalizadas — não tem mais contagem pra fazer
                return res.json({
                    session: null,
                    next_count_number: null,
                    can_start: false,
                    reason: 'Faixa já tem C1 e C2 finalizadas.'
                });
            }

            const existing = await CountModel.findInProgress(streetId, cn);
            if (existing) {
                if (String(existing.user_id) !== String(req.user.userId)) {
                    return res.json({
                        session: null,
                        next_count_number: cn,
                        can_start: false,
                        blocked_by: existing.user_name,
                        reason: 'Já existe outra sessão em andamento nessa faixa.'
                    });
                }
                // Sessão in_progress do próprio usuário — retoma
                const session = await CountModel.findById(existing.id);
                return res.json({
                    session,
                    next_count_number: cn,
                    can_start: true,
                    resumed: true
                });
            }

            // Nada existente — informa o count_number pro frontend, mas
            // NÃO cria nada. A sessão nascerá no primeiro item.
            return res.json({
                session: null,
                next_count_number: cn,
                can_start: true,
                resumed: false
            });
        } catch (err) {
            console.error('[inventory.count.current]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    /**
     * POST /api/inventory/counts
     * Body: { street_id, count_number? }
     *
     * Se count_number não vier, o backend descobre qual é o próximo (1 ou 2).
     * Só duas contagens — se count_number não vier, o backend descobre 1 ou 2.
     * Se já houver outra sessão in_progress pra essa (faixa, count_number),
     * o backend NÃO cria outra — retorna a existente com 200 pro operador
     * continuar de onde parou.
     */
    async start(req, res) {
        try {
            const { street_id, count_number: cnReq } = req.body || {};
            if (!street_id) {
                return res.status(400).json({ error: 'street_id é obrigatório.' });
            }

            // Sanity: faixa existe e está ativa
            const street = await StreetModel.findById(street_id);
            if (!street)          return res.status(404).json({ error: 'Faixa não encontrada.' });
            if (!street.active)   return res.status(400).json({ error: 'Faixa inativa.' });

            // Decide count_number
            let cn = cnReq;
            if (!cn) {
                cn = await CountModel.nextCountNumber(street_id);
                if (!cn) {
                    return res.status(409).json({
                        error: 'Faixa já tem C1 e C2 finalizadas. Divergências vão pra conferência manual.'
                    });
                }
            } else {
                if (![1,2].includes(Number(cn))) {
                    return res.status(400).json({ error: 'count_number deve ser 1 ou 2.' });
                }
            }

            // Já existe uma em andamento? Devolve pro operador continuar
            const existing = await CountModel.findInProgress(street_id, cn);
            if (existing) {
                if (String(existing.user_id) !== String(req.user.userId)) {
                    return res.status(409).json({
                        error: 'Já existe outra sessão em andamento nessa faixa.',
                        in_progress_by: existing.user_name,
                        session_id: existing.id
                    });
                }
                const session = await CountModel.findById(existing.id);
                return res.json({
                    message: 'Retomando sua sessão em andamento.',
                    session
                });
            }

            const created = await CountModel.create({
                street_id,
                user_id:      req.user.userId,
                count_number: cn
            });
            const session = await CountModel.findById(created.id);
            return res.status(201).json({ message: 'Contagem iniciada.', session });
        } catch (err) {
            console.error('[inventory.count.start]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    /**
     * GET /api/inventory/counts
     * Query: ?street_id, ?user_id, ?status, ?branch_id
     */
    async list(req, res) {
        try {
            const counts = await CountModel.list({
                streetId: req.query.street_id || null,
                userId:   req.query.user_id   || null,
                status:   req.query.status    || null,
                branchId: req.query.branch_id || null
            });
            return res.json({ counts, total: counts.length });
        } catch (err) {
            console.error('[inventory.count.list]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/inventory/counts/:id
     * Retorna sessão + itens
     */
    async getById(req, res) {
        try {
            const session = await CountModel.findById(req.params.id);
            if (!session) return res.status(404).json({ error: 'Sessão não encontrada.' });
            const items = await CountModel.listItems(req.params.id);
            return res.json({ session, items });
        } catch (err) {
            console.error('[inventory.count.getById]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * POST /api/inventory/counts/:id/finalize
     * Encerra a sessão. Operador precisa ser o dono OU admin.
     */
    async finalize(req, res) {
        try {
            const session = await CountModel.findById(req.params.id);
            if (!session) return res.status(404).json({ error: 'Sessão não encontrada.' });

            if (session.status !== 'in_progress') {
                return res.status(400).json({
                    error: `Sessão está com status "${session.status}" — não pode ser finalizada.`
                });
            }

            // Owner ou admin
            const isOwner = String(session.user_id) === String(req.user.userId);
            const isAdmin = req.user.role === 'Administrador';
            if (!isOwner && !isAdmin) {
                return res.status(403).json({
                    error: 'Só o operador que iniciou a contagem ou um Administrador pode finalizar.'
                });
            }

            const items = await CountModel.listItems(req.params.id);
            if (items.length === 0) {
                return res.status(400).json({
                    error: 'Contagem vazia — adicione pelo menos 1 item ou descarte a sessão.'
                });
            }

            const finalized = await CountModel.finalize(req.params.id);
            return res.json({
                message: `Contagem C${finalized.count_number} finalizada.`,
                session: finalized,
                items_count: items.length
            });
        } catch (err) {
            // exclusion_violation = já tem outra finalized pra essa (street, count_number)
            if (err.code === '23P01') {
                return res.status(409).json({
                    error: 'Já existe uma contagem finalizada com esse número pra essa faixa.'
                });
            }
            console.error('[inventory.count.finalize]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * POST /api/inventory/counts/:id/discard
     * Descarta a sessão (não conta). Owner ou admin.
     */
    async discard(req, res) {
        try {
            const session = await CountModel.findById(req.params.id);
            if (!session) return res.status(404).json({ error: 'Sessão não encontrada.' });
            if (session.status !== 'in_progress') {
                return res.status(400).json({
                    error: `Sessão já está "${session.status}" — não pode ser descartada.`
                });
            }
            const isOwner = String(session.user_id) === String(req.user.userId);
            const isAdmin = req.user.role === 'Administrador';
            if (!isOwner && !isAdmin) {
                return res.status(403).json({ error: 'Apenas dono ou Administrador.' });
            }
            const result = await CountModel.discard(req.params.id);
            return res.json({ message: 'Sessão descartada.', session: result });
        } catch (err) {
            console.error('[inventory.count.discard]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    // ------------------------------------------------------------------------
    // Itens
    // ------------------------------------------------------------------------

    /**
     * POST /api/inventory/counts/:id/items
     * Body:
     *   { batch }                                  — em SB8: auto-fill produto+qtde
     *   { batch, quantity }                        — em SB8: auto-fill produto, override qtde
     *   { batch, product, quantity }               — não em SB8: manual completo
     *   { without_label: true, quantity }          — sem etiqueta
     *
     * A lógica de decidir "vem de SB8 ou não" está no model. O controller
     * só cuida de autenticação, ownership e mapeamento de erros de domínio.
     */
    async addItem(req, res) {
        try {
            const session = await CountModel.findById(req.params.id);
            if (!session) return res.status(404).json({ error: 'Sessão não encontrada.' });
            if (session.status !== 'in_progress') {
                return res.status(400).json({
                    error: 'Só é possível adicionar itens em sessão in_progress.'
                });
            }
            const isOwner = String(session.user_id) === String(req.user.userId);
            const isAdmin = req.user.role === 'Administrador';
            if (!isOwner && !isAdmin) {
                return res.status(403).json({ error: 'Apenas dono ou Administrador.' });
            }

            const item = await CountModel.addItem(req.params.id, req.body || {});

            // Meta explicativa pro frontend
            const sourced = item.from_sb8
                ? { source: 'sb8_product', note: 'Produto puxado do db_sb8; quantidade digitada pelo operador.' }
                : item.without_label
                    ? { source: 'without_label', note: 'Produto e lote gerados pelo sistema.' }
                    : { source: 'manual', note: 'Digitados pelo operador (lote não existe em SB8).' };

            // Comparação com Protheus — só faz sentido quando temos snapshot
            let divergence = null;
            if (item.from_sb8 && item.sb8_saldo_snapshot !== null) {
                const counted = Number(item.quantity);
                const expected = Number(item.sb8_saldo_snapshot);
                const diff = counted - expected;
                divergence = {
                    counted_quantity: item.quantity,
                    sb8_expected:     item.sb8_saldo_snapshot,
                    difference:       diff.toFixed(4),
                    matches:          diff === 0,
                    // "under" = contou menos que Protheus (falta física)
                    // "over"  = contou mais que Protheus (sobra física)
                    kind: diff === 0 ? 'match' : (diff < 0 ? 'under' : 'over')
                };
            }

            return res.status(201).json({ item, sourced, divergence });
        } catch (err) {
            // Erros de domínio vêm com .status
            if (err.status) {
                return res.status(err.status).json({
                    error: err.message,
                    code:  err.errorCode
                });
            }
            // UNIQUE (count_id, product, batch) violado — lote 2x na sessão
            if (err.code === '23505') {
                return res.status(409).json({
                    error: 'Esse lote já foi bipado nessa sessão.',
                    code:  'batch_already_in_session'
                });
            }
            console.error('[inventory.count.addItem]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    /**
     * PUT /api/inventory/counts/:id/items/:itemId
     * Body: { quantity }
     */
    async updateItem(req, res) {
        try {
            const { quantity } = req.body || {};
            if (quantity === undefined || isNaN(quantity) || Number(quantity) <= 0) {
                return res.status(400).json({ error: 'quantity inválido.' });
            }

            const session = await CountModel.findById(req.params.id);
            if (!session) return res.status(404).json({ error: 'Sessão não encontrada.' });
            if (session.status !== 'in_progress') {
                return res.status(400).json({ error: 'Sessão não está in_progress.' });
            }
            const isOwner = String(session.user_id) === String(req.user.userId);
            const isAdmin = req.user.role === 'Administrador';
            if (!isOwner && !isAdmin) {
                return res.status(403).json({ error: 'Apenas dono ou Administrador.' });
            }

            const item = await CountModel.getItemById(req.params.itemId);
            if (!item || String(item.count_id) !== String(req.params.id)) {
                return res.status(404).json({ error: 'Item não pertence a essa sessão.' });
            }

            const updated = await CountModel.updateItemQuantity(req.params.itemId, quantity);
            return res.json({ item: updated });
        } catch (err) {
            console.error('[inventory.count.updateItem]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * DELETE /api/inventory/counts/:id/items/:itemId
     */
    async removeItem(req, res) {
        try {
            const session = await CountModel.findById(req.params.id);
            if (!session) return res.status(404).json({ error: 'Sessão não encontrada.' });
            if (session.status !== 'in_progress') {
                return res.status(400).json({ error: 'Sessão não está in_progress.' });
            }
            const isOwner = String(session.user_id) === String(req.user.userId);
            const isAdmin = req.user.role === 'Administrador';
            if (!isOwner && !isAdmin) {
                return res.status(403).json({ error: 'Apenas dono ou Administrador.' });
            }
            const item = await CountModel.getItemById(req.params.itemId);
            if (!item || String(item.count_id) !== String(req.params.id)) {
                return res.status(404).json({ error: 'Item não pertence a essa sessão.' });
            }
            await CountModel.removeItem(req.params.itemId);
            return res.json({ message: 'Item removido.' });
        } catch (err) {
            console.error('[inventory.count.removeItem]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * DELETE /api/inventory/counts/:id/items
     * Limpa TODOS os itens da sessão de uma vez — botão "Limpar tudo" da
     * tela de leitura, pra quando o operador errou no meio da contagem e
     * prefere recomeçar do zero na mesma faixa/rodada.
     */
    async clearItems(req, res) {
        try {
            const session = await CountModel.findById(req.params.id);
            if (!session) return res.status(404).json({ error: 'Sessão não encontrada.' });
            const isOwner = String(session.user_id) === String(req.user.userId);
            const isAdmin = req.user.role === 'Administrador';
            if (!isOwner && !isAdmin) {
                return res.status(403).json({ error: 'Apenas dono ou Administrador.' });
            }
            const result = await CountModel.clearItems(req.params.id);
            return res.json({
                message: `${result.items_removed} ${result.items_removed === 1 ? 'lote removido' : 'lotes removidos'}.`,
                ...result
            });
        } catch (err) {
            if (err.status) return res.status(err.status).json({ error: err.message, code: err.errorCode });
            console.error('[inventory.count.clearItems]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * DELETE /api/inventory/counts/:id
     * Apaga uma contagem FINALIZED — usado na tela de Conferência quando
     * o admin percebe erro numa rodada e precisa que ela seja refeita.
     * Só Administrador (ação destrutiva sobre dado histórico).
     */
    async deleteFinalized(req, res) {
        try {
            const result = await CountModel.deleteFinalizedCount(req.params.id);
            return res.json({
                message: `Contagem C${result.count_number} apagada.`,
                ...result
            });
        } catch (err) {
            if (err.status) return res.status(err.status).json({ error: err.message, code: err.errorCode });
            console.error('[inventory.count.deleteFinalized]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};

module.exports = inventoryCountController;
