// src/modules/requests/items.routes.js

const express = require('express');
const router = express.Router();
const itemController = require('./items.controller');
const authMiddleware = require('../auth/auth.middleware');
const createUploader = require('../../../platform/storage/uploader');

// Загрузчик для фото товаров (будет сохранять в /uploads/items)
const upload = createUploader('requests/images'); 


// СЛИЯНИЕ НЕСКОЛЬКИХ ПОЗИЦИЙ
router.post('/merge', authMiddleware, itemController.merge);
// ==========================================
// CRUD ОДНОЙ ПОЗИЦИИ
// ==========================================
// GET /api/items/:id - Получить одну позицию (для редактирования)
router.get('/my', authMiddleware, itemController.getMyItems);

// PATCH /api/items/:id - Ручное обновление (вес, название)
router.patch('/:id', authMiddleware, itemController.update);

// DELETE /api/items/:id - Удаление одной строки (мусора)
router.delete('/:id', authMiddleware, itemController.delete);

// ==========================================
// БИЗНЕС-ОПЕРАЦИИ
// ==========================================

router.post('/:id/comment', authMiddleware, itemController.addComment);

// POST /api/items/:id/split - Разделение позиции (Сплиттинг)
// Body: { newItems:Array }
router.post('/:id/split', authMiddleware, itemController.split);

// AI-разделение позиции с сохранением результата в БД
router.post('/:id/ai-split', authMiddleware, itemController.aiSplit);


// POST /api/items/:id/photos - Загрузка фото к конкретному товару
router.post('/:id/photos', authMiddleware, upload.single('photo'), itemController.uploadPhoto);

// Удаление фото
router.post('/:id/photos/delete', itemController.deletePhoto);

// ==========================================
// КОДИРОВАНИЕ (Будущий функционал)
// ==========================================
// router.post('/:id/link', authMiddleware, itemController.linkProduct);

module.exports = router;
