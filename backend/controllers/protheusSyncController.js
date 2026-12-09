// ============================================================================
// controllers/protheusSyncController.js
// ============================================================================
const syncService = require('../services/protheusSyncService');
const oracle      = require('../config/oracle');
const pg          = require('../config/database');

// Converte erros do módulo oracle em respostas HTTP apropriadas
function sendOracleError(res, err) {
    if (err.code === 'PROTHEUS_DISABLED') {
        return res.status(503).json({
            error: err.message,
            code:  'protheus_disabled'
        });
    }
    if (err.code === 'PROTHEUS_UNAVAILABLE') {
        return res.status(503).json({
            error: err.message,
            code:  'protheus_unavailable'
        });
    }
    console.error(err);
    return res.status(500).json({ error: err.message || 'Erro interno.' });
}

module.exports = {

    /**
     * POST /api/protheus/sync         — as duas tabelas
     * POST /api/protheus/sync/users
     * POST /api/protheus/sync/stock
     *
     * Retorna 200 se OK, 207 se parcial (uma tabela ok, outra falhou),
     * 503 se Oracle indisponível ou desabilitado.
     */
    async runAll(req, res) {
        try {
            const result = await syncService.syncAll();
            const httpStatus = result.errors.length ? 207 : 200;
            return res.status(httpStatus).json({
                message: result.errors.length
                    ? 'Sync concluída com erros parciais.'
                    : 'Sync concluída com sucesso.',
                ...result
            });
        } catch (err) {
            return sendOracleError(res, err);
        }
    },

    async runUsers(req, res) {
        try {
            const r = await syncService.syncUsers();
            return res.json({ message: 'Sync SYS_USR concluída.', ...r });
        } catch (err) {
            return sendOracleError(res, err);
        }
    },

    async runStock(req, res) {
        try {
            const r = await syncService.syncStock();
            return res.json({ message: 'Sync SB8 concluída.', ...r });
        } catch (err) {
            return sendOracleError(res, err);
        }
    },

    /**
     * GET /api/protheus/status
     * Devolve estado geral: configurado? scheduler ativo? última execução?
     */
    async status(req, res) {
        try {
            const status = oracle.status();
            const last = await pg.query(
                `SELECT target_table, status, rows_read, rows_upserted,
                        started_at, finished_at, error_message
                   FROM db_protheus_sync_log
                  ORDER BY started_at DESC
                  LIMIT 10`
            );
            return res.json({
                oracle: status,
                scheduler_active: syncService.schedulerActive(),
                recent_runs: last.rows
            });
        } catch (err) {
            console.error('[protheus.status]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    },

    /**
     * GET /api/protheus/sync/history
     * Últimas execuções da sync (default 30).
     */
    async history(req, res) {
        try {
            const limit = Math.min(200, parseInt(req.query.limit || '30', 10));
            const { rows } = await pg.query(
                `SELECT id, target_table, status, rows_read, rows_upserted,
                        started_at, finished_at, error_message
                   FROM db_protheus_sync_log
                  ORDER BY started_at DESC
                  LIMIT $1`,
                [limit]
            );
            return res.json({ history: rows });
        } catch (err) {
            console.error('[protheus.history]', err);
            return res.status(500).json({ error: 'Erro interno.' });
        }
    }
};
