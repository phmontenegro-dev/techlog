// ============================================================================
// routes/batchRoutes.js
// SEM DELETE — lotes são fatos históricos, não são removíveis.
// ============================================================================
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/batchController');
const { verifyToken, requireRole } = require('../middleware/auth');

router.use(verifyToken);
const onlyAdmin = requireRole(['Administrador']);

router.get ('/',    ctrl.list);
router.get ('/:id', ctrl.getById);
router.post('/',    onlyAdmin, ctrl.create);
router.put ('/:id', onlyAdmin, ctrl.update);

module.exports = router;
