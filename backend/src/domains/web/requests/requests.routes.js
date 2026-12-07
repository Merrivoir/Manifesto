// src/modules/requests/requests.routes.js

const express = require('express');
const router = express.Router();
const requestController = require('./requests.controller');
const itemController = require('./items.controller'); // <-- Подключаем контроллер позиций
const authMiddleware = require('../auth/auth.middleware');
const createUploader = require('../../../platform/storage/uploader'); 

const upload = createUploader('requests');

// ==========================================
// 1. УПРАВЛЕНИЕ ЗАЯВКОЙ (Контейнер)
// ==========================================

// GET /api/requests - Список (с фильтрацией)
router.get('/', authMiddleware, requestController.getAll);

// Стало (добавляем роут для дозагрузки)
router.post('/', upload.single('file'), authMiddleware, requestController.create); // create теперь работает и без файла
router.post('/:id/upload', upload.single('file'), authMiddleware, requestController.uploadFile); // Новый роут

// DELETE /api/requests/reset - Полный сброс
router.delete('/reset', authMiddleware, requestController.deleteAll);

// GET /api/requests/:id - Детали заявки
router.get('/:id', authMiddleware, requestController.getById);

// PUT /api/requests/:id - Обновление (Статус, менеджер, коммент)
router.put('/:id', authMiddleware, requestController.update);

// DELETE /api/requests/:id - Удаление заявки и файла
router.delete('/:id', authMiddleware, requestController.delete);

// DELETE /api/requests/:id - Полное удаление заявки и файла
router.delete('/:id/hard', authMiddleware, requestController.hardDelete);

// POST /api/requests/:id/reconcile - Сверка инвойса
router.post('/:id/reconcile', upload.single('file'), authMiddleware, requestController.reconcile);

// ==========================================
// 2. РАБОТА С ФАЙЛОМ (Excel Logic)
// ==========================================

// GET /api/requests/:id/analyze - Получить заголовки для маппинга
router.get('/:id/analyze', authMiddleware, requestController.analyze);

// POST /api/requests/:id/parse - Применить маппинг и создать товары
router.post('/:id/parse', authMiddleware, requestController.parse);

// GET /api/requests/:id/download - Скачать Excel (Результат)
router.get('/:id/download', authMiddleware, requestController.download);


// ==========================================
// 3. РАБОТА С ТОВАРАМИ ВНУТРИ ЗАЯВКИ
// (Делегируем в ItemController, так как это его зона ответственности)
// ==========================================

// GET /api/requests/:id/items - Получить список товаров
router.get('/:id/items', authMiddleware, itemController.getByRequest);

// POST /api/requests/:id/items - Массовое сохранение (после ручных правок)
router.post('/:id/items', authMiddleware, itemController.saveAll);

module.exports = router;