// ============================================================================
// routes/reportsRoutes.js
//
// Movimentações e Estoque Atual: Administrador e Consulta (visão gerencial
// completa). Consulta rápida (lote/faixa): também Operador — é uma
// ferramenta de chão de fábrica, não um relatório gerencial.
// ============================================================================
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/reportsController');
const { verifyToken, requireRole } = require('../middleware/auth');

router.use(verifyToken);

const adminConsulta = requireRole(['Administrador', 'Consulta']);
const adminOnly     = requireRole(['Administrador']);
const allRoles       = requireRole(['Administrador', 'Operador', 'Consulta']);

router.get('/movements',          adminConsulta, ctrl.movements);
router.get('/movements.csv',      adminConsulta, ctrl.movementsCsv);
router.get('/current-stock',      adminConsulta, ctrl.currentStock);
router.get('/current-stock.csv',  adminConsulta, ctrl.currentStockCsv);

router.get('/lot-lookup',         allRoles, ctrl.lotLookup);
router.get('/street-lots',        allRoles, ctrl.streetLots);
router.get('/product-lookup',     allRoles, ctrl.productLookup);

// Só admin — mostra sessões ativas + estatística de bipes
router.get('/active-users',       adminOnly, ctrl.activeUsers);

module.exports = router;
