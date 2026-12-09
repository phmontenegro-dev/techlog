// ============================================================================
// controllers/inventoryReportController.js
// ============================================================================
const ReportModel = require('../models/inventoryReportModel');

function parseFilters(q) {
    return {
        branchId:      q.branch_id ? parseInt(q.branch_id, 10) : null,
        from:          q.from || null,
        to:            q.to || null,
        appliedOnly:   q.applied_only !== 'false',
        onlyDivergent: q.only_divergent === 'true'
    };
}

function toCsv(rows) {
    if (rows.length === 0) return '';
    const cols = [
        'filial', 'filial_protheus', 'branch_name', 'faixa',
        'produto', 'lote', 'um',
        'ordem_c1', 'ordem_c2', 'ordem_c3',
        'saldo_sb8', 'saldo_techlog', 'diferenca',
        'divergence_type', 'without_label',
        'conferido_por', 'conferred_at',
        'aplicado_por', 'applied_at'
    ];
    // Formata Date pra 'YYYY-MM-DD HH:MM:SS' (Excel entende bem)
    const fmtDate = (d) => {
        if (!d) return '';
        const dt = d instanceof Date ? d : new Date(d);
        if (isNaN(dt.getTime())) return String(d);
        const p = (n) => String(n).padStart(2, '0');
        return `${dt.getFullYear()}-${p(dt.getMonth()+1)}-${p(dt.getDate())} ` +
               `${p(dt.getHours())}:${p(dt.getMinutes())}:${p(dt.getSeconds())}`;
    };
    const dateCols = new Set(['conferred_at', 'applied_at']);
    const esc = (v, col) => {
        if (v === null || v === undefined) return '';
        if (dateCols.has(col)) return fmtDate(v);
        const s = String(v);
        return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = cols.join(';');
    const body = rows.map(r => cols.map(c => esc(r[c], c)).join(';')).join('\n');
    return header + '\n' + body + '\n';
}

module.exports = {

    /**
     * GET /api/inventory/report/protheus
     * Query: ?branch_id=1&from=2026-08-01&to=2026-08-31
     *        &applied_only=true&only_divergent=false
     */
    async protheus(req, res) {
        try {
            const filters = parseFilters(req.query);
            const { rows, summary } = await ReportModel.protheusReport(filters);
            return res.json({
                generated_at: new Date().toISOString(),
                filters,
                items: rows,
                summary
            });
        } catch (err) {
            console.error('[inventory.report.protheus]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    /**
     * GET /api/inventory/report/protheus.csv
     * Mesmo filtro, formato CSV (separador ; pra Excel pt-BR).
     */
    async protheusCsv(req, res) {
        try {
            const filters = parseFilters(req.query);
            const { rows } = await ReportModel.protheusReport(filters);
            const csv = toCsv(rows);
            const fname = `inventario_protheus_${new Date().toISOString().slice(0,10)}.csv`;
            // BOM UTF-8 pra Excel abrir sem quebrar acentos
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
            return res.send('\uFEFF' + csv);
        } catch (err) {
            console.error('[inventory.report.protheusCsv]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};
