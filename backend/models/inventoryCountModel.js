// ============================================================================
// models/inventoryCountModel.js
// Sessão de contagem + itens contados.
//
// Regra de UM (Etapa 1):
//   - O operador digita em KG (é o que a balança mostra).
//   - Antes de gravar o item, o backend divide por 1000 quando UM=TN,
//     mantém o valor quando UM é qualquer outra coisa (KG, PC, L, UN...).
//   - O snapshot do SB8 é gravado as-is: o sync já traz o b8_saldo na
//     UM real do Protheus (0,872 TN, não 872).
// ============================================================================
const db = require('../config/database');
const {
    isValidIntegerQuantity,
    kgToStorage,
    sb8SaldoAsIs
} = require('../utils/quantity');

// Configs pra lote "sem etiqueta". Configurável via env.
// Produto padrão vem alinhado com o cadastro do Protheus (404.000.069 = pallet padrão).
// Configs pra lote "sem etiqueta". Produto varia conforme o TIPO do pallet
// e o OWNER (propriedade). Configurável via env pra cada combinação.
//   Bobina própria  → 404.000.069 (padrão histórico)
//   Bolacha própria → 404.000.070
//   Bobina terceiro → 403.024.831 (material de terceiro não identificado)
//
// Bolacha só existe como "própria" — não há bolacha de terceiro.
const WITHOUT_LABEL_PRODUCTS = {
    bobina: {
        propria:  process.env.WITHOUT_LABEL_PRODUCT_BOBINA          || '404.000.069',
        terceiro: process.env.WITHOUT_LABEL_PRODUCT_BOBINA_TERCEIRO || '403.024.831'
    },
    bolacha: {
        propria:  process.env.WITHOUT_LABEL_PRODUCT_BOLACHA         || '404.000.070'
        // sem terceiro por design — não existe bolacha de terceiro
    }
};
// Retrocompat pra código antigo que ainda importa a constante única
const WITHOUT_LABEL_PRODUCT = WITHOUT_LABEL_PRODUCTS.bobina.propria;

// Sanitiza pra usar em código de lote — só letras/dígitos, uppercase.
function sanitizeForBatch(s) {
    return String(s || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
}

/**
 * Gera o código de lote determinístico do "sem etiqueta":
 *   SE-(FAIXA)(FILIAL)-(POSIÇÃO)          — pallet próprio
 *   SE-T-(FAIXA)(FILIAL)-(POSIÇÃO)        — pallet de TERCEIRO
 *
 * Ex: SE-A01MAT-1, SE-A01MAT-2, SE-T-A01MAT-1
 *
 * O ponto é: **o mesmo pallet físico deve gerar o mesmo código em C1, C2 e C3**,
 * pra conferência conseguir bater. A "posição" é o ordinal do sem-etiqueta na
 * própria sessão (1º bipado, 2º bipado...), então C1 com 3 pallets sem etiqueta
 * gera SE-...-1, SE-...-2, SE-...-3. C2 recontando na mesma faixa gera os
 * mesmos códigos na mesma ordem. Se C2 encontrar só 2, o 3º de C1 vira
 * "only_in_c1" na conferência — exatamente o que queremos sinalizar.
 *
 * Terceiros contam em SEQUÊNCIA SEPARADA dos próprios — assim SE-A01MAT-3
 * e SE-T-A01MAT-1 podem coexistir sem confusão de posição.
 */
async function generateWithoutLabelBatch(countId, { isThirdParty = false } = {}) {
    const { rows: [ctx] } = await db.query(
        `SELECT s.street_name, b.branch_code
           FROM tdb_inventory_count c
           JOIN db_street s ON s.id = c.street_id
           JOIN db_branch b ON b.id = s.branch_id
          WHERE c.id = $1`,
        [countId]
    );
    if (!ctx) throw new Error('Sessão de contagem não encontrada.');

    // Sequência separada: terceiros contam à parte de próprios pra evitar
    // colisão de posição (SE-A01MAT-3 e SE-T-A01MAT-1 podem coexistir).
    const posQuery = isThirdParty
        ? `SELECT COUNT(*) AS n FROM tdb_inventory_count_item
            WHERE count_id = $1 AND without_label = true
              AND batch LIKE 'SE-T-%'`
        : `SELECT COUNT(*) AS n FROM tdb_inventory_count_item
            WHERE count_id = $1 AND without_label = true
              AND batch LIKE 'SE-%'
              AND batch NOT LIKE 'SE-T-%'`;

    const { rows: [pos] } = await db.query(posQuery, [countId]);
    const position = Number(pos.n) + 1;

    const streetPart = sanitizeForBatch(ctx.street_name);
    const branchPart = sanitizeForBatch(ctx.branch_code);
    const prefix = isThirdParty ? 'SE-T-' : 'SE-';
    const code = `${prefix}${streetPart}${branchPart}-${position}`;
    return code.slice(0, 20); // respeitando VARCHAR(20)
}

/**
 * Descobre a UM de um produto olhando qualquer registro do SB8. Retorna
 * null se o produto não estiver em SB8 (o caller deve tratar isso como KG).
 * Usado pro caso "sem etiqueta" e como fallback, onde não temos o lote
 * pra fazer o lookup principal.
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

const InventoryCountModel = {

    // ------------------------------------------------------------------------
    // Sessão
    // ------------------------------------------------------------------------

    /**
     * Descobre qual é o próximo count_number pra uma faixa.
     */
    async nextCountNumber(streetId) {
        const { rows } = await db.query(
            `SELECT COUNT(*) FILTER (WHERE count_number = 1 AND status = 'finalized') AS c1,
                    COUNT(*) FILTER (WHERE count_number = 2 AND status = 'finalized') AS c2
               FROM tdb_inventory_count
              WHERE street_id = $1`,
            [streetId]
        );
        const hasC1 = Number(rows[0].c1) > 0;
        const hasC2 = Number(rows[0].c2) > 0;
        if (hasC1 && hasC2) return null;
        if (!hasC1) return 1;
        return 2;
    },

    async findInProgress(streetId, countNumber) {
        const { rows } = await db.query(
            `SELECT c.id, c.user_id, c.started_at, u.user_name
               FROM tdb_inventory_count c
               JOIN db_user u ON u.id = c.user_id
              WHERE c.street_id = $1
                AND c.count_number = $2
                AND c.status = 'in_progress'
              LIMIT 1`,
            [streetId, countNumber]
        );
        return rows[0] || null;
    },

    async create({ street_id, user_id, count_number }) {
        const { rows } = await db.query(
            `INSERT INTO tdb_inventory_count (street_id, user_id, count_number)
             VALUES ($1, $2, $3)
             RETURNING id, street_id, user_id, count_number, status, started_at`,
            [street_id, user_id, count_number]
        );
        return rows[0];
    },

    async findById(id) {
        const { rows } = await db.query(
            `SELECT c.id, c.street_id, c.user_id, c.count_number, c.status,
                    c.started_at, c.finalized_at,
                    s.street_name, s.branch_id,
                    b.branch_name, b.branch_code,
                    u.user_name, u.user_totvs
               FROM tdb_inventory_count c
               JOIN db_street s ON s.id = c.street_id
               JOIN db_branch b ON b.id = s.branch_id
               JOIN db_user   u ON u.id = c.user_id
              WHERE c.id = $1`,
            [id]
        );
        return rows[0] || null;
    },

    async list({ streetId = null, userId = null, status = null,
                 branchId = null, limit = 200, offset = 0 } = {}) {
        const conds = [];
        const params = [];
        if (streetId) { params.push(streetId); conds.push(`c.street_id = $${params.length}`); }
        if (userId)   { params.push(userId);   conds.push(`c.user_id   = $${params.length}`); }
        if (status)   { params.push(status);   conds.push(`c.status    = $${params.length}`); }
        if (branchId) { params.push(branchId); conds.push(`s.branch_id = $${params.length}`); }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
        params.push(limit); const pL = params.length;
        params.push(offset); const pO = params.length;
        const { rows } = await db.query(
            `SELECT c.id, c.street_id, c.user_id, c.count_number, c.status,
                    c.started_at, c.finalized_at,
                    s.street_name, s.branch_id,
                    b.branch_name, u.user_name
               FROM tdb_inventory_count c
               JOIN db_street s ON s.id = c.street_id
               JOIN db_branch b ON b.id = s.branch_id
               JOIN db_user   u ON u.id = c.user_id
             ${where}
              ORDER BY c.started_at DESC
              LIMIT $${pL} OFFSET $${pO}`,
            params
        );
        return rows;
    },

    async finalize(id) {
        const { rows } = await db.query(
            `UPDATE tdb_inventory_count
                SET status = 'finalized', finalized_at = NOW()
              WHERE id = $1 AND status = 'in_progress'
              RETURNING id, street_id, count_number, status, finalized_at`,
            [id]
        );
        return rows[0] || null;
    },

    async discard(id) {
        const { rows } = await db.query(
            `UPDATE tdb_inventory_count
                SET status = 'discarded'
              WHERE id = $1 AND status = 'in_progress'
              RETURNING id, street_id, count_number, status`,
            [id]
        );
        return rows[0] || null;
    },

    async deleteFinalizedCount(countId) {
        const { rows: [count] } = await db.query(
            `SELECT id, street_id, count_number, status FROM tdb_inventory_count WHERE id = $1`,
            [countId]
        );
        if (!count) {
            throw this._domainError(404, 'count_not_found', 'Contagem não encontrada.');
        }
        if (count.status !== 'finalized') {
            throw this._domainError(400, 'not_finalized',
                'Só é possível apagar contagens finalizadas (in_progress usa "descartar").');
        }

        const { rows: [applied] } = await db.query(
            `SELECT 1 FROM tdb_inventory_conference
              WHERE street_id = $1 AND applied_at IS NOT NULL LIMIT 1`,
            [count.street_id]
        );
        if (applied) {
            throw this._domainError(409, 'conference_already_applied',
                'Conferência dessa faixa já foi aplicada — não é possível apagar contagens dela.');
        }

        await db.query(`DELETE FROM tdb_inventory_count WHERE id = $1`, [countId]);
        await db.query(
            `DELETE FROM tdb_inventory_conference
              WHERE street_id = $1 AND applied_at IS NULL`,
            [count.street_id]
        );

        return { id: countId, street_id: count.street_id, count_number: count.count_number };
    },

    // ------------------------------------------------------------------------
    // Itens da sessão
    // ------------------------------------------------------------------------

    async listItems(countId) {
        const { rows } = await db.query(
            `SELECT id, count_id, product, batch, quantity, batch_id,
                    without_label, from_sb8, sb8_saldo_snapshot, created_at
               FROM tdb_inventory_count_item
              WHERE count_id = $1
              ORDER BY created_at`,
            [countId]
        );
        return rows;
    },

    async clearItems(countId) {
        const { rows: countRows } = await db.query(
            `SELECT id, status FROM tdb_inventory_count WHERE id = $1`,
            [countId]
        );
        const count = countRows[0];
        if (!count) {
            throw this._domainError(404, 'count_not_found', 'Sessão não encontrada.');
        }
        if (count.status !== 'in_progress') {
            throw this._domainError(400, 'not_in_progress',
                'Só é possível limpar itens de uma sessão em andamento.');
        }
        const { rowCount } = await db.query(
            `DELETE FROM tdb_inventory_count_item WHERE count_id = $1`,
            [countId]
        );
        return { count_id: countId, items_removed: rowCount };
    },

    _domainError(status, code, message) {
        const err = new Error(message);
        err.status = status;
        err.errorCode = code;
        return err;
    },

    async _lookupSB8(batchCode) {
        const { rows } = await db.query(
            `SELECT b8_produto AS product,
                    b8_local   AS local,
                    b8_saldo   AS saldo,
                    b8_filial  AS filial,
                    unit
               FROM db_sb8
              WHERE b8_lotectl = $1
              ORDER BY b8_saldo DESC`,
            [batchCode]
        );
        return rows;
    },

    /**
     * Adiciona um item à sessão. Comportamento por caso:
     *
     *  A) without_label = true
     *     → backend gera product = SEM_ETIQ (varia por label_type) + batch
     *       sintético.
     *     → operador informa quantity em KG (obrigatório > 0).
     *     → converte pra UM do produto antes de gravar.
     *     → label_type: 'bobina' (default, produto 404.000.069) ou 'bolacha'
     *       (produto 404.000.070). Retrocompat: quem não mandar continua
     *       gravando como bobina.
     *
     *  B) batch existe em db_sb8
     *     → operador bipou o lote E digitou quantidade EM KG.
     *     → backend usa product do SB8, converte quantity via kgToStorage
     *       usando a UM do produto (só divide por 1000 se UM=TN).
     *     → sb8_saldo_snapshot é o saldo SB8 as-is (sync já dá em UM real).
     *
     *  C) batch NÃO existe em db_sb8
     *     → cliente PRECISA mandar product + quantity (KG).
     *     → tenta descobrir a UM pelo product (via _lookupUnitByProduct);
     *       se o produto também não estiver em SB8, usa fator 1 (KG).
     *     → sb8_saldo_snapshot = null.
     */
    async addItem(countId, input = {}) {
        const {
            product:  clientProduct,
            batch:    clientBatch,
            quantity: clientQuantity,
            batch_id = null,
            without_label = false,
            label_type = 'bobina',   // 'bobina' | 'bolacha'
            owner      = 'propria',  // 'propria' | 'terceiro' (só relevante em bobina)
            // Nova flag: quando true, a quantidade vem JÁ na UM real do produto
            // (ex: 0.872 pra TN) e o backend grava direto, sem passar por
            // kgToStorage. Usada pela Leitura com pré-preenchimento SB8.
            // Comportamento default (false) mantém o fluxo antigo: operador
            // digita em KG e backend converte — operações e sem-etiqueta
            // continuam usando esse modo.
            quantity_in_real_unit = false
        } = input;

        // Validação da quantity DIGITADA:
        //   - modo legado (KG): sempre inteiro positivo
        //   - modo UM real: qualquer decimal positivo (TN tem casas decimais)
        const quantityNum = Number(String(clientQuantity).replace(',', '.'));
        if (quantity_in_real_unit) {
            if (!Number.isFinite(quantityNum) || quantityNum <= 0) {
                throw this._domainError(400, 'quantity_required',
                    'quantity é obrigatório e deve ser um número maior que zero.');
            }
        } else {
            if (!isValidIntegerQuantity(clientQuantity)) {
                throw this._domainError(400, 'quantity_required',
                    'quantity é obrigatório e deve ser um número inteiro maior que zero (em KG).');
            }
        }

        // Helper: grava o valor conforme o modo. Em modo UM real só arredonda
        // pra 4 casas (precisão do NUMERIC(16,4)); em modo legado aplica a
        // conversão KG → UM real via kgToStorage.
        const store = (qty, unit) =>
            quantity_in_real_unit
                ? Math.round(quantityNum * 10000) / 10000
                : kgToStorage(quantityNum, unit);

        // ---- Caso A: sem etiqueta ------------------------------------------
        if (without_label) {
            // Descobre o produto pelo tipo + owner. Se qualquer coisa vier
            // fora do esperado, cai no default seguro (bobina própria) em
            // vez de estourar erro — mantém retrocompat com clientes antigos.
            const byType   = WITHOUT_LABEL_PRODUCTS[label_type] || WITHOUT_LABEL_PRODUCTS.bobina;
            const semEtiqProduct = byType[owner] || byType.propria || WITHOUT_LABEL_PRODUCT;
            const isThirdParty   = owner === 'terceiro';

            const batch = await generateWithoutLabelBatch(countId, { isThirdParty });
            const unit = await _lookupUnitByProduct(semEtiqProduct);
            const storedQty = store(quantityNum, unit);
            return this._insertItem(countId, {
                product:            semEtiqProduct,
                batch,
                quantity:           storedQty,
                batch_id:           null,
                without_label:      true,
                from_sb8:           false,
                sb8_saldo_snapshot: null
            });
        }

        // ---- Caso B e C: precisam de código de lote ------------------------
        if (!clientBatch || String(clientBatch).trim() === '') {
            throw this._domainError(400, 'batch_required',
                'batch é obrigatório (ou use without_label:true).');
        }

        const batch = String(clientBatch).trim();
        const sb8Rows = await this._lookupSB8(batch);

        // ---- Caso B: está em SB8 --------------------------------------------
        if (sb8Rows.length > 0) {
            const uniqueProducts = [...new Set(sb8Rows.map(r => r.product))];

            // Desambigua produto quando SB8 tem múltiplos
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

            // Saldo SB8 já vem na UM real do Protheus — usa as-is.
            const relevantRows = uniqueProducts.length === 1
                ? sb8Rows
                : sb8Rows.filter(r => r.product === productFromSb8);
            const rawSaldo = relevantRows.reduce((sum, r) => sum + Number(r.saldo), 0);
            const unit = relevantRows[0]?.unit || null;
            const sb8Snapshot = sb8SaldoAsIs(rawSaldo);

            // Grava conforme o modo (UM real direto ou conversão KG→UM)
            const storedQty = store(quantityNum, unit);

            return this._insertItem(countId, {
                product:            productFromSb8,
                batch,
                quantity:           storedQty,
                batch_id,
                without_label:      false,
                from_sb8:           true,
                sb8_saldo_snapshot: sb8Snapshot
            });
        }

        // ---- Caso C: não está em SB8 ---------------------------------------
        if (!clientProduct || String(clientProduct).trim() === '') {
            throw this._domainError(400, 'product_required_not_in_sb8',
                `Lote ${batch} não existe em SB8. Informe product manualmente.`);
        }

        const product = String(clientProduct).trim();
        // Sem SB8 pro lote, tenta descobrir UM pelo próprio product em outros lotes.
        // Se também não achar, kgToStorage vai usar fator 1 (KG) — safe default.
        const unit = await _lookupUnitByProduct(product);
        const storedQty = store(quantityNum, unit);

        return this._insertItem(countId, {
            product,
            batch,
            quantity:           storedQty,
            batch_id,
            without_label:      false,
            from_sb8:           false,
            sb8_saldo_snapshot: null
        });
    },

    async _insertItem(countId, { product, batch, quantity, batch_id,
                                  without_label, from_sb8, sb8_saldo_snapshot }) {
        const { rows } = await db.query(
            `INSERT INTO tdb_inventory_count_item
                (count_id, product, batch, quantity, batch_id,
                 without_label, from_sb8, sb8_saldo_snapshot)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING id, count_id, product, batch, quantity, batch_id,
                       without_label, from_sb8, sb8_saldo_snapshot, created_at`,
            [countId, product, batch, quantity, batch_id,
             without_label, from_sb8, sb8_saldo_snapshot]
        );
        return rows[0];
    },

    /**
     * Só permite alterar quantity. A quantidade recebida é em KG e passa
     * pela mesma conversão do addItem — precisa saber a UM do produto do
     * item, que buscamos via lookup.
     */
    async updateItemQuantity(itemId, quantityKg) {
        // Recupera product do item pra descobrir a UM
        const { rows: [item] } = await db.query(
            `SELECT product FROM tdb_inventory_count_item WHERE id = $1`,
            [itemId]
        );
        if (!item) return null;

        const unit = await _lookupUnitByProduct(item.product);
        const storedQty = kgToStorage(quantityKg, unit);

        const { rows } = await db.query(
            `UPDATE tdb_inventory_count_item
                SET quantity = $2
              WHERE id = $1
              RETURNING id, count_id, product, batch, quantity`,
            [itemId, storedQty]
        );
        return rows[0] || null;
    },

    async removeItem(itemId) {
        const { rowCount } = await db.query(
            `DELETE FROM tdb_inventory_count_item WHERE id = $1`,
            [itemId]
        );
        return rowCount === 1;
    },

    async getItemById(itemId) {
        const { rows } = await db.query(
            `SELECT id, count_id, product, batch, quantity
               FROM tdb_inventory_count_item WHERE id = $1`,
            [itemId]
        );
        return rows[0] || null;
    }
};

module.exports = InventoryCountModel;
