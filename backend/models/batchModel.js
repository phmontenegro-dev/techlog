// ============================================================================
// models/batchModel.js
// Lotes conhecidos pelo Techlog (db_batch).
//
// PARTICULARIDADES:
//   - Sem coluna `active` no schema. Lote é um FATO histórico.
//   - Não tem DELETE. Se um lote foi movimentado, precisa continuar existindo
//     pra manter integridade do log/transacionais.
//   - batch + product são IMUTÁVEIS. Só `quantity` pode ser alterada
//     (por acerto de estoque, contagem, etc.).
// ============================================================================
const db = require('../config/database');

const BatchModel = {

    /**
     * Lista com filtros opcionais:
     *   - q          : busca livre em batch OU product (ILIKE)
     *   - product    : filtro exato por produto
     *   - onlyStock  : só lotes com quantity > 0
     */
    async list({ q = null, product = null, onlyStock = false,
                 limit = 500, offset = 0 } = {}) {
        const params = [];
        const where  = [];
        if (q) {
            params.push(`%${q}%`);
            where.push(`(batch ILIKE $${params.length} OR product ILIKE $${params.length})`);
        }
        if (product) {
            params.push(product);
            where.push(`product = $${params.length}`);
        }
        if (onlyStock) where.push(`quantity > 0`);
        const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

        params.push(limit); const pL = params.length;
        params.push(offset); const pO = params.length;

        const { rows } = await db.query(
            `SELECT id, batch, product, quantity, created_at, updated_at
               FROM db_batch
               ${whereSql}
              ORDER BY created_at DESC
              LIMIT $${pL} OFFSET $${pO}`,
            params
        );
        return rows;
    },

    async findById(id) {
        const { rows } = await db.query(
            `SELECT id, batch, product, quantity, created_at, updated_at
               FROM db_batch WHERE id = $1 LIMIT 1`,
            [id]
        );
        return rows[0] || null;
    },

    /**
     * Confere existência pela chave natural (product + batch).
     */
    async findByProductAndBatch(product, batch) {
        const { rows } = await db.query(
            `SELECT id, batch, product, quantity FROM db_batch
              WHERE product = $1 AND batch = $2 LIMIT 1`,
            [product, batch]
        );
        return rows[0] || null;
    },

    async create({ batch, product, quantity = 0 }) {
        const { rows } = await db.query(
            `INSERT INTO db_batch (batch, product, quantity)
             VALUES ($1, $2, $3)
             RETURNING id, batch, product, quantity, created_at`,
            [batch, product, quantity]
        );
        return rows[0];
    },

    /**
     * Só quantity é editável. batch e product são imutáveis.
     */
    async updateQuantity(id, quantity) {
        const { rows } = await db.query(
            `UPDATE db_batch SET quantity = $2 WHERE id = $1
             RETURNING id, batch, product, quantity, created_at, updated_at`,
            [id, quantity]
        );
        return rows[0] || null;
    }
};

module.exports = BatchModel;
