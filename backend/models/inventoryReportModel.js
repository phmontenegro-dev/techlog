// ============================================================================
// models/inventoryReportModel.js
// Relatório Protheus — diferenças entre Techlog contado × SB8 congelado.
// ============================================================================
const db = require('../config/database');

const ReportModel = {

    /**
     * Gera as linhas do relatório. Filtros:
     *   - branchId
     *   - from, to (por applied_at)
     *   - appliedOnly (default true — só o que foi materializado)
     *   - onlyDivergent (só linhas com diff != 0)
     */
    async protheusReport({
        branchId = null,
        from = null, to = null,
        appliedOnly = true,
        onlyDivergent = false
    } = {}) {
        const conds = [];
        const params = [];

        // Lotes excluídos na conferência (final_quantity=0, marcados com a
        // bandeirinha) nunca aparecem no relatório — eles não representam
        // posição física, são só um "não confirmo esse lote aqui" do admin.
        conds.push('c.final_quantity > 0');

        if (appliedOnly) {
            conds.push('c.applied_at IS NOT NULL');
        }
        if (branchId) { params.push(branchId); conds.push(`s.branch_id = $${params.length}`); }
        if (from)     { params.push(from);     conds.push(`c.applied_at >= $${params.length}`); }
        if (to)       { params.push(to);       conds.push(`c.applied_at <= $${params.length}`); }
        if (onlyDivergent) {
            conds.push(`(
                (c.sb8_saldo_snapshot IS NOT NULL AND c.final_quantity <> c.sb8_saldo_snapshot)
                OR (c.sb8_saldo_snapshot IS NULL AND c.final_quantity > 0)
            )`);
        }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

        const { rows } = await db.query(
            `SELECT b.branch_code       AS filial,
                    b.protheus_code     AS filial_protheus,
                    b.branch_name,
                    s.street_name       AS faixa,
                    c.product           AS produto,
                    c.batch             AS lote,
                    sb8u.unit           AS um,
                    c.sb8_saldo_snapshot AS saldo_sb8,
                    c.final_quantity    AS saldo_techlog,
                    (c.final_quantity - COALESCE(c.sb8_saldo_snapshot, 0)) AS diferenca,
                    c.divergence_type,
                    c.without_label,
                    c.conferred_at,
                    c.applied_at,
                    uc.user_name        AS conferido_por,
                    ua.user_name        AS aplicado_por,
                    -- Ordem de leitura por rodada — vem da última sessão
                    -- FINALIZED de cada count_number pra essa faixa. Se o
                    -- lote não foi bipado em determinada rodada, vem NULL.
                    o1.reading_order    AS ordem_c1,
                    o2.reading_order    AS ordem_c2,
                    o3.reading_order    AS ordem_c3
               FROM tdb_inventory_conference c
               JOIN db_street s ON s.id = c.street_id
               JOIN db_branch b ON b.id = s.branch_id
               JOIN db_user  uc ON uc.id = c.conferred_by
          LEFT JOIN db_user  ua ON ua.id = c.applied_by
          LEFT JOIN LATERAL (
                SELECT unit FROM db_sb8
                 WHERE b8_produto = c.product AND unit IS NOT NULL
                 LIMIT 1
          ) sb8u ON TRUE
          LEFT JOIN LATERAL (
                SELECT ROW_NUMBER() OVER (ORDER BY i.created_at, i.id) AS reading_order,
                       i.product, i.batch, ic.count_number
                  FROM tdb_inventory_count ic
                  JOIN tdb_inventory_count_item i ON i.count_id = ic.id
                 WHERE ic.street_id = c.street_id
                   AND ic.count_number = 1
                   AND ic.status = 'finalized'
          ) o1 ON o1.product = c.product AND o1.batch = c.batch
          LEFT JOIN LATERAL (
                SELECT ROW_NUMBER() OVER (ORDER BY i.created_at, i.id) AS reading_order,
                       i.product, i.batch
                  FROM tdb_inventory_count ic
                  JOIN tdb_inventory_count_item i ON i.count_id = ic.id
                 WHERE ic.street_id = c.street_id
                   AND ic.count_number = 2
                   AND ic.status = 'finalized'
          ) o2 ON o2.product = c.product AND o2.batch = c.batch
          LEFT JOIN LATERAL (
                SELECT ROW_NUMBER() OVER (ORDER BY i.created_at, i.id) AS reading_order,
                       i.product, i.batch
                  FROM tdb_inventory_count ic
                  JOIN tdb_inventory_count_item i ON i.count_id = ic.id
                 WHERE ic.street_id = c.street_id
                   AND ic.count_number = 3
                   AND ic.status = 'finalized'
          ) o3 ON o3.product = c.product AND o3.batch = c.batch
               ${where}
              ORDER BY b.branch_code, s.street_name, c.product, c.batch`,
            params
        );

        // Sumário
        const summary = {
            total_items: rows.length,
            matching:      0,
            under_count:   0,   // techlog < sb8 (falta física)
            over_count:    0,   // techlog > sb8 (sobra física)
            not_in_sb8:    0,   // lote sem referência
            total_diff_positive: 0,
            total_diff_negative: 0
        };
        for (const r of rows) {
            const tech = Number(r.saldo_techlog || 0);
            const sb8  = r.saldo_sb8 !== null ? Number(r.saldo_sb8) : null;
            if (sb8 === null) {
                summary.not_in_sb8++;
            } else {
                const d = tech - sb8;
                if (d === 0) summary.matching++;
                else if (d < 0) { summary.under_count++; summary.total_diff_negative += d; }
                else            { summary.over_count++;  summary.total_diff_positive += d; }
            }
        }
        summary.net_diff = summary.total_diff_positive + summary.total_diff_negative;

        return { rows, summary };
    }
};

module.exports = ReportModel;
