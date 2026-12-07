const express = require('express');
const router = express.Router();
const authMiddleware = require('../auth/auth.middleware');
const SettingsController = require('./settings.controller');


// ==========================================
// 2. УПРАВЛЕНИЕ ПОЛЬЗОВАТЕЛЯМИ (Admin / CRUD)
// ==========================================

// Получить настройки GET /api/settings
router.get('/', authMiddleware, SettingsController.getSettings);

// Сохранить настройки POST /api/settings
router.post('/', authMiddleware, SettingsController.saveSettings);

// Проверить API ключи POST /api/settings/verify-keys
router.post('/aicheck', authMiddleware, SettingsController.verifyApiKeys);

module.exports = router;