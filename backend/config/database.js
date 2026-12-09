// ============================================================================
// config/database.js
// Pool de conexões com o Postgres (db_techlog).
// ============================================================================
const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
    host:                    process.env.DB_HOST     || '192.168.0.162',
    port:                    process.env.DB_PORT     || 5432,
    database:                process.env.DB_NAME     || 'db_techlog',
    user:                    process.env.DB_USER     || 'postgres',
    password:                process.env.DB_PASSWORD || 'ti@2025',
    // Timezone da SESSÃO — vai como parâmetro de conexão, não como
    // query pós-connect (evita corrida entre SET timezone e query real,
    // que gerava DeprecationWarning do pg).
    options: '-c timezone=America/Sao_Paulo',
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 2000
});

pool.on('error', (err) => {
    console.error('💥 Erro no pool Postgres:', err.message);
});

// Teste inicial (não derruba o app se falhar, só avisa)
(async () => {
    try {
        const r = await pool.query('SELECT NOW() AS now, current_database() AS db');
        console.log(`✅ Postgres OK — db=${r.rows[0].db}, hora=${r.rows[0].now.toISOString()}`);
    } catch (err) {
        console.error('❌ Não foi possível conectar ao Postgres:', err.message);
    }
})();

module.exports = {
    query:     (text, params) => pool.query(text, params),
    getClient: () => pool.connect(),
    pool
};
