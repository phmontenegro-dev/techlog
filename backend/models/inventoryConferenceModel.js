// ============================================================================
// models/inventoryConferenceModel.js
//
// Lógica da CONFERÊNCIA — o lado direito do fluxograma. Compara C1 e C2
// lote a lote e classifica o status de cada um.
// ============================================================================
const db = require('../config/database');

const ConferenceModel = {

    /**
     * Utilitário — carrega os itens da última sessão FINALIZED de cada round
     * (1, 2 e 3) para uma faixa. Se um round não tem finalized, vem [].
     *
     * Cada item traz `reading_order` — a posição sequencial (1, 2, 3...) em
     * que o operador bipou o lote dentro daquela sessão de contagem.
     */
    async _loadCountsForStreet(streetId) {
        // Buscamos a UM do produto via LATERAL join com db_sb8 — o snapshot
        // de UM não é gravado na contagem (pra evitar duplicar dado que já
        // existe no SB8), então lookamos agora. Um produto pode estar em
        // vários locais/filiais mas a UM é sempre a mesma, LIMIT 1 basta.
        const { rows } = await db.query(
            `SELECT c.id, c.count_number, c.user_id, c.finalized_at,
                    u.user_name,
                    i.product, i.batch, i.quantity,
                    i.sb8_saldo_snapshot,
                    i.from_sb8, i.without_label,
                    sb8.unit,
                    ROW_NUMBER() OVER (
                        PARTITION BY c.id
                        ORDER BY i.created_at, i.id
                    ) AS reading_order
               FROM tdb_inventory_count c
               JOIN db_user u ON u.id = c.user_id
          LEFT JOIN tdb_inventory_count_item i ON i.count_id = c.id
          LEFT JOIN LATERAL (
                SELECT unit FROM db_sb8
                 WHERE b8_produto = i.product AND unit IS NOT NULL
                 LIMIT 1
          ) sb8 ON TRUE
              WHERE c.street_id = $1
                AND c.status    = 'finalized'
              ORDER BY c.count_number, i.created_at, i.id`,
            [streetId]
        );

        const bucket = { 1: null, 2: null, 3: null };
        for (const r of rows) {
            if (!bucket[r.count_number]) {
                bucket[r.count_number] = {
                    session_id: r.id,
                    count_number: r.count_number,
                    user_name: r.user_name,
                    finalized_at: r.finalized_at,
                    items: []
                };
            }
            if (r.product) {  // só empurra item se de fato tem
                bucket[r.count_number].items.push({
                    product: r.product,
                    batch: r.batch,
                    quantity: r.quantity,
                    sb8_saldo_snapshot: r.sb8_saldo_snapshot,
                    from_sb8: r.from_sb8,
                    without_label: r.without_label,
                    unit: r.unit || null,   // ← NOVO: UM real do produto no SB8
                    reading_order: Number(r.reading_order)
                });
            }
        }
        return bucket;
    },

    /**
     * Preview da conferência — a "COMPARATIVO ENTRE 1 E 2 CONTAGEM"
     * do fluxograma. Só duas contagens — qualquer divergência (presença
     * ou quantidade) vai direto pra conferência manual, sem 3ª rodada
     * automática.
     *
     * Cada lote (product+batch) que apareceu em qualquer contagem vira
     * uma linha, com seu status:
     *   - match        : bateu certinho, auto-confirma
     *   - needs_manual : qualquer divergência (quantidade ou presença) → admin decide
     */
    async previewForStreet(streetId) {
        const counts = await this._loadCountsForStreet(streetId);
        const c1 = counts[1], c2 = counts[2];

        // Faixa precisa ter pelo menos C1 e C2 finalizadas
        if (!c1 || !c2) {
            return {
                counts_available: {
                    c1: !!c1, c2: !!c2
                },
                ready_for_conference: false,
                reason: 'Precisa de C1 e C2 finalizadas.',
                items: [],
                summary: null
            };
        }

        // Indexa por (product|batch)
        const key = (p, b) => `${p}|${b}`;
        const idx = (items) => Object.fromEntries((items || []).map(i => [key(i.product, i.batch), i]));
        const map1 = idx(c1.items);
        const map2 = idx(c2.items);

        const allKeys = new Set([
            ...Object.keys(map1),
            ...Object.keys(map2)
        ]);

        const items = [];
        for (const k of allKeys) {
            const i1 = map1[k] || null;
            const i2 = map2[k] || null;

            const anyItem = i1 || i2;
            const product = anyItem.product;
            const batch   = anyItem.batch;

            // Snapshot vem de qualquer contagem que tenha (todas devem ser iguais
            // desde que B8 esteja congelado durante o inventário)
            const sb8_snapshot =
                (i1 && i1.sb8_saldo_snapshot) ||
                (i2 && i2.sb8_saldo_snapshot) || null;

            const inC1 = i1 !== null;
            const inC2 = i2 !== null;

            let status;
            let suggested = null;
            let reason = null;

            if (inC1 && inC2) {
                if (Number(i1.quantity) === Number(i2.quantity)) {
                    status = 'match';
                    suggested = i1.quantity;
                } else {
                    status = 'needs_manual';
                    reason = `C1=${i1.quantity} ≠ C2=${i2.quantity}`;
                }
            } else if (inC1 && !inC2) {
                status = 'needs_manual';
                reason = 'Lote apareceu em C1 mas não em C2';
            } else if (!inC1 && inC2) {
                status = 'needs_manual';
                reason = 'Lote apareceu em C2 mas não em C1';
            }

            // UM vem de qualquer contagem (mesma UM sempre — vem do SB8)
            const unit = (i1 && i1.unit) || (i2 && i2.unit) || null;

            items.push({
                product, batch,
                c1_quantity: i1 ? i1.quantity : null,
                c2_quantity: i2 ? i2.quantity : null,
                c1_order: i1 ? i1.reading_order : null,
                c2_order: i2 ? i2.reading_order : null,
                sb8_saldo_snapshot: sb8_snapshot,
                unit,                                   // ← NOVO
                without_label: !!(anyItem.without_label),
                status,
                suggested_final_quantity: suggested,
                reason
            });
        }

        // Ordena: divergentes primeiro (mais úteis pra UI)
        const rank = { needs_manual: 0, match: 1 };
        items.sort((a, b) => rank[a.status] - rank[b.status]
                          || a.product.localeCompare(b.product)
                          || a.batch.localeCompare(b.batch));

        const summary = {
            total_items: items.length,
            match:        items.filter(i => i.status === 'match').length,
            needs_manual: items.filter(i => i.status === 'needs_manual').length
        };

        return {
            counts_available: { c1: true, c2: true },
            ready_for_conference: true,   // sempre pronta pra conferir — divergência vai pra needs_manual, admin resolve manualmente
            items,
            summary,
            counts: {
                c1: { session_id: c1.session_id, user_name: c1.user_name, finalized_at: c1.finalized_at, items_count: c1.items.length },
                c2: { session_id: c2.session_id, user_name: c2.user_name, finalized_at: c2.finalized_at, items_count: c2.items.length }
            }
        };
    },

    /**
     * Verifica se a faixa tem alguma conferência já APLICADA — se sim,
     * bloqueia refazer conferência (imutável após apply).
     */
    async hasAppliedRows(streetId) {
        const { rows } = await db.query(
            `SELECT 1 FROM tdb_inventory_conference
              WHERE street_id = $1 AND applied_at IS NOT NULL
              LIMIT 1`,
            [streetId]
        );
        return rows.length > 0;
    },

    async hasConferenceRows(streetId) {
        const { rows } = await db.query(
            `SELECT 1 FROM tdb_inventory_conference
              WHERE street_id = $1 LIMIT 1`,
            [streetId]
        );
        return rows.length > 0;
    },

    /**
     * Persiste as resoluções na tabela de conferência. Chamado dentro de
     * uma transação pelo controller.
     *
     * resolutions: [{ product, batch, final_quantity, divergence_type,
     *                 without_label, sb8_saldo_snapshot }]
     */
    async _persistResolutions(client, { streetId, userId, resolutions }) {
        // Se já tem rows não-aplicadas, apaga pra sobrescrever
        await client.query(
            `DELETE FROM tdb_inventory_conference
              WHERE street_id = $1 AND applied_at IS NULL`,
            [streetId]
        );

        for (const r of resolutions) {
            await client.query(
                `INSERT INTO tdb_inventory_conference
                    (street_id, product, batch,
                     quantity_c1, quantity_c2, quantity_c3, final_quantity,
                     divergence_type, without_label,
                     sb8_saldo_snapshot,
                     conferred_by, conferred_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())`,
                [streetId, r.product, r.batch,
                 r.quantity_c1, r.quantity_c2, r.quantity_c3, r.final_quantity,
                 r.divergence_type, r.without_label || false,
                 r.sb8_saldo_snapshot,
                 userId]
            );
        }
    },

    async listForStreet(streetId) {
        const { rows } = await db.query(
            `SELECT c.id, c.product, c.batch, c.batch_id,
                    c.quantity_c1, c.quantity_c2, c.quantity_c3, c.final_quantity,
                    c.divergence_type, c.without_label, c.sb8_saldo_snapshot,
                    c.conferred_by, c.conferred_at,
                    c.applied_at, c.applied_by,
                    u.user_name AS conferred_by_name,
                    sb8.unit
               FROM tdb_inventory_conference c
               JOIN db_user u ON u.id = c.conferred_by
          LEFT JOIN LATERAL (
                SELECT unit FROM db_sb8
                 WHERE b8_produto = c.product AND unit IS NOT NULL
                 LIMIT 1
          ) sb8 ON TRUE
              WHERE c.street_id = $1
              ORDER BY c.product, c.batch`,
            [streetId]
        );
        return rows;
    }
};

module.exports = ConferenceModel;
