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
        // Por rodada: ordem física, quantidade bipada e user responsável.
        // "contagem_N" fica NULL se o lote não foi bipado naquela rodada.
        'ordem_c1', 'contagem_1', 'user_contagem_1',
        'ordem_c2', 'contagem_2', 'user_contagem_2',
        'ordem_c3', 'contagem_3', 'user_contagem_3',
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
    // Colunas numéricas: convertem ponto decimal pra vírgula (padrão pt-BR).
    // O Excel pt-BR lia "1.2860" como 12860 por achar que o ponto era
    // separador de milhar — mesmo problema que tinha no SB7.
    const numCols = new Set([
        'saldo_sb8', 'saldo_techlog', 'diferenca',
        'contagem_1', 'contagem_2', 'contagem_3'
    ]);
    const fmtBr = v => {
        const n = Number(v);
        if (!Number.isFinite(n)) return '';
        // Preserva as casas decimais originais (não força 4 como no SB7),
        // porque aqui a precisão vem do cálculo do backend.
        return String(v).replace('.', ',');
    };
    const esc = (v, col) => {
        if (v === null || v === undefined) return '';
        if (dateCols.has(col)) return fmtDate(v);
        if (numCols.has(col))  return fmtBr(v);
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
    },

    // ========================================================================
    // Export SB7 \u2014 gera CSV no formato da tabela SB7 do Protheus,
    // considerando s\u00F3 confer\u00EAncias APLICADAS de uma filial.
    //
    // Fluxo:
    //   GET /api/inventory/report/sb7?branch_id=1       \u2192 JSON (preview)
    //   GET /api/inventory/report/sb7.csv?branch_id=1   \u2192 download CSV
    //
    // O CSV segue o layout esperado pelo import do Protheus:
    //   - Separador ;
    //   - Encoding ANSI (Windows-1252) \u2014 Excel BR abre, Protheus importa
    //   - Datas no formato AAAAMMDD
    //   - Header com os nomes das colunas B7_*
    // ========================================================================

    async sb7(req, res) {
        try {
            const branchId = req.query.branch_id ? parseInt(req.query.branch_id, 10) : null;
            if (!branchId) return res.status(400).json({ error: 'branch_id \u00E9 obrigat\u00F3rio.' });
            const items = await ReportModel.sb7Export({ branchId });
            return res.json({
                generated_at: new Date().toISOString(),
                branch_id:    branchId,
                total:        items.length,
                items
            });
        } catch (err) {
            console.error('[inventory.report.sb7]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    async sb7Csv(req, res) {
        try {
            const branchId = req.query.branch_id ? parseInt(req.query.branch_id, 10) : null;
            if (!branchId) return res.status(400).json({ error: 'branch_id \u00E9 obrigat\u00F3rio.' });

            const items = await ReportModel.sb7Export({ branchId });

            // Colunas na ordem exata esperada pelo import SB7 do Protheus
            // (modelo enxuto fornecido pela operação — 11 colunas).
            // B7_LOTECTL no meio, B7_CONTAGE no fim.
            const cols = [
                'B7_FILIAL','B7_COD','B7_LOCAL','B7_DOC','B7_QUANT',
                'B7_DATA','B7_LOTECTL','B7_DTVALID','B7_LOCALIZ','B7_NUMSERI',
                'B7_CONTAGE'
            ];

            // Escapar valor pra CSV (separador ;)
            const esc = v => {
                if (v === null || v === undefined) return '';
                const s = String(v);
                return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
            };

            const header = cols.join(';');
            const body   = items.map(it => cols.map(c => esc(it[c])).join(';')).join('\n');
            const csv    = header + '\n' + body + '\n';

            // Tenta encode em Windows-1252 (ANSI) \u2014 formato que o Protheus
            // importa. Se o iconv-lite n\u00E3o estiver dispon\u00EDvel por qualquer
            // motivo, cai pra UTF-8 com BOM (ainda importa, s\u00F3 sem acentos
            // corretos).
            let payload;
            let charset = 'windows-1252';
            try {
                const iconv = require('iconv-lite');
                payload = iconv.encode(csv, 'win1252');
            } catch {
                payload = Buffer.from('\uFEFF' + csv, 'utf8');
                charset = 'utf-8';
            }

            const dt = new Date();
            const pad = (n, w) => String(n).padStart(w, '0');
            const stamp = `${dt.getFullYear()}${pad(dt.getMonth()+1,2)}${pad(dt.getDate(),2)}`;
            const fname = `SB7_${stamp}_filial${req.query.branch_id}.csv`;

            res.setHeader('Content-Type', `text/csv; charset=${charset}`);
            res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
            return res.send(payload);
        } catch (err) {
            console.error('[inventory.report.sb7Csv]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    // ------------------------------------------------------------------------
    // GET /api/inventory/report/sb7.txt
    //
    // Mesma lógica do sb7Csv, mas formato TXT pipe-delimited:
    //   |valor|valor|valor|...|
    // Começa e termina com pipe, sem linha de cabeçalho, uma linha por item.
    // Encoding Windows-1252 (padrão Protheus) — se iconv-lite não estiver
    // disponível, cai pra UTF-8 com BOM.
    //
    // Se algum valor contiver pipe, substitui por espaço pra não quebrar o
    // layout (evento raro — lotes/produtos não têm pipe).
    // ------------------------------------------------------------------------
    async sb7Txt(req, res) {
        try {
            const branchId = req.query.branch_id ? parseInt(req.query.branch_id, 10) : null;
            if (!branchId) return res.status(400).json({ error: 'branch_id é obrigatório.' });

            const items = await ReportModel.sb7Export({ branchId });

            const cols = [
                'B7_FILIAL','B7_COD','B7_LOCAL','B7_DOC','B7_QUANT',
                'B7_DATA','B7_LOTECTL','B7_DTVALID','B7_LOCALIZ','B7_NUMSERI',
                'B7_CONTAGE'
            ];

            // Troca pipe por espaço só por segurança (caso algum campo venha com |).
            const san = v => {
                if (v === null || v === undefined) return '';
                return String(v).replace(/\|/g, ' ');
            };

            // Formato por linha: |v1|v2|...|vn| (pipe no começo e no fim).
            const body = items
                .map(it => '|' + cols.map(c => san(it[c])).join('|') + '|')
                .join('\n');
            const txt = body + '\n';

            let payload;
            let charset = 'windows-1252';
            try {
                const iconv = require('iconv-lite');
                payload = iconv.encode(txt, 'win1252');
            } catch {
                payload = Buffer.from('﻿' + txt, 'utf8');
                charset = 'utf-8';
            }

            const dt = new Date();
            const pad = (n, w) => String(n).padStart(w, '0');
            const stamp = `${dt.getFullYear()}${pad(dt.getMonth()+1,2)}${pad(dt.getDate(),2)}`;
            const fname = `SB7_${stamp}_filial${req.query.branch_id}.txt`;

            res.setHeader('Content-Type', `text/plain; charset=${charset}`);
            res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
            return res.send(payload);
        } catch (err) {
            console.error('[inventory.report.sb7Txt]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    // ------------------------------------------------------------------------
    // GET /api/inventory/report/sem-etiquetas.csv
    //
    // CSV com todos os lotes SEM ETIQUETA bipados (de sessões finalizadas),
    // opcionalmente filtrados por filial. Encoding Windows-1252 (padrão
    // Protheus); fallback UTF-8 com BOM.
    //
    // Colunas:
    //   Filial;Faixa;Contagem;Posição;Lote;Terceiro;Produto;Quantidade;Bipado em
    // ------------------------------------------------------------------------
    async semEtiquetasCsv(req, res) {
        try {
            const branchId = req.query.branch_id ? parseInt(req.query.branch_id, 10) : null;
            const rows = await ReportModel.semEtiquetasExport({ branchId });

            const cols = [
                'Filial','Faixa','Contagem','Posição','Lote',
                'Terceiro','Produto','Quantidade','Bipado em'
            ];

            // Escapar valor pra CSV (separador ;)
            const esc = v => {
                if (v === null || v === undefined) return '';
                const s = String(v);
                return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
            };

            // Formata timestamp pra dd/mm/aaaa hh:mm (padrão BR, legível)
            const fmtDt = iso => {
                if (!iso) return '';
                const d = new Date(iso);
                if (isNaN(d.getTime())) return '';
                const pad = (n) => String(n).padStart(2, '0');
                return `${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()} ` +
                       `${pad(d.getHours())}:${pad(d.getMinutes())}`;
            };

            // Formata quantidade com vírgula decimal pt-BR
            const fmtQ = n => {
                const x = Number(n);
                if (!Number.isFinite(x)) return '';
                return x.toFixed(4).replace('.', ',');
            };

            const header = cols.join(';');
            const body   = rows.map(r => [
                r.filial,
                r.faixa,
                `C${r.contagem}`,
                r.posicao || '',
                r.lote,
                r.terceiro ? 'Sim' : 'Não',
                r.produto,
                fmtQ(r.quantidade),
                fmtDt(r.bipado_em)
            ].map(esc).join(';')).join('\n');
            const csv = header + '\n' + body + '\n';

            let payload;
            let charset = 'windows-1252';
            try {
                const iconv = require('iconv-lite');
                payload = iconv.encode(csv, 'win1252');
            } catch {
                payload = Buffer.from('\uFEFF' + csv, 'utf8');
                charset = 'utf-8';
            }

            const dt = new Date();
            const pad = (n, w) => String(n).padStart(w, '0');
            const stamp = `${dt.getFullYear()}${pad(dt.getMonth()+1,2)}${pad(dt.getDate(),2)}`;
            const suffix = branchId ? `_filial${branchId}` : '_todas';
            const fname = `sem_etiquetas_${stamp}${suffix}.csv`;

            res.setHeader('Content-Type', `text/csv; charset=${charset}`);
            res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
            return res.send(payload);
        } catch (err) {
            console.error('[inventory.report.semEtiquetasCsv]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    }
};
