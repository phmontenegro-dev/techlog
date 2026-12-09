// ============================================================================
// models/operationDraftModel.js
//
// Sessão de operação: endereçamento, recebimento, movimentação, separação,
// expedição. Mesmo padrão do inventário — start → add items → finalize.
//
// Regra de UM (Etapa 1):
//   - Quando o cliente MANDA quantity, ela vem em KG (o padrão da balança);
//     convertemos pra UM real do produto antes de gravar.
//   - Quando o cliente NÃO manda quantity, usamos o snapshot do SB8 (que já
//     está na UM real); nada a converter.
// ============================================================================
const db = require('../config/database');
const {
    sb8SaldoAsIs,
    kgToStorage,
    isValidIntegerQuantity
} = require('../utils/quantity');

// Tipos válidos de operação
const OPERATION_TYPES = [
    'ENDERECAMENTO',
    'RECEBIMENTO',
    'MOVIMENTACAO',
    'SEPARACAO',
    'EXPEDICAO'
];

const REQUIRED = {
    start: {
        ENDERECAMENTO: ['op_doc', 'machine_id'],
        RECEBIMENTO:   ['nf_doc', 'truck_id'],
        MOVIMENTACAO:  ['street_origin_id'],
        SEPARACAO:     ['street_origin_id'],
        EXPEDICAO:     ['street_origin_id']
    },
    finalize: {
        ENDERECAMENTO: ['street_destination_id'],
        RECEBIMENTO:   ['street_destination_id'],
        MOVIMENTACAO:  ['street_destination_id'],
        SEPARACAO:     ['machine_id', 'op_doc'],
        EXPEDICAO:     ['truck_id', 'nf_doc']
    }
};

/**
 * Busca UM de um produto olhando qualquer registro do SB8 — usado no caso C
 * (batch não em SB8 mas produto talvez esteja em outros lotes).
 */
async function _lookupUnitByProduct(product) {
    const { rows } = await db.query(
        `SELECT unit
           FROM db_sb8
          WHERE b8_produto = $1 AND unit IS NOT NULL
          LIMIT 1`,
        [product]
    );
    return rows[0]?.unit || null;
}

const OperationDraftModel = {

    OPERATION_TYPES,
    REQUIRED,

    _domainError(status, code, message) {
        const e = new Error(message);
        e.status = status; e.errorCode = code;
        return e;
    },

    async _lookupSB8(batchCode) {
        const { rows } = await db.query(
            `SELECT b8_produto AS product, b8_local AS local,
                    b8_saldo   AS saldo,   b8_filial AS filial,
                    unit
               FROM db_sb8
              WHERE b8_lotectl = $1
              ORDER BY b8_saldo DESC`,
            [batchCode]
        );
        return rows;
    },

    // ------------------------------------------------------------------------
    // Sessão
    // ------------------------------------------------------------------------

    async findInProgress(userId, operationType) {
        const { rows } = await db.query(
            `SELECT id FROM tdb_operation_draft
              WHERE user_id = $1 AND operation_type = $2 AND status = 'in_progress'
              LIMIT 1`,
            [userId, operationType]
        );
        return rows[0] || null;
    },

    async create({ operation_type, user_id, branch_id,
                    machine_id = null, truck_id = null,
                    street_origin_id = null, street_destination_id = null,
                    op_doc = null, nf_doc = null }) {
        const { rows } = await db.query(
            `INSERT INTO tdb_operation_draft
                (operation_type, user_id, branch_id,
                 machine_id, truck_id, street_origin_id, street_destination_id,
                 op_doc, nf_doc)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             RETURNING id, operation_type, user_id, branch_id,
                       machine_id, truck_id, street_origin_id, street_destination_id,
                       op_doc, nf_doc, status, started_at`,
            [operation_type, user_id, branch_id,
             machine_id, truck_id, street_origin_id, street_destination_id,
             op_doc, nf_doc]
        );
        return rows[0];
    },

    async updateFinalizeFields(id, patch) {
        const allowed = ['machine_id', 'truck_id',
                         'street_origin_id', 'street_destination_id',
                         'op_doc', 'nf_doc'];
        const sets = [];
        const vals = [];
        let i = 1;
        for (const k of allowed) {
            if (patch[k] !== undefined) {
                sets.push(`${k} = $${i++}`);
                vals.push(patch[k]);
            }
        }
        if (sets.length === 0) return null;
        vals.push(id);
        const { rows } = await db.query(
            `UPDATE tdb_operation_draft
                SET ${sets.join(', ')}
              WHERE id = $${i} AND status = 'in_progress'
             RETURNING *`,
            vals
        );
        return rows[0] || null;
    },

    async findById(id) {
        const { rows } = await db.query(
            `SELECT d.*, u.user_name, b.branch_name, b.branch_code,
                    so.street_name AS street_origin_name,
                    sd.street_name AS street_destination_name,
                    m.machine_name, t.truck_plate
               FROM tdb_operation_draft d
               JOIN db_user   u  ON u.id  = d.user_id
               JOIN db_branch b  ON b.id  = d.branch_id
          LEFT JOIN db_street  so ON so.id = d.street_origin_id
          LEFT JOIN db_street  sd ON sd.id = d.street_destination_id
          LEFT JOIN db_machine m  ON m.id  = d.machine_id
          LEFT JOIN db_truck   t  ON t.id  = d.truck_id
              WHERE d.id = $1`,
            [id]
        );
        return rows[0] || null;
    },

    async list({ userId = null, operationType = null, status = null,
                 branchId = null, limit = 100 } = {}) {
        const conds  = [];
        const params = [];
        if (userId)        { params.push(userId);        conds.push(`d.user_id = $${params.length}`); }
        if (operationType) { params.push(operationType); conds.push(`d.operation_type = $${params.length}`); }
        if (status)        { params.push(status);        conds.push(`d.status = $${params.length}`); }
        if (branchId)      { params.push(branchId);      conds.push(`d.branch_id = $${params.length}`); }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
        params.push(limit);
        const { rows } = await db.query(
            `SELECT d.id, d.operation_type, d.user_id, d.branch_id, d.status,
                    d.started_at, d.finalized_at,
                    u.user_name, b.branch_name
               FROM tdb_operation_draft d
               JOIN db_user u ON u.id = d.user_id
               JOIN db_branch b ON b.id = d.branch_id
             ${where}
              ORDER BY d.started_at DESC
              LIMIT $${params.length}`,
            params
        );
        return rows;
    },

    async finalize(id) {
        const { rows } = await db.query(
            `UPDATE tdb_operation_draft
                SET status = 'finalized', finalized_at = NOW()
              WHERE id = $1 AND status = 'in_progress'
             RETURNING *`,
            [id]
        );
        return rows[0] || null;
    },

    async discard(id) {
        const { rows } = await db.query(
            `UPDATE tdb_operation_draft
                SET status = 'discarded'
              WHERE id = $1 AND status = 'in_progress'
             RETURNING id, operation_type, status`,
            [id]
        );
        return rows[0] || null;
    },

    // ------------------------------------------------------------------------
    // Itens
    // ------------------------------------------------------------------------

    async listItems(draftId) {
        const { rows } = await db.query(
            `SELECT id, draft_id, product, batch, quantity, batch_id,
                    from_sb8, sb8_saldo_snapshot, created_at
               FROM tdb_operation_draft_item
              WHERE draft_id = $1
              ORDER BY created_at`,
            [draftId]
        );
        return rows;
    },

    async getItemById(itemId) {
        const { rows } = await db.query(
            `SELECT id, draft_id, product, batch, quantity
               FROM tdb_operation_draft_item WHERE id = $1`,
            [itemId]
        );
        return rows[0] || null;
    },

    /**
     * Verifica se o lote está fisicamente na faixa selecionada como origem.
     * Só executa a validação em operações que SAEM de uma faixa
     * (MOVIMENTACAO, SEPARACAO, EXPEDICAO). ENDERECAMENTO e RECEBIMENTO
     * não têm origem — passam direto.
     *
     * Lotes desconhecidos (nunca movimentados no Techlog, sem registro em
     * v_current_stock) passam também — é responsabilidade do operador
     * cadastrar corretamente pela primeira vez.
     */
    async _validateBatchAtOrigin(draftId, batch) {
        // Descobre operação e faixa de origem da sessão
        const { rows: [draft] } = await db.query(
            `SELECT operation_type, street_origin_id
               FROM tdb_operation_draft
              WHERE id = $1`,
            [draftId]
        );
        if (!draft) return; // sessão sumiu — o insert vai falhar depois

        const requiresOrigin = ['MOVIMENTACAO', 'SEPARACAO', 'EXPEDICAO'];
        if (!requiresOrigin.includes(draft.operation_type)) return;
        if (!draft.street_origin_id) return; // origem não escolhida — deixa falhar no finalize

        // Onde o lote está hoje? Pega a última movimentação com destino
        // definido (v_current_stock). Como um lote pode estar em várias
        // faixas se foi dividido, pegamos TODAS as ocorrências e checamos
        // se a faixa da sessão está entre elas.
        const { rows: locations } = await db.query(
            `SELECT DISTINCT v.street_destination_id AS street_id,
                             s.street_name
               FROM v_current_stock v
               JOIN db_street s ON s.id = v.street_destination_id
              WHERE v.batch = $1`,
            [batch]
        );

        if (locations.length === 0) {
            // Lote nunca teve movimento no Techlog — permite (primeiro cadastro).
            return;
        }

        const streetIds = locations.map(l => String(l.street_id));
        if (streetIds.includes(String(draft.street_origin_id))) {
            return; // está na faixa selecionada, ok
        }

        // Bloqueio: monta mensagem informativa listando onde está
        const nomes = locations.map(l => l.street_name).join(', ');
        throw this._domainError(400, 'batch_not_in_origin',
            `Lote ${batch} não está na faixa de origem selecionada. ` +
            `Localização atual: ${nomes}.`);
    },

    /**
     * addItem — em Operações, o lote CARREGA produto E quantidade quando
     * está em SB8. Se o cliente NÃO mandar quantity, usa o snapshot as-is
     * (já em UM real). Se MANDAR, é em KG e a gente converte pela UM.
     *
     * VALIDAÇÃO DE ORIGEM (MOVIMENTACAO / SEPARACAO / EXPEDICAO):
     *   Antes de qualquer processamento, checa se o lote está fisicamente
     *   na faixa selecionada como origem. Se estiver em outra faixa,
     *   bloqueia com erro — evita movimentar rastreabilidade errada
     *   (ex: dar baixa em "Faixa 1" quando o lote está na Faixa 3).
     *
     *   A verificação usa v_current_stock (última movimentação de cada
     *   lote). Só bloqueia se conseguirmos identificar onde o lote está;
     *   lotes desconhecidos (nunca movimentados no Techlog) passam — o
     *   operador precisa poder introduzir esses no sistema.
     */
    async addItem(draftId, input = {}) {
        const { product: clientProduct, batch: clientBatch,
                quantity: clientQuantity, batch_id = null } = input;

        if (!clientBatch || String(clientBatch).trim() === '') {
            throw this._domainError(400, 'batch_required', 'batch é obrigatório.');
        }
        const batch = String(clientBatch).trim();

        // ---- Validação de origem física do lote ----------------------------
        await this._validateBatchAtOrigin(draftId, batch);

        const sb8Rows = await this._lookupSB8(batch);

        // Caso B — em SB8
        if (sb8Rows.length > 0) {
            const uniqueProducts = [...new Set(sb8Rows.map(r => r.product))];
            let productFromSb8;
            if (uniqueProducts.length === 1) {
                productFromSb8 = uniqueProducts[0];
            } else {
                if (!clientProduct) {
                    throw this._domainError(400, 'sb8_ambiguous_product',
                        `Lote ${batch} aparece em SB8 com produtos diferentes ` +
                        `(${uniqueProducts.join(', ')}). Informe product pra desambiguar.`);
                }
                if (!uniqueProducts.includes(clientProduct)) {
                    throw this._domainError(400, 'sb8_product_mismatch',
                        `product ${clientProduct} não bate com nenhum dos ` +
                        `produtos desse lote em SB8: ${uniqueProducts.join(', ')}.`);
                }
                productFromSb8 = clientProduct;
            }

            const relevantRows = uniqueProducts.length === 1
                ? sb8Rows
                : sb8Rows.filter(r => r.product === productFromSb8);
            const rawSaldo = relevantRows.reduce((s, r) => s + Number(r.saldo), 0);
            const unit = relevantRows[0]?.unit || null;
            // Snapshot AS-IS: sync já dá na UM real.
            const snapshot = sb8SaldoAsIs(rawSaldo);

            let quantity;
            const hasClientQty = clientQuantity !== undefined && clientQuantity !== null && clientQuantity !== '';
            if (hasClientQty) {
                if (!isValidIntegerQuantity(clientQuantity)) {
                    throw this._domainError(400, 'quantity_invalid',
                        'quantity deve ser um número inteiro maior que zero (em KG).');
                }
                // Cliente mandou em KG → converte pra UM real.
                quantity = kgToStorage(Number(clientQuantity), unit);
            } else {
                // Sem override, usa o snapshot direto (já em UM real).
                if (snapshot <= 0) {
                    throw this._domainError(400, 'sb8_zero_balance',
                        `Lote ${batch} está com saldo zero ou negativo em SB8 — informe quantity manualmente.`);
                }
                quantity = snapshot;
            }

            return this._insertItem(draftId, {
                product: productFromSb8, batch, quantity, batch_id,
                from_sb8: true, sb8_saldo_snapshot: snapshot
            });
        }

        // Caso C — não em SB8: produto e quantidade são obrigatórios (manual)
        if (!clientProduct || String(clientProduct).trim() === '') {
            throw this._domainError(400, 'product_required_not_in_sb8',
                `Lote ${batch} não existe em SB8. Informe product manualmente.`);
        }
        if (!isValidIntegerQuantity(clientQuantity)) {
            throw this._domainError(400, 'quantity_required',
                `Lote ${batch} não existe em SB8. Informe quantity (em KG) manualmente.`);
        }

        const product = String(clientProduct).trim();
        // Tenta descobrir UM olhando outros lotes do mesmo produto. Se nada,
        // kgToStorage cai em fator 1 (KG) — safe default.
        const unit = await _lookupUnitByProduct(product);
        const quantity = kgToStorage(Number(clientQuantity), unit);

        return this._insertItem(draftId, {
            product, batch, quantity, batch_id,
            from_sb8: false, sb8_saldo_snapshot: null
        });
    },

    async _insertItem(draftId, { product, batch, quantity, batch_id,
                                  from_sb8, sb8_saldo_snapshot }) {
        const { rows } = await db.query(
            `INSERT INTO tdb_operation_draft_item
                (draft_id, product, batch, quantity, batch_id,
                 from_sb8, sb8_saldo_snapshot)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING id, draft_id, product, batch, quantity, batch_id,
                       from_sb8, sb8_saldo_snapshot, created_at`,
            [draftId, product, batch, quantity, batch_id, from_sb8, sb8_saldo_snapshot]
        );
        return rows[0];
    },

    /**
     * updateItemQuantity — o valor recebido é em KG; converte pela UM do
     * produto do item antes de gravar.
     */
    async updateItemQuantity(itemId, quantityKg) {
        const { rows: [item] } = await db.query(
            `SELECT product FROM tdb_operation_draft_item WHERE id = $1`,
            [itemId]
        );
        if (!item) return null;

        const unit = await _lookupUnitByProduct(item.product);
        const storedQty = kgToStorage(quantityKg, unit);

        const { rows } = await db.query(
            `UPDATE tdb_operation_draft_item
                SET quantity = $2 WHERE id = $1
             RETURNING id, draft_id, product, batch, quantity`,
            [itemId, storedQty]
        );
        return rows[0] || null;
    },

    async removeItem(itemId) {
        const { rowCount } = await db.query(
            `DELETE FROM tdb_operation_draft_item WHERE id = $1`,
            [itemId]
        );
        return rowCount === 1;
    }
};

module.exports = OperationDraftModel;
