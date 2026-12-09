// ============================================================================
// server.js — Techlog v2
// ============================================================================
const express = require('express');
const cors    = require('cors');
require('dotenv').config();

require('./config/database');   // força teste de conexão Postgres no boot

// Rotas
const authRoutes         = require('./routes/authRoutes');
const userRoutes         = require('./routes/userRoutes');
const branchRoutes       = require('./routes/branchRoutes');
const streetRoutes       = require('./routes/streetRoutes');
const machineRoutes      = require('./routes/machineRoutes');
const truckRoutes        = require('./routes/truckRoutes');
const batchRoutes        = require('./routes/batchRoutes');
const inventoryRoutes    = require('./routes/inventoryRoutes');
const operationRoutes    = require('./routes/operationRoutes');
const gerencialRoutes    = require('./routes/gerencialRoutes');
const reportsRoutes      = require('./routes/reportsRoutes');
const protheusSyncRoutes = require('./routes/protheusSyncRoutes');

// Serviços
const protheusSync = require('./services/protheusSyncService');
const oracleCfg    = require('./config/oracle');

const app  = express();
const PORT = process.env.PORT || 5050;

app.use(cors());
app.use(express.json());

// Rotas da API
app.use('/api/auth',      authRoutes);
app.use('/api/users',     userRoutes);
app.use('/api/branches',  branchRoutes);
app.use('/api/streets',   streetRoutes);
app.use('/api/machines',  machineRoutes);
app.use('/api/trucks',    truckRoutes);
app.use('/api/batches',   batchRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/operations', operationRoutes);
app.use('/api/gerencial', gerencialRoutes);
app.use('/api/reports',   reportsRoutes);
app.use('/api/protheus',  protheusSyncRoutes);

// Health check
app.get('/health', (req, res) => {
    res.json({
        status:    'OK',
        service:   'Techlog v2',
        timestamp: new Date().toISOString(),
        protheus:  oracleCfg.status()
    });
});

app.use((req, res) => {
    res.status(404).json({ error: 'Rota não encontrada.' });
});

app.use((err, req, res, next) => {
    console.error('Erro não tratado:', err);
    res.status(500).json({ error: 'Erro interno do servidor.' });
});

const server = app.listen(PORT, () => {
    console.log('🚀 Techlog v2 iniciado');
    console.log(`   → http://localhost:${PORT}`);
    console.log(`   → Health: http://localhost:${PORT}/health`);

    // Sync Protheus — só sobe se estiver configurada e habilitada
    protheusSync.startScheduler();
});

// Shutdown limpo — para o scheduler e fecha o pool Oracle
async function shutdown(sig) {
    console.log(`\n${sig} recebido, encerrando...`);
    protheusSync.stopScheduler();
    await oracleCfg.closePool().catch(() => {});
    server.close(() => process.exit(0));
    // Fallback: se algo travar, mata em 5s
    setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT',  () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
