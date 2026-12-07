const express = require('express');
const router = express.Router();
const authController = require('./auth.controller');
const authMiddleware = require('./auth.middleware');

// Публичные маршруты
router.post('/send-code', authController.sendCode);
router.post('/verify-code', authController.verifyCode);

// Защищенные маршруты
router.get('/me', authMiddleware, authController.getMe);

module.exports = router;