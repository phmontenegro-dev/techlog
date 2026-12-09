// ============================================================================
// routes/protheusSyncRoutes.js
// Todas exigem token; sync manual e histórico exigem Administrador.
// GET /status é aberto pra qualquer usuário logado (útil no dashboard).
// ============================================================================
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/protheusSyncController');
const { verifyToken, requireRole } = require('../middleware/auth');

router.use(verifyToken);
const onlyAdmin = requireRole(['Administrador']);

router.get ('/status',       ctrl.status);

router.post('/sync',         onlyAdmin, ctrl.runAll);
router.post('/sync/users',   onlyAdmin, ctrl.runUsers);
router.post('/sync/stock',   onlyAdmin, ctrl.runStock);
router.get ('/sync/history', onlyAdmin, ctrl.history);

module.exports = router;
