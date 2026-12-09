// ============================================================================
// routes/userRoutes.js
// Todas as rotas exigem token e role Administrador.
// ============================================================================
const express = require('express');
const router  = express.Router();
const userController = require('../controllers/userController');
const { verifyToken, requireRole } = require('../middleware/auth');

router.use(verifyToken);
router.use(requireRole(['Administrador']));

// Preview do Protheus vêm antes de :id para não conflitar com /:id
router.get('/protheus/search',       userController.searchProtheus);
router.get('/protheus/:login',       userController.previewProtheus);

// CRUD dos usuários da aplicação
router.get   ('/',       userController.list);
router.post  ('/',       userController.create);
router.get   ('/:id',    userController.getById);
router.put   ('/:id',    userController.update);
router.delete('/:id',    userController.remove);
router.get   ('/:id/branches', userController.getBranches);
router.put   ('/:id/branches', userController.setBranches);

module.exports = router;
