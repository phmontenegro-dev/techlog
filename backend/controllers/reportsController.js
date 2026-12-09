// ============================================================================
// controllers/reportsController.js
// ============================================================================
const ReportsModel = require('../models/reportsModel');

// Formata Date pra 'YYYY-MM-DD HH:MM:SS' (Excel entende bem)
function fmtDate(d) {
    if (!d) return '';
    const dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt.getTime())) return String(d);
    const p = n => String(n).padStart(2, '0');
    return `${dt.getFullYear()}-${p(dt.getMonth()+1)}-${p(dt.getDate())} ` +
           `${p(dt.getHours())}:${p(dt.getMinutes())}:${p(dt.getSeconds())}`;
}

function toCsv(rows, cols, dateCols = new Set()) {
    if (rows.length === 0) return '';
    const esc = (v, col) => {
        if (v === null || v === undefined) return '';
        const s = dateCols.has(col) ? fmtDate(v) : String(v);
        return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = cols.join(';');
    const lines = rows.map(r => cols.map(c => esc(r[c], c)).join(';'));
    return [header, ...lines].join('\n');
}

const reportsController = {

    /**
     * GET /api/reports/movements
     * Filtros: branch_id, mov_type, product, batch, from, to, limit
     */
    async movements(req, res) {
        try {
            const rows = await ReportsModel.movements({
                branchId: req.query.branch_id || null,
                movType:  req.query.mov_type  || null,
                product:  req.query.product   || null,
                batch:    req.query.batch     || null,
                from:     req.query.from      || null,
                to:       req.query.to        || null,
                limit:    req.query.limit
            });
            return res.json({ movements: rows, total: rows.length });
        } catch (err) {
            console.error('[reports.movements]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async movementsCsv(req, res) {
        try {
            const rows = await ReportsModel.movements({
                branchId: req.query.branch_id || null,
                movType:  req.query.mov_type  || null,
                product:  req.query.product   || null,
                batch:    req.query.batch     || null,
                from:     req.query.from      || null,
                to:       req.query.to        || null,
                limit:    req.query.limit || 2000
            });
            const cols = ['created_at', 'mov_type', 'branch_name', 'product', 'batch',
                           'quantity', 'unit',
                           'street_origin', 'street_destination', 'machine_name', 'truck_plate', 'user_name'];
            const csv = toCsv(rows, cols, new Set(['created_at']));
            const fname = `movimentacoes_${new Date().toISOString().slice(0, 10)}.csv`;
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
            return res.send('\uFEFF' + csv);
        } catch (err) {
            console.error('[reports.movementsCsv]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/reports/current-stock
     * Filtros: branch_id, product, batch, limit
     */
    async currentStock(req, res) {
        try {
            const rows = await ReportsModel.currentStock({
                branchId: req.query.branch_id || null,
                product:  req.query.product   || null,
                batch:    req.query.batch     || null,
                limit:    req.query.limit
            });
            return res.json({ stock: rows, total: rows.length });
        } catch (err) {
            console.error('[reports.currentStock]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    async currentStockCsv(req, res) {
        try {
            const rows = await ReportsModel.currentStock({
                branchId: req.query.branch_id || null,
                product:  req.query.product   || null,
                batch:    req.query.batch     || null,
                limit:    req.query.limit || 2000
            });
            const cols = ['branch_name', 'street_name', 'zone', 'product', 'batch',
                           'quantity', 'unit', 'moved_at', 'last_moved_by'];
            const csv = toCsv(rows, cols, new Set(['moved_at']));
            const fname = `estoque_atual_${new Date().toISOString().slice(0, 10)}.csv`;
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
            return res.send('\uFEFF' + csv);
        } catch (err) {
            console.error('[reports.currentStockCsv]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/reports/lot-lookup?branch_id=&batch=
     * Consulta simples pra chão de fábrica: digita o lote (ou parte dele),
     * vê a última posição/evento conhecido. Aberta pra Operador também.
     */
    async lotLookup(req, res) {
        try {
            const { branch_id, batch } = req.query;
            if (!branch_id) return res.status(400).json({ error: 'branch_id é obrigatório.' });
            if (!batch || !batch.trim()) return res.status(400).json({ error: 'Informe o lote pra buscar.' });

            const rows = await ReportsModel.lotLookup({ branchId: branch_id, batch: batch.trim() });
            return res.json({ results: rows, total: rows.length });
        } catch (err) {
            console.error('[reports.lotLookup]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/reports/street-lots?street_id=
     * Digita/seleciona a faixa, vê os lotes que estão lá agora.
     */
    async streetLots(req, res) {
        try {
            const { street_id } = req.query;
            if (!street_id) return res.status(400).json({ error: 'street_id é obrigatório.' });

            const rows = await ReportsModel.streetLots({ streetId: street_id });
            return res.json({ lots: rows, total: rows.length });
        } catch (err) {
            console.error('[reports.streetLots]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/reports/product-lookup?q=termo
     *
     * Busca de produto por descrição OU código na db_sb1. Aceita mínimo
     * 2 caracteres (o model responde com [] pra menos). O frontend
     * renderiza cards com todas as infos.
     */
    async productLookup(req, res) {
        try {
            const { q, limit } = req.query;
            if (!q || String(q).trim().length < 2) {
                return res.json({ products: [], total: 0, hint: 'Digite pelo menos 2 caracteres.' });
            }
            const rows = await ReportsModel.productLookup({ q, limit });
            return res.json({ products: rows, total: rows.length });
        } catch (err) {
            console.error('[reports.productLookup]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/reports/active-users
     * Só admin. Retorna quem está com sessão ativa + estatística de lotes
     * bipados nas últimas 24h. Frontend costuma re-pollar a cada X seg.
     */
    async activeUsers(req, res) {
        try {
            const rows = await ReportsModel.activeUsers();
            return res.json({ users: rows, total: rows.length, at: Date.now() });
        } catch (err) {
            console.error('[reports.activeUsers]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};

module.exports = reportsController;
