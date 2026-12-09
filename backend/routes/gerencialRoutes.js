// ============================================================================
// routes/gerencialRoutes.js
// Administrador e Consulta — mesma restrição já usada no menu Gerencial.
// ============================================================================
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/gerencialController');
const { verifyToken, requireRole } = require('../middleware/auth');

router.use(verifyToken);
router.use(requireRole(['Administrador', 'Consulta']));

router.get('/kpis',      ctrl.kpis);
router.get('/occupancy', ctrl.occupancy);
router.get('/audit',     ctrl.audit);

module.exports = router;
