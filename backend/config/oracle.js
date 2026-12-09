// ============================================================================
// config/oracle.js
//
// Pool de conexões com o Oracle do Protheus (somente leitura).
//
// Design:
//   - Pool é LAZY: só cria conexão na primeira query, não no boot.
//     Assim o servidor sobe mesmo sem Oracle configurado.
//   - Se as credenciais estão vazias no .env, o módulo entra em modo
//     "disabled" e todas as queries lançam DisabledError — o controller
//     converte pra 503 amigável.
//   - Se as credenciais existem mas o Oracle está fora do ar, cada query
//     tenta reconectar (não fica preso num pool morto).
//   - Usa Thin mode do oracledb 6+ — não precisa Instant Client instalado.
// ============================================================================
const oracledb = require('oracledb');
require('dotenv').config();

class DisabledError extends Error {
    constructor(msg) { super(msg); this.code = 'PROTHEUS_DISABLED'; }
}
class UnavailableError extends Error {
    constructor(msg) { super(msg); this.code = 'PROTHEUS_UNAVAILABLE'; }
}

// Defaults do driver (aplicam a TODAS as chamadas)
oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;
oracledb.autoCommit = true;
oracledb.fetchAsString = [oracledb.CLOB];

function isConfigured() {
    return !!(process.env.PROTHEUS_DB_USER &&
              process.env.PROTHEUS_DB_PASSWORD &&
              process.env.PROTHEUS_DB_CONNECT);
}

let poolPromise = null;
let lastError = null;

async function getPool() {
    if (!isConfigured()) {
        throw new DisabledError(
            'Sync Protheus não configurada — preencha PROTHEUS_DB_USER, ' +
            'PROTHEUS_DB_PASSWORD e PROTHEUS_DB_CONNECT no .env.'
        );
    }

    if (poolPromise) return poolPromise;

    poolPromise = oracledb.createPool({
        user:            process.env.PROTHEUS_DB_USER,
        password:        process.env.PROTHEUS_DB_PASSWORD,
        connectString:   process.env.PROTHEUS_DB_CONNECT,
        poolMin:         1,
        poolMax:         parseInt(process.env.PROTHEUS_POOL_MAX || '4', 10),
        poolIncrement:   1,
        poolTimeout:     60,
        queueTimeout:    30000
    }).then(pool => {
        console.log('Pool Oracle (Protheus) inicializado.');
        lastError = null;
        return pool;
    }).catch(err => {
        poolPromise = null;   // não guarda promise falha — permite retry
        lastError = err;
        console.error('Falha ao criar pool Oracle:', err.message);
        throw new UnavailableError(
            `Oracle indisponível: ${err.message}. Confira PROTHEUS_DB_CONNECT ` +
            `(host:porta/service_name) e credenciais.`
        );
    });

    return poolPromise;
}

async function query(sql, binds = {}) {
    const pool = await getPool();
    let conn;
    try {
        conn = await pool.getConnection();
    } catch (err) {
        // Erros de conexão (host down, credenciais erradas, ORA-*, NJS-*)
        // viram UnavailableError pro controller retornar 503 amigável
        lastError = err;
        throw new UnavailableError(
            `Oracle indisponível: ${err.message}. ` +
            `Confira PROTHEUS_DB_CONNECT (host:porta/service_name) e credenciais.`
        );
    }
    try {
        const result = await conn.execute(sql, binds);
        return result.rows || [];
    } finally {
        await conn.close();
    }
}

async function closePool() {
    if (!poolPromise) return;
    try {
        const pool = await poolPromise;
        await pool.close(10);
        console.log('Pool Oracle (Protheus) fechado.');
    } catch (err) {
        console.error('Erro ao fechar pool Oracle:', err.message);
    } finally {
        poolPromise = null;
    }
}

// Status pro endpoint de saúde
function status() {
    return {
        configured: isConfigured(),
        pool_active: !!poolPromise,
        last_error: lastError ? lastError.message : null,
        enabled: process.env.PROTHEUS_SYNC_ENABLED !== 'false'
    };
}

module.exports = {
    query,
    getPool,
    closePool,
    status,
    isConfigured,
    DisabledError,
    UnavailableError
};
