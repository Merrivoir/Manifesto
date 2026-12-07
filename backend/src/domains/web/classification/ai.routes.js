const express = require('express');
const router = express.Router();
const aiController = require('./ai.controller');
const authMiddleware = require('../auth/auth.middleware');

// Базовый префикс: /api/ai

//===========================================================
// Описание: Находит все новые позиции (NEW) в заявке и отправляет их в очередь на обработку.
//===========================================================
router.post('/requests/:requestId/classify', authMiddleware, aiController.handleRequestClassification);

//===========================================================
// Для классификации одной позиции (по её ID) в заявке
//===========================================================
router.post('/items/:itemId/classify', authMiddleware, aiController.handleSingleItemClassification);

//===========================================================
// Для отладки классификации одной позиции
//===========================================================
router.get('/itemai/:itemId', authMiddleware, aiController.classifyItem);

//===========================================================
// Для анализа текста сертификата и получения структурированных данных
//===========================================================
router.post('/certs', authMiddleware, aiController.analyzeCertificate);

//===========================================================
// Для анализа нетарифных мер безопасности (генерация текста для 31 графы)
//===========================================================
router.post('/items/:itemId/gen31', authMiddleware, aiController.analyzeMeasures);


module.exports = router;