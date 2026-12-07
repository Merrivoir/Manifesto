const express = require('express');
const router = express.Router();
const databaseController = require('./database.controller');
const tnvedController = require('./tnved.controller')
const TWSController = require('./tws.controller')
const authMiddleware = require('../auth/auth.middleware');
const createUploader = require('../../../platform/storage/uploader');

// Загрузчик для Excel
const dbUploader = createUploader('temp_imports');

// 1. Получение списка (всех или с пагинацией)
router.get('/', authMiddleware, databaseController.getAll);

router.get('/stats', authMiddleware, databaseController.getDatabaseStats);

// POST /api/tnved/battle
router.post('/battle', authMiddleware, tnvedController.battle);

// 2. Поиск (для выпадающих списков в будущем)
router.post('/search', authMiddleware, tnvedController.search);

// 3. Импорт Excel
router.post('/import', authMiddleware, dbUploader.single('file'), databaseController.importReference);

// Загрузка официального справочника (запускать 1 раз или при обновлении ТН ВЭД)
router.post('/tnved/official', authMiddleware, tnvedController.syncOfficialRaw);

// Векторизация официальных кодов
router.post('/tnved/vectorize', authMiddleware, tnvedController.vectorizeOfficial);

// Загрузка истории (запускать периодически, например, раз в неделю или после чистки)
router.post('/tnved/history', authMiddleware, tnvedController.vectorizeHistory);

// Админский роут (лучше закрыть middleware с проверкой прав)
router.post('/belarus/sync', authMiddleware, TWSController.syncBelarus);

// Публичный роут (для UI декларанта)
router.get('/belarus/:code', authMiddleware, TWSController.getBelarusCodes);

// POST /api/tnved/cleanup
router.post('/cleanup', authMiddleware, tnvedController.cleanupHistory);

// 4. Создание одной записи вручную
router.post('/', authMiddleware, databaseController.create);

// 5. Обновление и Удаление
router.put('/:id', authMiddleware, databaseController.update);
router.delete('/:id', authMiddleware, databaseController.delete);



module.exports = router;