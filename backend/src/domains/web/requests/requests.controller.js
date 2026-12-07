// src/modules/requests/requests.controller.js

const prisma = require('../../../platform/database/prisma');
const excelService = require('../imports/excel.service');
const CacheService = require('../classification/cache.service');
const { getIO } = require('../../../platform/http/realtime-gateway');
const fs = require('fs');
const path = require('path');
const os = require('os'); // <-- Для временной папки
const { REQUEST_STATUS, ITEM_STATUS } = require('./workflow.constants');

let minioClient = null;
if (process.env.STORAGE_PROVIDER === 'minio') {
  minioClient = require('../../../platform/storage/minio.client').minioClient; 
}
const BUCKET_NAME = process.env.MINIO_BUCKET_NAME || 'czh-uploads';

class RequestController {

  // =====================================================================
  // 1. СПИСОК ЗАЯВОК (С фильтрацией по ролям)
  // =====================================================================
  async getAll(req, res) {
    try {
      const { role, id: userId } = req.user;
      const { viewMode } = req.query; // Достаем параметр с фронтенда
      
      // По умолчанию отсекаем удаленные
      let where = {
        status: { not: 'DELETED' }
      };

      switch (role) {
        case 'CLIENT':
          where.clientId = userId;
          break;
        case 'WORKER':
          where.workerId = userId;
          break;
        case 'MANAGER':
        case 'ADMIN':
          // Стандартные фильтры
          if (req.query.clientId) where.clientId = parseInt(req.query.clientId);
          if (req.query.workerId) where.workerId = parseInt(req.query.workerId);
          if (req.query.status) where.status = req.query.status;

          // 🔥 ЛОГИКА ДОСТУПА (3 РЕЖИМА) 🔥
          if (viewMode === 'mine') {
            // 1. ТОЛЬКО СВОИ: Строго те, где я автор (создатель)
            where.authorId = userId; 
            
          } else if (viewMode === 'workspace') {
            // 2. СОВМЕСТНЫЕ (+ СВОИ): Мои личные ИЛИ те, куда меня пригласили
            where.OR = [
              { authorId: userId },
              { collaborators: { some: { id: userId } } }
            ];
            
          }
          break;
      }

      // 1. Делаем запрос к БД (достаем только статусы позиций, чтобы не тянуть лишние данные)
      const rawRequests = await prisma.request.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: {
          client: { select: { firstName: true, lastName: true } },
          worker: { select: { firstName: true, lastName: true } },
          author: { select: { firstName: true, lastName: true } },
          collaborators: { select: { id: true, firstName: true, lastName: true, photoUrl: true } }, 
          items: { select: { status: true } }
        }
      });

      // 2. Формируем статистику по статусам для каждой заявки
      const requests = rawRequests.map(req => {
        const stats = {
          TOTAL: req.items.length,
          NEW: 0, INACTIVE: 0, AI_PROCESSING: 0, AI_PROCESSED: 0,
          AI_LINKED: 0, AI_ERROR: 0, REVIEWED: 0, DOUBTFUL: 0, VERIFIED: 0, PROBLEM: 0
        };

        req.items.forEach(item => {
          if (stats[item.status] !== undefined) {
            stats[item.status]++;
          }
        });

        const { items, ...requestData } = req;

        return {
          ...requestData,
          itemStats: stats
        };

      });

      res.json(requests);

    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  }

  /*   --- [START] Создание новой заявки ---
  Текущий STORAGE_PROVIDER: minio
  Тело запроса (req.body): { fileName: 'TEST-3.xlsx', status: 'NEW' }
  Объект файла от Multer (req.file): ФАЙЛА НЕТ
  Отправляем данные в Prisma: {
    fileName: 'TEST-3.xlsx',
    origFileName: 'TEST-3.xlsx',
    fileUrl: null,
    status: 'NEW',
    priority: 'ORDER',
    authorId: 6,
    clientId: null,
    workerId: null
  }
  --- [SUCCESS] Заявка успешно создана в БД! ID: 22
  ➡️ Socket i1xohk8T_GSmu65zAAAn joined: request-22
  [Multer Filter] 🔍 Проверка файла... Поле: "file", Имя: "TEST-3.xlsx", Mimetype: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  [MinioStorage] 🟢 ПОЙМАЛ ФАЙЛ В ПОТОК! Поле: "file", Имя: "TEST-3.xlsx"
  [MinioStorage] ⏳ Начинаю выгрузку в MinIO: requests/1774262768949-94751565.xlsx
  [MinIO] ✅ Успешно загружен: requests/1774262768949-94751565.xlsx
  --- [START] Загрузка файла в существующую заявку ---
  ID заявки: 22
  Объект файла (req.file): {
    "fieldname": "file",
    "originalname": "TEST-3.xlsx",
    "encoding": "7bit",
    "mimetype": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "path": "/czh-uploads/requests/1774262768949-94751565.xlsx",
    "filename": "requests/1774262768949-94751565.xlsx",
    "destination": "czh-uploads"
  }
  Обновляем заявку 22: fileUrl=/czh-uploads/requests/1774262768949-94751565.xlsx, originalName=TEST-3.xlsx
  --- [SUCCESS] Заявка успешно обновлена --- */

  // =====================================================================
  // 2. СОЗДАНИЕ (Универсальное: с файлом или без)
  // =====================================================================
  async create(req, res) {
    try {
      console.log('--- [START] Создание новой заявки ---');
      console.log('Текущий STORAGE_PROVIDER:', process.env.STORAGE_PROVIDER);
      console.log('Тело запроса (req.body):', req.body);
      
      const { user } = req;
      const clientId = user.role === 'CLIENT' ? user.id : (req.body.clientId ? parseInt(req.body.clientId) : null);
      const isStaff = ['ADMIN', 'MANAGER'].includes(user.role);
      
      if (!isStaff) {
        return res.status(403).json({ error: 'Клиент не указан' });
      }

      let fileUrl = null;
      let fileName = req.body.fileName || 'Новая заявка';
      let origFileName = null;

      // Логируем объект файла, если он есть
      console.log('Объект файла от Multer (req.file):', req.file ? JSON.stringify(req.file, null, 2) : 'ФАЙЛА НЕТ');

      if (req.file) {
          if (process.env.STORAGE_PROVIDER === 'minio') {
              fileUrl = req.file.path; 
              console.log('[MinIO Mode] Сформирован fileUrl:', fileUrl);
          } else {
              fileUrl = `/uploads/requests/${req.file.filename}`;
              console.log('[Local Mode] Сформирован fileUrl:', fileUrl);
          }

          origFileName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
          fileName = origFileName;
          console.log('Декодированное имя файла:', origFileName);
      }

      const requestPayload = {
          fileName: fileName,
          origFileName: origFileName || fileName,
          fileUrl: fileUrl,
          status: 'NEW',
          priority: 'ORDER',
          authorId: user.id,
          clientId: clientId,
          workerId: isStaff ? user.id : null
      };
      console.log('Отправляем данные в Prisma:', requestPayload);

      const request = await prisma.request.create({
        data: requestPayload,
        include: {
          author: { select: { firstName: true, lastName: true } },
          client: { select: { firstName: true, lastName: true } },
          worker: { select: { firstName: true, lastName: true } }
        }
      });

      console.log('--- [SUCCESS] Заявка успешно создана в БД! ID:', request.id);
      res.status(201).json(request);
    } catch (e) {
      console.error("--- [ERROR] Ошибка при создании заявки ---");
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  }

  // =====================================================================
  // 2.1. ЗАГРУЗКА ФАЙЛА В СУЩЕСТВУЮЩУЮ ЗАЯВКУ
  // =====================================================================
  async uploadFile(req, res) {
    try {
      console.log('--- [START] Загрузка файла в существующую заявку ---');
      const { id } = req.params;
      console.log('ID заявки:', id);
      console.log('Объект файла (req.file):', req.file ? JSON.stringify(req.file, null, 2) : 'ФАЙЛА НЕТ');
          
      if (!req.file) {
        console.warn('Файл не пришел от Multer! Возвращаем 400.');
        return res.status(400).json({ error: 'Файл не загружен' });
      }

      let fileUrl = null;
      if (process.env.STORAGE_PROVIDER === 'minio') {
          fileUrl = req.file.path;
      } else {
          fileUrl = `/uploads/requests/${req.file.filename}`;
      }

      const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
      console.log(`Обновляем заявку ${id}: fileUrl=${fileUrl}, originalName=${originalName}`);

      const updatedRequest = await prisma.request.update({
        where: { id: parseInt(id) },
          data: {
            fileUrl: fileUrl,
            origFileName: originalName,
            fileName: originalName,
            status: 'NEW'
          }
        });
          
      console.log('--- [SUCCESS] Заявка успешно обновлена ---');
      res.json(updatedRequest);

    } catch (e) {
      console.error("--- [ERROR] Ошибка при загрузке файла ---");
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  }

  // =====================================================================
  // 3. ПОЛУЧИТЬ ОДНУ (С защитой доступа + Виртуальные номера)
  // =====================================================================
  async getById(req, res) {
    try {
      const { id } = req.params;
      const request = await prisma.request.findUnique({
        where: { 
          id: parseInt(id),
          status: { not: 'DELETED' }
        },
        include: {
          client: { select: { firstName: true, lastName: true, phone: true, WhatsappConfig: true } },
          worker: { select: { firstName: true, lastName: true } },
          author: { select: { firstName: true, lastName: true } },
          collaborators: { select: { id: true, firstName: true, lastName: true, photoUrl: true } },
          items: { 
            orderBy: { sortOrder: 'asc' },
            // 🔥 Добавляем вложенный include для истории позиций
            include: {
              historyLog: {
                orderBy: { createdAt: 'desc' } // Сортируем историю, чтобы новые записи были первыми
              }
            }
          } 
        }
      });

      if (!request) return res.status(404).json({ error: 'Заявка не найдена' });

      // Проверка доступа для клиента остается без изменений...
      // Проверка доступа
      if (req.user.role === 'CLIENT' && request.clientId !== req.user.id) {
        return res.status(403).json({ error: 'Доступ запрещен' });
      }

      // === Логика виртуальной нумерации строк (из старого кода) ===
      let currentDisplayNumber = 0;
      let lastGroupId = null;

      const itemsWithLogic = request.items.map((item) => {
        const isSameGroup = item.groupId && item.groupId === lastGroupId;
        if (!isSameGroup) currentDisplayNumber++;
        lastGroupId = item.groupId;

        return {
          ...item,
          // Если rowNumber есть в базе - берем его, иначе вычисляем
          rowNumber: item.rowNumber ?? currentDisplayNumber,
          isSplitChild: isSameGroup 
        };
      });

      // Возвращаем заявку с обновленным массивом items
      res.json({ ...request, items: itemsWithLogic });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  }

  // =====================================================================
  // 4. ОБНОВЛЕНИЕ ДАННЫХ ЗАЯВКИ
  // =====================================================================
  async update(req, res) {
    try {
      const { id } = req.params;
      // 🔥 Достаем collaboratorIds из req.body
      const { fileName, status, priority, comment, resultUrl, workerId, clientId, collaboratorIds } = req.body;

      const updateData = { fileName, status, priority, comment, resultUrl };

      // Логика назначения сотрудников
      if (workerId !== undefined) updateData.workerId = workerId ? parseInt(workerId) : null;
      if (clientId !== undefined) updateData.clientId = clientId ? parseInt(clientId) : null;

      // 🔥 ЛОГИКА СОХРАНЕНИЯ СОАВТОРОВ 🔥
      // Убеждаемся, что нам прислали массив (может быть пустым, если всех удалили)
      if (Array.isArray(collaboratorIds)) {
        updateData.collaborators = {
          // set автоматически удалит старые связи и запишет новые
          set: collaboratorIds.map(collabId => ({ id: parseInt(collabId) }))
        };
      }

      if (updateData.workerId && (!status || status === 'NEW')) {
        updateData.status = 'ASSIGNED';
      }

      const updated = await prisma.request.update({
        where: { id: parseInt(id) },
        data: updateData,
        include: { 
          worker: { select: { firstName: true, lastName: true } },
          client: { select: { firstName: true, lastName: true } },
          // Возвращаем обновленных соавторов обратно на фронт
          collaborators: { select: { id: true, firstName: true, lastName: true } }
        }
      });

      res.json(updated);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  }

  // =====================================================================
  // 5. УДАЛЕНИЕ (Мягкое)
  // =====================================================================
  async delete(req, res) {
    try {
      const { id } = req.params;
      
      // Просто переводим в статус DELETED, файлы и связи остаются на месте
      await prisma.request.update({
        where: { id: parseInt(id) },
        data: { status: 'DELETED' }
      });
      
      console.log(`🗑️ Заявка #${id} переведена в статус DELETED`);
      res.json({ success: true });
      
    } catch (e) {
      console.error('Ошибка при удалении заявки:', e);
      res.status(500).json({ error: e.message });
    }
  }

  // =====================================================================
  // 5. УДАЛЕНИЕ (Жесткое с удалением файлов из MinIO)
  // =====================================================================
  async hardDelete(req, res) {
    try {
      const { id } = req.params;
      const { user } = req;
      
      if (!['ADMIN'].includes(user.role)) {
        return res.status(403).json({ error: 'Доступ запрещен' });
      }

      const requestId = parseInt(id, 10);

      // 1. Получаем заявку и все её позиции, чтобы собрать пути к файлам
      const request = await prisma.request.findUnique({
        where: { id: requestId },
        include: {
          items: {
            select: { id: true, photos: true }
          }
        }
      });

      if (!request) {
        return res.status(404).json({ error: 'Заявка не найдена' });
      }

      // ==========================================
      // ЭТАП 1: ФИЗИЧЕСКОЕ УДАЛЕНИЕ ФАЙЛОВ
      // ==========================================
      
      // Собираем все пути к файлам в один плоский массив
      const filesToDelete = [];
      
      if (request.fileUrl) {
        filesToDelete.push(request.fileUrl);
      }

      request.items.forEach(item => {
        if (item.photos && item.photos.length > 0) {
          filesToDelete.push(...item.photos);
        }
      });

      // Функция удаления из MinIO (замени на свой MinIO клиент)
      if (filesToDelete.length > 0) {
        console.log(`🗑️ Подготовка к удалению ${filesToDelete.length} файлов из MinIO...`);
        
        // Предполагается, что у тебя есть импортированный minioClient
        // Парсим пути. Например: "/czh-uploads/requests/images/123.png"
        // Бакет: "czh-uploads", Объект: "requests/images/123.png"
        const BUCKET_NAME = 'czh-uploads'; // Замени на свой реальный бакет

        const deletePromises = filesToDelete.map(async (filePath) => {
          try {
            // Убираем ведущий слэш и имя бакета из пути, чтобы получить чистый objectName
            // Пример: "/czh-uploads/requests/images/123.png" -> "requests/images/123.png"
            const objectName = filePath.replace(`/${BUCKET_NAME}/`, '').replace(/^\//, '');
            
            // Вызов твоего S3/MinIO клиента
            await minioClient.removeObject(BUCKET_NAME, objectName);
            
            console.log(`✅ Файл удален из хранилища: ${objectName}`);
          } catch (err) {
            // Не прерываем весь процесс, если один файл вдруг уже удален или не найден
            console.error(`⚠️ Ошибка удаления файла ${filePath}:`, err.message);
          }
        });

        await Promise.allSettled(deletePromises);
      }

      // ==========================================
      // ЭТАП 2: УДАЛЕНИЕ ИЗ БАЗЫ ДАННЫХ
      // ==========================================
      
      // Собираем ID всех позиций заявки
      const itemIds = request.items.map(item => item.id);

      // Выполняем удаление транзакцией, чтобы база оставалась консистентной
      await prisma.$transaction([
        // 1. Сначала убиваем "сиротливую" историю, так как у нее стоит SetNull
        prisma.requestItemHistory.deleteMany({
          where: { itemId: { in: itemIds } }
        }),
        
        // 2. Убиваем саму заявку (все RequestItem удалятся автоматически благодаря onDelete: Cascade)
        prisma.request.delete({
          where: { id: requestId }
        })
      ]);

      console.log(`💥 Заявка #${requestId} была ЖЕСТКО удалена (вместе с файлами и позициями).`);
      
      // (Опционально) Уведомляем клиентов через веб-сокеты, чтобы заявка пропала из интерфейса
      // const io = getIO();
      // io.to('request-list').emit('request:hard_deleted', { id: requestId });

      res.json({ success: true, deletedFilesCount: filesToDelete.length });

    } catch (error) {
      console.error('Ошибка при жестком удалении заявки:', error);
      res.status(500).json({ error: error.message });
    }
  }

  // =====================================================================
  // 6. EXCEL: АНАЛИЗ + АВТО-ПАРСИНГ (Умный проход в 1 шаг)
  // =====================================================================
  analyze = async (req, res) => {
    try {
      const { id } = req.params;
      const filePath = await this._resolveRequestFile(id);
        
      // Единый метод: читает файл 1 раз, ищет шаблон. Если находит - сразу парсит.
      const autoResult = await excelService.autoProcessFile(filePath);

      if (autoResult.status === 'PARSED') {
        console.log(`[Auto] Применяем шаблон: ${autoResult.templateName}`);
        
        // Данные уже распарсены с картинками, просто сохраняем
        const count = await this._saveParsedData(parseInt(id), autoResult.items);

        return res.json({
          status: 'PARSED', 
          templateName: autoResult.templateName,
          message: `Автоматически загружено ${count} позиций по шаблону "${autoResult.templateName}"`,
          count
        });
      }

      // Шаблона нет -> отдаем на фронт превьюшку для маппинга
      return res.json(autoResult);

    } catch (e) {
      console.error("Analyze error:", e);
      if (e.message.includes('Файл не найден')) return res.status(404).json({ error: e.message });
      res.status(500).json({ error: e.message });
    }
  }

  // =====================================================================
  // 7. EXCEL: РУЧНОЙ ПАРСИНГ (Запуск с фронта после маппинга)
  // =====================================================================
  parse = async (req, res) => {
    try {
      const { id } = req.params;
      const { mapping, headerRowIndex, templateName } = req.body; 
        
      const filePath = await this._resolveRequestFile(id);

      // Используем наш удобный хелпер
      const count = await this._executeParseAndSave(id, filePath, mapping, headerRowIndex, templateName);
      
      res.json({ success: true, count });

    } catch (e) {
      console.error("Parse error:", e);
      if (e.message.includes('Файл не найден')) return res.status(404).json({ error: e.message });
      res.status(500).json({ error: e.message });
    }
  }

  // =====================================================================
  // 10. СВЕРКА ДАННЫХ (Reconcile - Умный проход в 1 шаг)
  // =====================================================================
  reconcile = async (req, res) => {
    try {
      const { id } = req.params;
      const requestId = parseInt(id);

      if (!req.file && !req.body.filePath) {
        return res.status(400).json({ error: "Файл фактического инвойса не загружен" });
      }
      const filePath = req.file ? req.file.path : req.body.filePath;

      let mapping = req.body.mapping ? JSON.parse(req.body.mapping) : null;
      let headerRowIndex = req.body.headerRowIndex !== undefined ? parseInt(req.body.headerRowIndex) : null;
      let templateName = req.body.templateName || null;

      let parsedFinalItems = [];

      // ---------------------------------------------------------
      // 1. ИЗВЛЕЧЕНИЕ ДАННЫХ (Авто или Ручное)
      // ---------------------------------------------------------
      if (!mapping || headerRowIndex === null) {
        // Фронт прислал файл вслепую - запускаем умный процесс
        const autoResult = await excelService.autoProcessFile(filePath);

        if (autoResult.status === 'PARSED') {
          console.log(`[Reconcile] Авто-маппинг успешен, применяем шаблон: ${autoResult.templateName}`);
          parsedFinalItems = autoResult.items;
          templateName = autoResult.templateName;
        } else {
          console.log(`[Reconcile] Шаблон не найден. Запрашиваем ручной маппинг.`);
          return res.json({
            status: 'NEEDS_MAPPING',
            ...autoResult,
            filePath
          });
        }
      } else {
        // Ручной парсинг (фронт прислал маппинг)
        parsedFinalItems = await excelService.parseFile(
          filePath, 
          mapping, 
          headerRowIndex, 
          templateName
        );
      }

      // ---------------------------------------------------------
      // 2. СВЕРКА ДАННЫХ (Diffing по хэшам)
      // ---------------------------------------------------------
      const existingItems = await prisma.requestItem.findMany({
        where: { requestId, status: { not: 'DELETED' } }
      });

      const diffResult = { toAdd: [], toRemove: [], toUpdate: [] };
      const finalHashes = new Map();
      
      parsedFinalItems.forEach(item => {
        const hashObj = item.history?.find(h => h._type === 'FINGERPRINT');
        if (hashObj) finalHashes.set(hashObj.hash, item);
      });

      for (const oldItem of existingItems) {
        const oldHashObj = Array.isArray(oldItem.history) 
          ? oldItem.history.find(h => h._type === 'FINGERPRINT') 
          : null;

        if (!oldHashObj) continue;

        const matchedNewItem = finalHashes.get(oldHashObj.hash);

        if (matchedNewItem) {
          if ((oldItem.weight || 0) !== (matchedNewItem.weight || 0) || 
              (oldItem.quantity || 0) !== (matchedNewItem.quantity || 0) || 
              (oldItem.seats || 0) !== (matchedNewItem.seats || 0)) {
            
            diffResult.toUpdate.push({
              id: oldItem.id,
              oldData: { weight: oldItem.weight, quantity: oldItem.quantity, seats: oldItem.seats },
              newData: { weight: matchedNewItem.weight, quantity: matchedNewItem.quantity, seats: matchedNewItem.seats }
            });
          }
          finalHashes.delete(oldHashObj.hash);
        } else {
          diffResult.toRemove.push(oldItem);
        }
      }

      diffResult.toAdd = Array.from(finalHashes.values()).map(item => ({
        ...item,
        requestId,
        status: 'NEW'
      }));

      // ---------------------------------------------------------
      // 3. ТРАНЗАКЦИЯ И УВЕДОМЛЕНИЯ
      // ---------------------------------------------------------
      const user = req.user;
      const actorName = user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : 'System';
      const txQueries = [];

      diffResult.toRemove.forEach(item => {
        txQueries.push(prisma.requestItem.update({ where: { id: item.id }, data: { status: 'DELETED' } }));
        txQueries.push(prisma.requestItemHistory.create({
          data: { itemId: item.id, actor: user.role, actorName, type: 'STATUS_CHANGE', title: '🗑 Исключено из финального инвойса', content: 'Позиция отсутствовала в загруженном файле.' }
        }));
      });

      const updateIds = new Set(diffResult.toUpdate.map(u => u.id));
      diffResult.toUpdate.forEach(update => {
        txQueries.push(prisma.requestItem.update({
          where: { id: update.id },
          data: { weight: update.newData.weight, quantity: update.newData.quantity, seats: update.newData.seats },
          include: { historyLog: { orderBy: { createdAt: 'desc' }, take: 1 } }
        }));
        txQueries.push(prisma.requestItemHistory.create({
          data: { itemId: update.id, actor: user.role, actorName, type: 'DATA_UPDATE', title: '⚖️ Изменение по финальному инвойсу', content: `Вес: ${update.oldData.weight || 0} ➔ ${update.newData.weight || 0}\nКол-во: ${update.oldData.quantity || 0} ➔ ${update.newData.quantity || 0}\nМест: ${update.oldData.seats || 0} ➔ ${update.newData.seats || 0}` }
        }));
      });

      diffResult.toAdd.forEach(item => {
        txQueries.push(prisma.requestItem.create({ data: item }));
      });

      txQueries.push(prisma.request.update({
        where: { id: requestId },
        data: { priority: 'FACT' } 
      }));

      const txResults = await prisma.$transaction(txQueries);

      const allItemsResult = txResults.filter(res => res.requestId !== undefined && res.type === undefined);
      const updatedItemsResult = allItemsResult.filter(item => updateIds.has(item.id));
      const addedItemsResult = allItemsResult.filter(item => !updateIds.has(item.id) && item.status !== 'DELETED');

      try {
        const io = getIO();
        if (io) {
          io.to('workspace').to(`request-${requestId}`).emit('request:reconciled', {
            requestId,
            addedItems: addedItemsResult,
            removedItemIds: diffResult.toRemove.map(i => i.id),
            updatedItems: updatedItemsResult
          });
        }
      } catch (wsError) {
        console.warn("Ошибка при отправке сокета request:reconciled:", wsError.message);
      }

      return res.json({ 
        status: 'RECONCILED',
        success: true, 
        stats: { added: diffResult.toAdd.length, removed: diffResult.toRemove.length, updated: diffResult.toUpdate.length },
        templateName: templateName
      });

    } catch (e) {
      console.error("Reconcile error:", e);
      if (e.message.includes('Файл не найден')) return res.status(404).json({ error: e.message });
      res.status(500).json({ error: e.message });
    }
  }

  // =====================================================================
  // 8. СКАЧИВАНИЕ РЕЗУЛЬТАТА
  // =====================================================================
  async download(req, res) {
    try {
      const requestId = parseInt(req.params.id);
        
      const request = await prisma.request.findUnique({
        where: { id: requestId },
        include: { items: { orderBy: { rowNumber: 'asc' } } }
      });

      if (!request) return res.status(404).json({ error: "Заявка не найдена" });
      if (!request.fileUrl) return res.status(400).json({ error: "Нет файла" });

      // Вытаскиваем номера, убираем пустые (null/undefined/пустые строки) и удаляем дубликаты
      const uniqueDocNumbers = [...new Set(
        request.items.flatMap(item => [item.dcNumber, item.ccNumber].filter(Boolean))
      )];

      console.log('Найдены номера документов:', uniqueDocNumbers);

      // ГЕНЕРИРУЕМ ИМЯ ФАЙЛА
      const sourceName = request.origFileName || request.fileName || `Request_${requestId}.xlsx`;
      const ext = path.extname(sourceName) || '.xlsx';
      const nameOnly = path.basename(sourceName, ext);
      const finalFileName = `${nameOnly}_AI${ext}`;

      // 🔥 ИЗМЕНЕНО: Сохраняем во временную папку ОС (работает безотказно везде)
      const saveToPath = path.join(os.tmpdir(), finalFileName);

      console.log('📂 Формируем Excel во временный файл:', saveToPath);

      // Вызываем сервис (передаем ему временный путь)
      await excelService.createResultFile(saveToPath, request.items);

      // Отдаем клиенту
      const encodedFileName = encodeURIComponent(finalFileName);
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodedFileName}`);

      // Отправляем и СРАЗУ УДАЛЯЕМ
      res.download(saveToPath, (err) => {
        // Уборка мусора
        if (fs.existsSync(saveToPath)) {
          fs.unlinkSync(saveToPath);
        }
          
        if (err) {
          console.error("Download Error:", err);
          if (!res.headersSent) res.status(500).send("Ошибка скачивания");
        }
      });

    } catch (e) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  }

  // =====================================================================
  // 9. УДАЛЕНИЕ ВСЕХ ЗАЯВОК
  // =====================================================================
  deleteAll = async (req, res) => {
    try {
      // 1. ОЧИСТКА БАЗЫ ДАННЫХ
      await prisma.$transaction([
        prisma.requestItem.deleteMany({}), 
        prisma.request.deleteMany({})      
      ]);

      // 2. ОЧИСТКА ФАЙЛОВ (Умный рубильник)
      if (process.env.STORAGE_PROVIDER === 'minio') {
        // ==========================================
        // ВАРИАНТ А: MINIO
        // ==========================================
        const objectsToRemove = [];
         
        // Получаем список всех объектов в корзине
        const stream = minioClient.listObjectsV2(BUCKET_NAME, '', true);
         
        // Читаем поток как промис
        await new Promise((resolve, reject) => {
          stream.on('data', (obj) => {
            // 🛡️ ЗАЩИТА: Пропускаем всё, что лежит в папке avatars
            if (!obj.name.startsWith('avatars/')) {
              objectsToRemove.push(obj.name);
            }
          });
          stream.on('error', reject);
          stream.on('end', resolve);
        });

        // Массово удаляем найденные объекты
        if (objectsToRemove.length > 0) {
          await minioClient.removeObjects(BUCKET_NAME, objectsToRemove);
          console.log(`☁️ [MinIO] Удалено файлов заявок: ${objectsToRemove.length}`);
        }

      } else {
        // ==========================================
        // ВАРИАНТ Б: ЛОКАЛЬНЫЙ ДИСК (Оставляем вашу логику)
        // ==========================================
        const uploadDir = path.join(process.cwd(), 'uploads');

        if (fs.existsSync(uploadDir)) {
          const files = fs.readdirSync(uploadDir);

          for (const file of files) {
            const curPath = path.join(uploadDir, file);

            // ПОЛНЫЕ ИСКЛЮЧЕНИЯ
            if (file === 'avatars' || file === '.gitkeep') continue; 

            // СПЕЦИАЛЬНАЯ ОБРАБОТКА ДЛЯ REQUESTS
            if (file === 'requests') {
              if (fs.lstatSync(curPath).isDirectory()) {
                const requestFiles = fs.readdirSync(curPath);
                for (const reqFile of requestFiles) {
                  fs.rmSync(path.join(curPath, reqFile), { recursive: true, force: true });
                }
              }
              continue; 
            }

            // УДАЛЕНИЕ ВСЕГО ОСТАЛЬНОГО
            fs.rmSync(curPath, { recursive: true, force: true });
          }
        }
      }

      console.log('🧹 База и файлы заявок очищены.');
      res.json({ success: true, message: 'Все заявки и файлы удалены (кроме аватарок)' });

    } catch (e) {
      console.error('Ошибка очистки:', e);
      res.status(500).json({ error: e.message });
    }
  }

  // =====================================================================
  // ВСПОМОГАТЕЛЬНЫЕ МЕТОДЫ
  // =====================================================================
  
  // --- Метод для сохранения распарсенных данных ---
  async _saveParsedData(requestId, rawItems) {
    // 1. Транзакция сохранения (Быстро)
    const savedCount = await prisma.$transaction(async (tx) => {
      // 1.1. Очистка
      await tx.requestItem.deleteMany({ where: { requestId: requestId } });

      // 1.2. Подготовка данных
      const itemsToCreate = rawItems.map((item, index) => ({
        requestId: requestId,
        sortOrder: index,
        status: ITEM_STATUS.NEW,
        rowNumber: item.rowNumber,
        invoiceName: item.invoiceName,
        invoiceOriginalName: item.invoiceOriginalName,
        quantity: item.quantity,
        weight: item.weight,
        seats: item.seats,
        article: item.article,
        tnvedCode: item.tnvedCode,
        manufacturer: item.manufacturer,
        photos: item.photos || [], // Гарантируем массив
        isCombined: item.isCombined,
        comment: item.comment,
        history: item.history
      }));

      // 1.3. Вставка
      if (itemsToCreate.length > 0) {
        await tx.requestItem.createMany({ data: itemsToCreate });
      }

      // 1.4. Обновление статуса
      await tx.request.update({
        where: { id: requestId },
        data: {
          status: REQUEST_STATUS.ASSIGNED,
          priority: 'PRE'
         }
      });
      
      return itemsToCreate.length;
    });

    // 2. 🔥 ЗАПУСК ФОНОВОГО КЭШИРОВАНИЯ (Асинхронно, не ждем)
    // Мы передаем requestId, чтобы потом достать ID созданных items (нам нужен itemId для firstSeenInItemId)
    this._backgroundCacheImages(requestId).catch(err => {
      console.error(`⚠️ Background caching failed for Req #${requestId}:`, err.message);
    });

    return savedCount;
  }

  // --- Фоновое кэширование ---
  async _backgroundCacheImages(requestId) {
    console.log(`🖼️ [Background] Start caching images for Req #${requestId}...`);
    
    // 1. Достаем все товары этой заявки
    const items = await prisma.requestItem.findMany({
      where: { 
        requestId: requestId,
        photos: { isEmpty: false } 
      },
      select: { id: true, photos: true }
    });

    if (items.length === 0) return;

    let totalImages = 0;
    const promises = [];

    // 2. Пробегаем по всем товарам и всем фото
    for (const item of items) {
      if (!item.photos || item.photos.length === 0) continue;

      for (const photo of item.photos) {
        // Получаем путь (строка или объект.url)
        const dbPath = typeof photo === 'string' ? photo : photo.url;
        if (!dbPath) continue;

        totalImages++;
          
        promises.push(
          CacheService.ensureImageRecord(dbPath, item.id)
            .catch(e => console.warn(`Skipped image ${dbPath}: ${e.message}`))
        );
      }
    }

    // 3. Ждем выполнения всех задач
    await Promise.allSettled(promises);

    console.log(`✅ [Background] Cached ${totalImages} images for Req #${requestId}`);
  }

  // --- Безопасное получение пути к файлу ---
  async _resolveRequestFile(requestId) {
    const request = await prisma.request.findUnique({ where: { id: parseInt(requestId) } });
    if (!request || !request.fileUrl) {
      throw new Error('Файл не найден или не прикреплен к заявке');
    }
    return path.join(process.cwd(), request.fileUrl);
  }

  // --- Единый конвейер: Парсинг -> Сохранение в БД ---
  async _executeParseAndSave(requestId, filePath, mapping, headerRowIndex, templateName) {
    const rawItems = await excelService.parseFile(
      filePath, 
      mapping, 
      parseInt(headerRowIndex), 
      templateName
    );
    return await this._saveParsedData(parseInt(requestId), rawItems);
  }
}

module.exports = new RequestController();
