const express = require('express');
const router = express.Router();
const authMiddleware = require('../auth/auth.middleware');
const certController = require('./certs.controller');
const rospatentController = require('./rospatent.controller');

// Получение списка с фильтрами и пагинацией
router.get('/', authMiddleware, certController.list);

// Скачивание всех документов по массиву id (для массовой загрузки в Requests)
router.post('/download', authMiddleware, certController.downloadMultiple);

// Поиск товарных знаков на Поисковой платформе Роспатента через WebSocket-обертку
router.post('/rospatent/search', authMiddleware, rospatentController.searchRospatent);

// Валидация товарного знака на Поисковой платформе Роспатента через WebSocket-обертку
router.post('/rospatent/validate', authMiddleware, rospatentController.validRospatent);

// Получение одного сертификата по номеру
router.get('/search', authMiddleware, certController.getCertificateByNumber);

// Сохранение (Upsert) - создание или обновление
router.post('/save', authMiddleware, certController.save);

// Массовое сохранение массива документов
router.post('/bulk-save', authMiddleware, certController.bulkSave);

// Получение одного сертификата со всеми группами и артикулами
router.get('/:id', authMiddleware, certController.getById);

// Удаление документа и всех зависимых данных (Cascade)
router.delete('/:id', authMiddleware, certController.delete);

module.exports = router;