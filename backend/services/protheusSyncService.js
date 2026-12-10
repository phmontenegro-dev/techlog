// ============================================================================
// services/protheusSyncService.js
//
// Sincronização Oracle Protheus → Postgres db_techlog.
//
//   SYS_USR       → db_sys
//   SB8<empresa>0 → db_sb8
//
// Cada tabela roda numa transação Postgres própria — se uma falha, a outra
// segue. O scheduler é tolerante a falhas: uma execução com problema logga
// e a próxima segue no horário. Cada tentativa registra em
// db_protheus_sync_log pra debug posterior.
// ============================================================================
const oracle = require('../config/oracle');
const pg     = require('../config/database');
const cron   = require('node-cron');

const EMPRESA       = process.env.PROTHEUS_EMPRESA       || '01';
const FILIAL_FILTRO = process.env.PROTHEUS_FILIAL        || null;
const LOCAL_FILTRO  = process.env.PROTHEUS_LOCAL         || null;
const SYNC_CRON     = process.env.PROTHEUS_SYNC_CRON     || '*/15 * * * *';
const BATCH_SIZE    = parseInt(process.env.PROTHEUS_BATCH_SIZE || '500', 10);
const SB8_TABLE     = `SB8${EMPRESA}0`;

// ============================================================================
// Auditoria em db_protheus_sync_log
// ============================================================================
async function startAudit(targetTable) {
    const { rows } = await pg.query(
        `INSERT INTO db_protheus_sync_log (target_table, status)
         VALUES ($1, 'running') RETURNING id`,
        [targetTable]
    );
    return rows[0].id;
}

async function finishAudit(auditId, { status, rowsRead, rowsUpserted, error }) {
    await pg.query(
        `UPDATE db_protheus_sync_log
            SET finished_at = NOW(),
                status = $2, rows_read = $3, rows_upserted = $4, error_message = $5
          WHERE id = $1`,
        [auditId, status, rowsRead ?? null, rowsUpserted ?? null, error ?? null]
    );
}

// ============================================================================
// SYS_USR → db_sys
// ============================================================================
async function syncUsers() {
    const auditId = await startAudit('db_sys');
    let rowsRead = 0, rowsUpserted = 0;

    try {
        const sql = `
            SELECT TRIM(USR_ID)     AS "USR_ID",
                   TRIM(USR_CODIGO) AS "USR_CODIGO",
                   TRIM(USR_NOME)   AS "USR_NOME",
                   TRIM(USR_EMAIL)  AS "USR_EMAIL"
              FROM SYS_USR
             WHERE D_E_L_E_T_ = ' '
               AND USR_ID IS NOT NULL
               AND USR_MSBLQL = '2'
               AND TRIM(USR_ID) <> ' '
        `;
        const rows = await oracle.query(sql);
        rowsRead = rows.length;
        console.log(`[db_sys] ${rowsRead} usuários lidos do Protheus.`);

        const client = await pg.getClient();
        try {
            await client.query('BEGIN');
            for (let i = 0; i < rows.length; i += BATCH_SIZE) {
                for (const r of rows.slice(i, i + BATCH_SIZE)) {
                    await client.query(
                        `INSERT INTO db_sys (usr_id, usr_codigo, usr_nome, usr_email, synced_at)
                         VALUES ($1, $2, $3, $4, NOW())
                         ON CONFLICT (usr_id) DO UPDATE
                            SET usr_codigo = EXCLUDED.usr_codigo,
                                usr_nome   = EXCLUDED.usr_nome,
                                usr_email  = EXCLUDED.usr_email,
                                synced_at  = NOW()`,
                        [r.USR_ID, r.USR_CODIGO, r.USR_NOME, r.USR_EMAIL]
                    );
                    rowsUpserted++;
                }
            }
            await client.query('COMMIT');
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }

        await finishAudit(auditId, { status: 'success', rowsRead, rowsUpserted });
        console.log(`[db_sys] sync OK: ${rowsUpserted} upserts.`);
        return { rowsRead, rowsUpserted };
    } catch (err) {
        console.error('[db_sys] sync falhou:', err.message);
        await finishAudit(auditId, {
            status: 'error', rowsRead, rowsUpserted, error: err.message
        });
        throw err;
    }
}

// ============================================================================
// SB1<EMPRESA>0 → db_sb1
// Cadastro de produto. Roda antes do syncStock pra garantir que qualquer
// produto vindo em SB8 já tem espelho na db_sb1 — e também alimenta a
// tela "Consultar produto" no módulo de relatórios.
// ============================================================================
const SB1_TABLE = `SB1${EMPRESA}0`;

async function syncProducts() {
    const auditId = await startAudit('db_sb1');
    let rowsRead = 0, rowsUpserted = 0;

    try {
        const sql = `
            SELECT TRIM(B1.B1_COD)     AS "B1_COD",
                   TRIM(B1.B1_DESC)    AS "B1_DESC",
                   TRIM(B1.B1_UM)      AS "B1_UM",
                   TRIM(B1.B1_LOCALIZ) AS "B1_LOCALIZ",
                   TRIM(B1.B1_RASTRO)  AS "B1_RASTRO",
                   TRIM(B1.B1_LOCPAD)  AS "B1_LOCPAD",
                   TRIM(B1.B1_TIPO)    AS "B1_TIPO"
              FROM ${SB1_TABLE} B1
             WHERE B1.D_E_L_E_T_ = ' '
        `;
        const rows = await oracle.query(sql, {});
        rowsRead = rows.length;
        console.log(`[db_sb1] ${rowsRead} produtos lidos de ${SB1_TABLE}.`);

        const client = await pg.getClient();
        try {
            await client.query('BEGIN');
            for (let i = 0; i < rows.length; i += BATCH_SIZE) {
                for (const r of rows.slice(i, i + BATCH_SIZE)) {
                    await client.query(
                        `INSERT INTO db_sb1
                            (cod_produto, desc_produto, un_produto,
                             cntr_endereco, cntr_lote,
                             local_padrao, tipo,
                             synced_at)
                         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
                         ON CONFLICT (cod_produto)
                         DO UPDATE
                            SET desc_produto  = EXCLUDED.desc_produto,
                                un_produto    = EXCLUDED.un_produto,
                                cntr_endereco = EXCLUDED.cntr_endereco,
                                cntr_lote     = EXCLUDED.cntr_lote,
                                local_padrao  = EXCLUDED.local_padrao,
                                tipo          = EXCLUDED.tipo,
                                synced_at     = NOW()`,
                        [r.B1_COD, r.B1_DESC, r.B1_UM,
                         r.B1_LOCALIZ, r.B1_RASTRO,
                         r.B1_LOCPAD, r.B1_TIPO]
                    );
                    rowsUpserted++;
                }
            }
            await client.query('COMMIT');
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }

        await finishAudit(auditId, { status: 'success', rowsRead, rowsUpserted });
        console.log(`[db_sb1] sync OK: ${rowsUpserted} upserts.`);
        return { rowsRead, rowsUpserted };
    } catch (err) {
        console.error('[db_sb1] sync falhou:', err.message);
        await finishAudit(auditId, {
            status: 'error', rowsRead, rowsUpserted, error: err.message
        });
        throw err;
    }
}

// ============================================================================
// SB8<EMPRESA>0 → db_sb8
// ============================================================================
async function syncStock() {
    const auditId = await startAudit('db_sb8');
    let rowsRead = 0, rowsUpserted = 0;

    try {
        const conds = [`B8.D_E_L_E_T_ = ' '`];
        const binds = {};
        if (FILIAL_FILTRO) { conds.push(`B8.B8_FILIAL = :filial`); binds.filial = FILIAL_FILTRO; }
        if (LOCAL_FILTRO)  { conds.push(`B8.B8_LOCAL  = :local`);  binds.local  = LOCAL_FILTRO;  }

        // INNER JOIN com SB1010 (cadastro de produto) por B8_PRODUTO = B1_COD,
        // trazendo B1_UM (unidade de medida padrão do produto). É INNER
        // porque um saldo sem produto cadastrado no SB1 não faz sentido —
        // preferimos não sincronizar essa linha a sincronizar sem UM.
        const sql = `
            SELECT TRIM(B8.B8_FILIAL)  AS "B8_FILIAL",
                   TRIM(B8.B8_PRODUTO) AS "B8_PRODUTO",
                   TRIM(B8.B8_LOTECTL) AS "B8_LOTECTL",
                   TRIM(B8.B8_LOCAL)   AS "B8_LOCAL",
                   B8.B8_SALDO         AS "B8_SALDO",
                   TRIM(B8.B8_DTVALID) AS "B8_DTVALID",
                   TRIM(B1.B1_UM)      AS "B1_UM"
              FROM ${SB8_TABLE} B8
              INNER JOIN SB1010 B1
                      ON B1.B1_COD = B8.B8_PRODUTO
                     AND B1.D_E_L_E_T_ = ' '
             WHERE ${conds.join(' AND ')}
               AND B8.B8_LOTECTL IS NOT NULL
               AND TRIM(B8.B8_LOTECTL) <> ' '
            ORDER BY B8.B8_LOCAL DESC, B8.B8_SALDO ASC
        `;
        const rows = await oracle.query(sql, binds);
        rowsRead = rows.length;
        console.log(`[db_sb8] ${rowsRead} saldos lidos de ${SB8_TABLE} (com UM via SB1010).`);

        const client = await pg.getClient();
        try {
            await client.query('BEGIN');
            for (let i = 0; i < rows.length; i += BATCH_SIZE) {
                for (const r of rows.slice(i, i + BATCH_SIZE)) {
                    const dtValid = parseProtheusDate(r.B8_DTVALID);
                    await client.query(
                        `INSERT INTO db_sb8
                            (b8_filial, b8_produto, b8_lotectl, b8_local,
                             b8_saldo, b8_dtvalid, unit, synced_at)
                         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
                         ON CONFLICT (b8_filial, b8_produto, b8_lotectl, b8_local)
                         DO UPDATE
                            SET b8_saldo   = EXCLUDED.b8_saldo,
                                b8_dtvalid = EXCLUDED.b8_dtvalid,
                                unit       = EXCLUDED.unit,
                                synced_at  = NOW()`,
                        [r.B8_FILIAL, r.B8_PRODUTO, r.B8_LOTECTL, r.B8_LOCAL,
                         r.B8_SALDO, dtValid, r.B1_UM]
                    );
                    rowsUpserted++;
                }
            }
            await client.query('COMMIT');
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }

        await finishAudit(auditId, { status: 'success', rowsRead, rowsUpserted });
        console.log(`[db_sb8] sync OK: ${rowsUpserted} upserts.`);
        return { rowsRead, rowsUpserted };
    } catch (err) {
        console.error('[db_sb8] sync falhou:', err.message);
        await finishAudit(auditId, {
            status: 'error', rowsRead, rowsUpserted, error: err.message
        });
        throw err;
    }
}

function parseProtheusDate(s) {
    if (!s || s.length !== 8) return null;
    const y = s.slice(0, 4), m = s.slice(4, 6), d = s.slice(6, 8);
    if (y === '0000' || m === '00' || d === '00') return null;
    return `${y}-${m}-${d}`;
}

// ============================================================================
// Orquestração
// ============================================================================
async function syncAll() {
    console.log(`Iniciando sync Protheus (empresa=${EMPRESA})...`);
    const started = Date.now();
    const result = { users: null, products: null, stock: null, errors: [] };

    try       { result.users = await syncUsers(); }
    catch (e) { result.errors.push({ target: 'db_sys', error: e.message }); }

    // Produtos ANTES do estoque: garante que qualquer produto vindo em SB8
    // já tem espelho na SB1 (embora o SB8 hoje faça INNER JOIN com SB1010
    // no próprio Oracle, manter a ordem evita janelas de inconsistência
    // caso essa dependência mude no futuro).
    try       { result.products = await syncProducts(); }
    catch (e) { result.errors.push({ target: 'db_sb1', error: e.message }); }

    try       { result.stock = await syncStock(); }
    catch (e) { result.errors.push({ target: 'db_sb8', error: e.message }); }

    console.log(`Sync Protheus finalizada em ${Date.now() - started}ms.`);
    return result;
}

// ============================================================================
// Scheduler (tolerante a falhas)
// ============================================================================
let scheduled = null;

function startScheduler() {
    if (scheduled) return;

    if (process.env.PROTHEUS_SYNC_ENABLED === 'false') {
        console.log('Sync Protheus DESABILITADA via PROTHEUS_SYNC_ENABLED=false');
        return;
    }
    if (!oracle.isConfigured()) {
        console.log('Sync Protheus não configurada — scheduler não vai subir. ' +
                    'Preencha PROTHEUS_DB_* no .env pra ativar.');
        return;
    }
    if (!cron.validate(SYNC_CRON)) {
        console.error(`PROTHEUS_SYNC_CRON inválido: "${SYNC_CRON}". Scheduler NÃO iniciado.`);
        return;
    }

    scheduled = cron.schedule(SYNC_CRON, () => {
        syncAll().catch(err => {
            console.error('Sync agendada falhou (próxima tentativa no horário):', err.message);
        });
    }, { timezone: 'America/Sao_Paulo' });

    console.log(`Sync Protheus agendada com cron "${SYNC_CRON}" (America/Sao_Paulo).`);
}

function stopScheduler() {
    if (scheduled) { scheduled.stop(); scheduled = null; }
}

function schedulerActive() {
    return !!scheduled;
}

module.exports = {
    syncAll, syncUsers, syncStock,
    startScheduler, stopScheduler, schedulerActive
};