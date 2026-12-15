// ============================================================================
// controllers/inventoryConferenceController.js
// ============================================================================
const db              = require('../config/database');
const ConferenceModel = require('../models/inventoryConferenceModel');
const StreetModel     = require('../models/streetModel');
const pdfExport       = require('../services/conferencePdfExportService');

const inventoryConferenceController = {

    /**
     * GET /api/inventory/conference/street/:street_id/preview
     */
    async preview(req, res) {
        try {
            const streetId = req.params.street_id;
            const street = await StreetModel.findById(streetId);
            if (!street) return res.status(404).json({ error: 'Faixa não encontrada.' });

            const preview = await ConferenceModel.previewForStreet(streetId);
            return res.json({
                street: {
                    id: street.id,
                    street_name: street.street_name,
                    branch_id: street.branch_id,
                    branch_name: street.branch_name,
                    branch_code: street.branch_code
                },
                ...preview
            });
        } catch (err) {
            console.error('[inventory.conference.preview]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    /**
     * GET /api/inventory/conference/street/:street_id/preview.pdf
     *
     * Gera a FOLHA DE CONFERÊNCIA em PDF — usada pelo conferente como material
     * físico pra ir até o galpão, validar os pallets e anotar os valores
     * finais à mão, pra depois alimentar no sistema.
     *
     * Só funciona pra conferências ainda não aplicadas: depois do apply a
     * folha perde sentido (o objetivo é justamente apoiar a decisão).
     */
    async previewPdf(req, res) {
        try {
            const streetId = req.params.street_id;
            const { buffer, filename } = await pdfExport.generatePreviewPdf(streetId);

            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Length', buffer.length);
            // attachment força download (vs inline que abriria no browser).
            // O Reading.jsx usa fetch+blob, então o nome aqui serve só como
            // fallback — o frontend também renomeia no momento do download.
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
            return res.end(buffer);
        } catch (err) {
            if (err.status) {
                return res.status(err.status).json({
                    error: err.message,
                    code: err.code || undefined
                });
            }
            console.error('[inventory.conference.previewPdf]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        }
    },

    /**
     * POST /api/inventory/conference/street/:street_id/confirm
     *
     * Body: {
     *   resolutions: [
     *     { product, batch, final_quantity, exclude?: false }
     *   ]
     * }
     *
     * Cada lote da união C1∪C2 precisa ter resolução. Se algum ficou de
     * fora, retorna 409 com a lista dos que faltaram. `exclude:true` marca
     * como não presente (final_quantity vira 0 no banco).
     *
     * A conferência não pode ser refeita depois de aplicada — retorna 409.
     */
    async confirm(req, res) {
        const client = await db.getClient();
        try {
            const streetId = req.params.street_id;
            const street = await StreetModel.findById(streetId);
            if (!street) return res.status(404).json({ error: 'Faixa não encontrada.' });

            // Bloqueio: aplicada = imutável
            if (await ConferenceModel.hasAppliedRows(streetId)) {
                return res.status(409).json({
                    error: 'Conferência dessa faixa já foi aplicada — não pode refazer.',
                    code: 'conference_already_applied'
                });
            }

            const { resolutions = [] } = req.body || {};
            if (!Array.isArray(resolutions)) {
                return res.status(400).json({ error: 'resolutions deve ser array.' });
            }

            // Carrega preview pra validar
            const preview = await ConferenceModel.previewForStreet(streetId);
            if (!preview.counts_available.c1 || !preview.counts_available.c2) {
                return res.status(400).json({
                    error: 'Faixa não tem C1 e C2 finalizadas.',
                    code: 'not_enough_counts'
                });
            }

            // Indexa as resoluções recebidas
            const resIdx = new Map();
            for (const r of resolutions) {
                if (!r.product || !r.batch) {
                    return res.status(400).json({
                        error: 'Cada resolução precisa de product e batch.'
                    });
                }
                resIdx.set(`${r.product}|${r.batch}`, r);
            }

            // Confere que todos os lotes do preview têm resolução
            const missing = [];
            for (const item of preview.items) {
                if (!resIdx.has(`${item.product}|${item.batch}`)) {
                    missing.push({ product: item.product, batch: item.batch });
                }
            }
            if (missing.length > 0) {
                return res.status(409).json({
                    error: `Faltam ${missing.length} resoluções — todos os lotes do inventário precisam de decisão.`,
                    code: 'unresolved_items',
                    missing
                });
            }

            // Confere que resolutions não tem lote fora da união
            const previewKeys = new Set(preview.items.map(i => `${i.product}|${i.batch}`));
            const extras = [];
            for (const r of resolutions) {
                if (!previewKeys.has(`${r.product}|${r.batch}`)) {
                    extras.push({ product: r.product, batch: r.batch });
                }
            }
            if (extras.length > 0) {
                return res.status(400).json({
                    error: `${extras.length} lotes das resoluções não foram contados em nenhuma sessão.`,
                    code: 'unknown_items',
                    extras
                });
            }

            // Monta linhas pra persistir
            const rowsToInsert = preview.items.map(item => {
                const r = resIdx.get(`${item.product}|${item.batch}`);
                let finalQty;
                if (r.exclude === true) {
                    finalQty = 0;
                } else if (r.final_quantity === undefined || r.final_quantity === null) {
                    throw Object.assign(new Error(
                        `Resolução do lote ${item.product}/${item.batch} sem final_quantity ` +
                        `(use exclude:true pra marcar como não presente).`
                    ), { status: 400 });
                } else {
                    // Aqui aceita decimal — diferente da leitura/operações,
                    // a resolução manual da conferência pode legitimamente
                    // precisar bater com um saldo do Protheus não-inteiro
                    // (ex: produto medido em TN, já convertido).
                    const n = Number(r.final_quantity);
                    if (r.final_quantity === '' || isNaN(n) || n < 0) {
                        throw Object.assign(new Error(
                            `final_quantity inválido em ${item.product}/${item.batch} — ` +
                            `precisa ser um número maior ou igual a zero.`
                        ), { status: 400 });
                    }
                    finalQty = n;
                }

                // Deduz divergence_type
                let divergence_type = item.status === 'match' ? 'none' : 'manual';

                return {
                    product: item.product,
                    batch: item.batch,
                    quantity_c1: item.c1_quantity,
                    quantity_c2: item.c2_quantity,
                    quantity_c3: null,
                    final_quantity: finalQty,
                    divergence_type,
                    without_label: item.without_label,
                    sb8_saldo_snapshot: item.sb8_saldo_snapshot
                };
            });

            // Persiste em transação
            await client.query('BEGIN');
            await ConferenceModel._persistResolutions(client, {
                streetId,
                userId: req.user.userId,
                resolutions: rowsToInsert
            });
            await client.query('COMMIT');

            return res.status(201).json({
                message: 'Conferência confirmada.',
                street_id: streetId,
                rows_persisted: rowsToInsert.length,
                breakdown: {
                    match: rowsToInsert.filter(r => r.divergence_type === 'none').length,
                    manual: rowsToInsert.filter(r => r.divergence_type === 'manual').length,
                    excluded: rowsToInsert.filter(r => Number(r.final_quantity) === 0).length
                }
            });
        } catch (err) {
            try { await client.query('ROLLBACK'); } catch {}
            if (err.status) {
                return res.status(err.status).json({ error: err.message });
            }
            console.error('[inventory.conference.confirm]', err);
            return res.status(500).json({ error: 'Erro interno.', details: err.message });
        } finally {
            client.release();
        }
    },

    /**
     * GET /api/inventory/conference/street/:street_id
     * Lista o que já foi conferido (independente de aplicado ou não).
     */
    async listForStreet(req, res) {
        try {
            const rows = await ConferenceModel.listForStreet(req.params.street_id);
            return res.json({ rows, total: rows.length });
        } catch (err) {
            console.error('[inventory.conference.list]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};

module.exports = inventoryConferenceController;
