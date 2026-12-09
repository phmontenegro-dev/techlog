// ============================================================================
// models/inventoryLookupModel.js
// Consulta um código de lote em db_batch (o que a gente conhece) e em
// db_sb8 (o que o Protheus diz existir). Alimenta o "EXISTE NA B8?" do
// fluxograma.
//
// Etapa 1: o total_saldo é retornado AS-IS (na UM real do Protheus) —
// o sync já grava assim. A UM vem junto pra o frontend mostrar corretamente
// (ex: "0,872 TN" em vez de "872").
// ============================================================================
const db = require('../config/database');
const { sb8SaldoAsIs } = require('../utils/quantity');

const InventoryLookupModel = {

    /**
     * Busca por código de lote (batch).
     *
     * Retorna:
     * {
     *   batch: "LOTE_A",
     *   found: true|false,
     *   in_techlog: [ { id, product, batch, quantity } ],
     *   in_sb8: [ { product, batch, local, saldo, filial, unit } ],
     *   sb8_summary: {
     *     product: "PROD001",             // null se produtos ambíguos
     *     ambiguous_products: false,
     *     total_saldo: "0.8720",          // AS-IS, na UM real
     *     unit: "TN",                     // UM do produto
     *     locals: 2
     *   },
     *   recommendation: "auto_fill" | "manual_entry"
     * }
     */
    async lookupByBatch(batchCode) {
        const [tech, sb8] = await Promise.all([
            db.query(
                `SELECT id, product, batch, quantity
                   FROM db_batch
                  WHERE batch = $1
                  LIMIT 5`,
                [batchCode]
            ),
            db.query(
                `SELECT b8_produto AS product,
                        b8_lotectl AS batch,
                        b8_local   AS local,
                        b8_saldo   AS saldo,
                        b8_filial  AS filial,
                        unit
                   FROM db_sb8
                  WHERE b8_lotectl = $1
                  ORDER BY b8_saldo DESC`,
                [batchCode]
            )
        ]);

        let sb8_summary = null;
        if (sb8.rows.length > 0) {
            const uniqueProducts = [...new Set(sb8.rows.map(r => r.product))];
            const rawSaldo = sb8.rows.reduce((s, r) => s + Number(r.saldo), 0);
            const unit = sb8.rows[0]?.unit || null;
            sb8_summary = {
                product:            uniqueProducts.length === 1 ? uniqueProducts[0] : null,
                ambiguous_products: uniqueProducts.length > 1,
                candidate_products: uniqueProducts,
                // AS-IS: o sync já grava na UM real do Protheus.
                total_saldo:        String(sb8SaldoAsIs(rawSaldo)),
                unit:               unit,
                locals:             sb8.rows.length
            };
        }

        return {
            batch:      batchCode,
            found:      tech.rows.length > 0 || sb8.rows.length > 0,
            in_techlog: tech.rows,
            in_sb8:     sb8.rows,
            sb8_summary,
            recommendation: sb8.rows.length > 0 && sb8_summary.product
                ? 'auto_fill'
                : 'manual_entry'
        };
    },

    /**
     * Sugere o produto baseado em SB8 quando só temos o batch — útil pro
     * frontend pré-preencher.
     */
    async suggestProductForBatch(batchCode) {
        const { rows } = await db.query(
            `SELECT b8_produto AS product, COUNT(*) AS n
               FROM db_sb8
              WHERE b8_lotectl = $1
              GROUP BY b8_produto
              ORDER BY n DESC
              LIMIT 1`,
            [batchCode]
        );
        return rows[0] ? rows[0].product : null;
    }
};

module.exports = InventoryLookupModel;
