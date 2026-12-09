// ============================================================================
// routes/streetRoutes.js
// ============================================================================
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/streetController');
const { verifyToken, requireRole } = require('../middleware/auth');

router.use(verifyToken);
const onlyAdmin = requireRole(['Administrador']);

router.get   ('/',       ctrl.list);
router.get   ('/:id',    ctrl.getById);
router.post  ('/',       onlyAdmin, ctrl.create);
router.put   ('/:id',    onlyAdmin, ctrl.update);
router.delete('/:id',    onlyAdmin, ctrl.remove);

module.exports = router;
