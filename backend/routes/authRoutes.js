// ============================================================================
// routes/authRoutes.js
// ============================================================================
const express = require('express');
const router  = express.Router();
const authController = require('../controllers/authController');
const { verifyToken } = require('../middleware/auth');

// Públicas
router.post('/login', authController.login);

// Protegidas (exigem token válido)
router.get ('/me',              verifyToken, authController.me);
router.post('/verify',          verifyToken, authController.verify);
router.post('/heartbeat',       verifyToken, authController.heartbeat);
router.post('/change-password', verifyToken, authController.changePassword);

module.exports = router;
