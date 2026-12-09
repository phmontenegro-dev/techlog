// ============================================================================
// routes/inventoryRoutes.js
// Todas as rotas exigem token. Regras específicas:
//   - Iniciar/adicionar/finalizar contagem: Operador ou Administrador
//   - Descartar contagem: dono ou Administrador (validado no controller)
//   - Consultar progresso/lookup: qualquer usuário logado
//
// Conferência e APLICAR virão na próxima rodada.
// ============================================================================
const express = require('express');
const router  = express.Router();
const { verifyToken, requireRole } = require('../middleware/auth');

const countCtrl    = require('../controllers/inventoryCountController');
const lookupCtrl   = require('../controllers/inventoryLookupController');
const progressCtrl = require('../controllers/inventoryProgressController');
const confCtrl     = require('../controllers/inventoryConferenceController');
const applyCtrl    = require('../controllers/inventoryApplyController');
const reportCtrl   = require('../controllers/inventoryReportController');

router.use(verifyToken);

const opOrAdmin = requireRole(['Administrador', 'Operador']);
const onlyAdmin = requireRole(['Administrador']);

// ---- Lookup ----------------------------------------------------------------
router.get('/lookup/batch/:code',            lookupCtrl.lookup);

// ---- Progresso -------------------------------------------------------------
router.get('/progress',                      progressCtrl.list);
router.get('/progress/summary',              progressCtrl.summary);

// ---- Contagens (sessões) ---------------------------------------------------
router.get   ('/counts',                     countCtrl.list);
router.get   ('/counts/street/:streetId/current', countCtrl.current);
router.post  ('/counts',                     opOrAdmin, countCtrl.start);
router.get   ('/counts/:id',                 countCtrl.getById);
router.post  ('/counts/:id/finalize',        opOrAdmin, countCtrl.finalize);
router.post  ('/counts/:id/discard',         opOrAdmin, countCtrl.discard);
router.delete('/counts/:id',                 onlyAdmin, countCtrl.deleteFinalized);

// ---- Itens de contagem -----------------------------------------------------
router.post  ('/counts/:id/items',           opOrAdmin, countCtrl.addItem);
router.put   ('/counts/:id/items/:itemId',   opOrAdmin, countCtrl.updateItem);
router.delete('/counts/:id/items/:itemId',   opOrAdmin, countCtrl.removeItem);
router.delete('/counts/:id/items',           opOrAdmin, countCtrl.clearItems);

// ---- Conferência (só Admin confirma) ---------------------------------------
router.get   ('/conference/street/:street_id/preview',  confCtrl.preview);
router.get   ('/conference/street/:street_id',          confCtrl.listForStreet);
router.post  ('/conference/street/:street_id/confirm',  onlyAdmin, confCtrl.confirm);

// ---- APLICAR (só Admin) ----------------------------------------------------
router.get   ('/apply/preview/street/:street_id',       applyCtrl.preview);
router.post  ('/apply/street/:street_id',               onlyAdmin, applyCtrl.applyStreet);
router.post  ('/apply/branch/:branch_id',               onlyAdmin, applyCtrl.applyBranch);
router.get   ('/apply/history',                         applyCtrl.history);

// ---- Relatório Protheus ----------------------------------------------------
router.get   ('/report/protheus',                       reportCtrl.protheus);
router.get   ('/report/protheus.csv',                   reportCtrl.protheusCsv);

module.exports = router;
