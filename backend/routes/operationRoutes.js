// ============================================================================
// routes/operationRoutes.js
// ============================================================================
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/operationController');
const { verifyToken, requireRole } = require('../middleware/auth');

router.use(verifyToken);
const opOrAdmin = requireRole(['Administrador', 'Operador']);

router.get   ('/',                        ctrl.list);
router.post  ('/',                        opOrAdmin, ctrl.start);
router.get   ('/:id',                     ctrl.getById);
router.post  ('/:id/finalize',            opOrAdmin, ctrl.finalize);
router.post  ('/:id/discard',             opOrAdmin, ctrl.discard);

router.post  ('/:id/items',               opOrAdmin, ctrl.addItem);
router.put   ('/:id/items/:itemId',       opOrAdmin, ctrl.updateItem);
router.delete('/:id/items/:itemId',       opOrAdmin, ctrl.removeItem);

module.exports = router;
