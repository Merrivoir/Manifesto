// src/modules/requests/items.controller.js

const prisma = require('../../../platform/database/prisma');
const CacheService = require('../classification/cache.service');
const vectorService = require('../classification/vector.service');
const verifiedLearningService = require('../classification/verified-learning.service');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const path = require('path');
let minioClient = null;
if (process.env.STORAGE_PROVIDER === 'minio') {
  minioClient = require('../../../platform/storage/minio.client').minioClient;
}
const { getIO } = require('../../../platform/http/realtime-gateway');
const AiFactory = require('../../../platform/ai/ai.factory'); 
const { getAiConfig } = require('../classification/user-ai-config.service');
const { assertItemAccess } = require('./request-access.service');
const { ITEM_STATUS } = require('./workflow.constants');
const { distributeTotal, distributeIntegerTotal } = require('./distribute-total');
const { emitItemUpdated } = require('./item-events');

class ItemController {

  // =====================================================================
  // 0. ПОЛУЧИТЬ ВСЕ ДОСТУПНЫЕ МНЕ ПОЗИЦИИ (Dashboard Воркера/Менеджера)
  // =====================================================================
  async getMyItems(req, res) {
    try {
      const { id: userId, role } = req.user;
      const { viewMode } = req.query; // 🔥 Забираем параметр из URL (mine, workspace, all)

      // 1. Базовые фильтры (заявка не завершена и не удалена)
      let requestFilter = {
        status: { notIn: ['DONE', 'DELETED'] }
      };

      // 2. Добавляем ролевые фильтры
      if (role === 'WORKER') {
        // Воркер видит то, что назначено на него ИЛИ имеет приоритет EXTRA
        requestFilter.OR = [
          { workerId: userId },
          { priority: 'EXTRA' }
        ];
      } else if (role === 'CLIENT') {
        // Клиент видит только свои заявки
        requestFilter.clientId = userId;
      } else if (role === 'MANAGER' || role === 'ADMIN') {
        // 🔥 ВНЕДРЯЕМ ЛОГИКУ СОВМЕСТНОГО ДОСТУПА ДЛЯ МЕНЕДЖЕРОВ 🔥
        if (viewMode === 'mine') {
          // 1. ТОЛЬКО СВОИ
          requestFilter.authorId = userId;
          
        } else if (viewMode === 'workspace') {
          // 2. СОВМЕСТНЫЕ (Мои + Гостевые)
          requestFilter.OR = [
            { authorId: userId },
            { collaborators: { some: { id: userId } } }
          ];
        }
        // 3. ВСЕ (viewMode === 'all') — фильтры авторства не применяются
      }

      // 3. Выполняем запрос к БД
      const items = await prisma.requestItem.findMany({
        where: {
          request: requestFilter // Применяем собранный фильтр к родительской заявке
        },
        orderBy: [
          { request: { createdAt: 'desc' } }, 
          { sortOrder: 'asc' }                
        ],
        include: {
          // Данные заявки
          request: {
            select: { 
              id: true, 
              fileName: true, 
              status: true, 
              priority: true,
              workerId: true
            }
          },
          // История позиции
          historyLog: {
            orderBy: { createdAt: 'asc' } 
          }
        }
      });

      res.json(items);
    } catch (e) {
      console.error("GetMyItems Error:", e);
      res.status(500).json({ error: e.message });
    }
  }
  
  // =====================================================================
  // 1. ПОЛУЧИТЬ ТОВАРЫ ПО ID ЗАЯВКИ (С проверкой прав)
  // =====================================================================
  async getByRequest(req, res) {
    try {
      const { id } = req.params;
      const user = req.user;
      const rId = parseInt(id);

      // 1. Проверяем существование заявки
      const request = await prisma.request.findUnique({
        where: { id: rId },
        select: { workerId: true, clientId: true, priority: true }
      });

      if (!request) {
        return res.status(404).json({ error: 'Заявка не найдена' });
      }

      // 2. Умная и чистая логика доступа (группировка по ролям)
      let hasAccess = false;

      if (user.role === 'ADMIN' || user.role === 'MANAGER') {
        hasAccess = true; // Менеджеру можно всё
      } else if (user.role === 'WORKER') {
        // Декларанту можно, если он назначен
        hasAccess = (request.workerId === user.id);
      } else if (user.role === 'CLIENT') {
        // Клиенту можно смотреть только свои
        hasAccess = (request.clientId === user.id);
      }

      if (!hasAccess) {
        return res.status(403).json({ error: 'Доступ запрещен' });
      }

      // 3. Достаем ТОЛЬКО проверенные позиции (VERIFIED)
      const items = await prisma.requestItem.findMany({
        where: { 
          requestId: rId,
          status: 'VERIFIED' // 🔥 Тот самый фильтр
        },
        orderBy: [
          { rowNumber: 'asc' },
          { id: 'asc' }
        ]
      });

      res.json(items);
    } catch (e) {
      console.error("getByRequest Error:", e);
      res.status(500).json({ error: e.message });
    }
  }

  // =====================================================================
  // 2. МАССОВОЕ СОХРАНЕНИЕ (При ручном редактировании таблицы)
  // =====================================================================
  async saveAll(req, res) {
    try {
      const { requestId } = req.params;
      const { items } = req.body; // itemsPayload с фронта

      await prisma.$transaction(async (tx) => {
        // 1. Удаляем старые (простой способ синхронизации)
        await tx.requestItem.deleteMany({
          where: { requestId: parseInt(requestId) }
        });

        // 2. Готовим данные
        const formattedItems = items.map((item, index) => ({
          requestId: parseInt(requestId),
          sortOrder: item.sortOrder ?? index,
          rowNumber: item.rowNumber,
                
          // Данные
          invoiceName: item.invoiceName,
          invoiceOriginalName: item.invoiceOriginalName,
          quantity: parseFloat(item.quantity) || 0,
          weight: parseFloat(item.weight) || 0,
          seats: parseInt(item.seats) || 0,
                
          // Связи
          photos: item.photos || [],
          groupId: item.groupId || null,
          status: item.status || 'NEW'
        }));

        // 3. Создаем новые
        if (formattedItems.length > 0) {
          await tx.requestItem.createMany({ data: formattedItems });
        }
      });

      res.json({ success: true });
    } catch (e) {
      console.error("Save Items Error:", e);
      res.status(500).json({ error: e.message });
    }
  }

  // =====================================================================
  // 3. СПЛИТТИНГ (Update Original + Create New Child)
  // =====================================================================
  async split(req, res) {
    try {
      const { id } = req.params;
      const { newPartData, childCount } = req.body; 
      const itemIdNum = parseInt(id, 10);

      // 0. ПОЛУЧАЕМ ДАННЫЕ ПОЛЬЗОВАТЕЛЯ ДЛЯ ИСТОРИИ
      const { id: userId, role } = req.user;
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { firstName: true, lastName: true }
      });
      const actorName = user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : 'System';

      // 1. ПРИСВАИВАЕМ РЕЗУЛЬТАТ ТРАНЗАКЦИИ ПЕРЕМЕННОЙ
      const transactionResult = await prisma.$transaction(async (tx) => {
        const original = await tx.requestItem.findUnique({ where: { id: itemIdNum } });
        if (!original) throw new Error("Item not found");

        const childrenToAdd = (childCount && Number(childCount) > 0) ? Number(childCount) : 1;
        const totalParts = childrenToAdd + 1;
        const totalWeight = parseFloat(original.weight) || 0;
        const avgWeight = totalWeight / totalParts;
        
        let distributedWeight = 0;
        const partsWeights = [];

        for (let i = 0; i < totalParts - 1; i++) {
          const randomFactor = 0.9 + (Math.random() * 0.2); 
          let partWeight = Number((avgWeight * randomFactor).toFixed(2));
          partsWeights.push(partWeight);
          distributedWeight += partWeight;
        }

        const lastPartWeight = Number((totalWeight - distributedWeight).toFixed(2));
        if (lastPartWeight <= 0) {
           partsWeights.length = 0;
           for(let k=0; k<totalParts-1; k++) partsWeights.push(Number(avgWeight.toFixed(2)));
           partsWeights.push(Number((totalWeight - (Number(avgWeight.toFixed(2)) * (totalParts-1))).toFixed(2)));
        } else {
           partsWeights.push(lastPartWeight);
        }

        const weightForOriginal = partsWeights.shift(); 
        
        const photosToMove = newPartData?.photos || [];
        let originalPhotos = original.photos || [];
        let firstChildPhotos = [];

        if (photosToMove.length > 0) {
          originalPhotos = originalPhotos.filter(p => !photosToMove.includes(p));
          firstChildPhotos = photosToMove;
        }

        const groupId = original.groupId || uuidv4();

        // 🔥 ОБНОВЛЯЕМ РОДИТЕЛЯ И СОХРАНЯЕМ В ПЕРЕМЕННУЮ
        const updatedParent = await tx.requestItem.update({
          where: { id: original.id },
          data: {
            weight: weightForOriginal,
            photos: originalPhotos,
            groupId: groupId,
            status: 'NEW',
            isCombined: false
          },
          // Включаем историю, чтобы сразу отправить ее по сокетам
          include: { historyLog: true } 
        });

        // ЗАПИСЫВАЕМ ИСТОРИЮ РОДИТЕЛЯ
        const parentHistoryEntry = await tx.requestItemHistory.create({
          data: {
            itemId: original.id,
            actor: role,
            actorName,
            type: 'DATA_UPDATE', 
            title: '✂️ Разделение позиции',
            content: `Позиция разделена на ${totalParts} части(ей). Вес оригинальной позиции изменен с ${original.weight || 0} кг на ${weightForOriginal} кг.`,
            payload: { action: 'split', originalWeight: original.weight, newWeight: weightForOriginal, totalParts }
          }
        });
        
        // Добавляем новую запись в массив истории родителя для сокетов
        updatedParent.historyLog.push(parentHistoryEntry);

        // СОЗДАЕМ ДЕТЕЙ
        const createPromises = [];
        await tx.requestItem.updateMany({
          where: {
            requestId: original.requestId,
            sortOrder: { gt: original.sortOrder }
          },
          data: { sortOrder: { increment: partsWeights.length } }
        });
        partsWeights.forEach((childWeight, index) => {
          const currentPhotos = (index === 0) ? firstChildPhotos : []; 

          createPromises.push(
            tx.requestItem.create({
              data: {
                requestId: original.requestId,
                groupId: groupId,
                rowNumber: original.rowNumber,
                invoiceName: original.invoiceName,
                invoiceOriginalName: original.invoiceOriginalName,
                weight: childWeight,
                quantity: 0,
                seats: 0,
                photos: currentPhotos,
                sortOrder: original.sortOrder + 1 + index,
                status: 'NEW'
              }
            })
          );
        });

        const createdChildren = await Promise.all(createPromises);

        // ЗАПИСЫВАЕМ ИСТОРИЮ ДЛЯ КАЖДОГО РЕБЕНКА
        const childHistoryPromises = createdChildren.map(child => 
          tx.requestItemHistory.create({
            data: {
              itemId: child.id,
              actor: role,
              actorName,
              type: 'DATA_UPDATE',
              title: '✨ Выделение из группы',
              content: `Позиция создана в результате разделения оригинальной карточки (ID: ${original.id}).`,
              payload: { action: 'created_from_split', parentId: original.id }
            }
          })
        );
        const childrenHistories = await Promise.all(childHistoryPromises);

        // Прикрепляем историю к детям, чтобы на фронте всё сразу отрисовалось
        createdChildren.forEach((child, idx) => {
           child.historyLog = [childrenHistories[idx]];
        });

        // 🔥 ВОЗВРАЩАЕМ обновленного родителя тоже!
        return { 
           updatedParent,
           children: createdChildren, 
           firstChildPhotos 
        };
      });

      // 2. ДОСТАЕМ ДАННЫЕ ИЗ РЕЗУЛЬТАТА
      const { updatedParent, children, firstChildPhotos } = transactionResult;

      // 3. ОБНОВЛЯЕМ КЭШ (ВНЕ ТРАНЗАКЦИИ)
      if (firstChildPhotos && firstChildPhotos.length > 0 && children[0]) {
          const childId = children[0].id;
          CacheService.updateCacheSource(firstChildPhotos, childId)
            .catch(err => console.error("Cache Update Error:", err));
      }

      // =========================================================
      // 🔥 4. ОПОВЕЩАЕМ ВСЕХ ЧЕРЕЗ WEBSOCKET
      // =========================================================
      try {
        const io = getIO(); // Убедитесь, что функция импортирована вверху файла
        
        io.to('workspace').to(`request-${updatedParent.requestId}`).emit('item:split', {
          parentId: updatedParent.id,
          updatedParent: updatedParent, // Полные новые данные родителя (с историей)
          newChildren: children         // Массив новых позиций (с их историей)
        });
      } catch (wsError) {
        console.error("Ошибка при отправке сокета item:split:", wsError);
      }

      res.json({ success: true, children });

    } catch (e) {
      console.error("Split error:", e);
      res.status(500).json({ error: e.message });
    }
  }

  // =====================================================================
  // ФИНАЛЬНЫЙ АВТО-СПЛИТТИНГ С ИЗМЕНЕНИЕМ БД
  // =====================================================================
  async aiSplit(req, res) {
    try {
      const { id } = req.params;
      const itemIdNum = parseInt(id, 10);
      const userId = req.user.id;
      const role = req.user.role;

      if (!['ADMIN', 'MANAGER', 'WORKER'].includes(role)) {
        return res.status(403).json({ error: 'Доступ запрещен' });
      }

      // 0. Получаем пользователя для истории
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true } });
      const actorName = user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : 'AI Agent';

      // 1. ПОЛУЧАЕМ ОРИГИНАЛ
      const original = await assertItemAccess(req.user, itemIdNum);

      // 2. ФОРМИРУЕМ ЗАПРОС К ИИ
      const rawText = [original.invoiceOriginalName, original.invoiceName, original.productName].filter(Boolean).join(' | ');
      const imagePaths = original.photos && Array.isArray(original.photos) ? original.photos : [];
      
      const imageListText = imagePaths.length > 0 
        ? imagePaths.map((p, index) => `${index + 1}. ${p}`).join('\n')
        : "Фотографии отсутствуют.";
      const visionConfig = await getAiConfig(userId, 'UNIFIED_VISION_SPLIT');
      const finalPrompt = visionConfig.prompt.replace('{{IMAGE_LIST}}', imageListText);

      // 3. ОТПРАВЛЯЕМ В ИИ
      const provider = AiFactory.createFromConfig(visionConfig); 
      const aiResult = await provider.analyzeImage(finalPrompt, rawText, imagePaths);

      let extractedItems = [];
      if (aiResult && Array.isArray(aiResult.items)) {
        extractedItems = aiResult.items;
      }

      // Если ИИ решил, что делить нечего
      if (extractedItems.length <= 1) {
        return res.json({ success: true, message: 'ИИ не нашел сборных позиций.', splitHappened: false });
      }

      // =========================================================
      // 4. ТРАНЗАКЦИЯ: РАЗДЕЛЕНИЕ В БД
      // =========================================================
      const transactionResult = await prisma.$transaction(async (tx) => {
        const totalParts = extractedItems.length;
        const totalWeight = parseFloat(original.weight) || 0;
        
        const partsWeights = distributeTotal(totalWeight, totalParts, 3);
        const partsQuantities = distributeTotal(original.quantity, totalParts, 3);
        const partsSeats = distributeIntegerTotal(original.seats, totalParts);

        const groupId = original.groupId || uuidv4();
        
        const parentAiData = extractedItems[0];
        const childrenAiData = extractedItems.slice(1);
        const weightForOriginal = partsWeights[0];

        await tx.requestItem.updateMany({
          where: {
            requestId: original.requestId,
            sortOrder: { gt: original.sortOrder }
          },
          data: { sortOrder: { increment: childrenAiData.length } }
        });

        // 🔥 А. ОБНОВЛЯЕМ РОДИТЕЛЯ (Морфинг в первый товар)
        const updatedParent = await tx.requestItem.update({
          where: { id: original.id },
          data: {
            productName: parentAiData.productName, 
            invoiceName: parentAiData.productName, 
            
            // Записываем кусок китайского текста, который нашел ИИ
            originalName: parentAiData.originalName,
            invoiceOriginalName: parentAiData.originalName, 
            
            photos: parentAiData.photos || [],     
            weight: weightForOriginal,
            quantity: partsQuantities[0],
            seats: partsSeats[0],
            groupId: groupId,
            status: ITEM_STATUS.NEW,
            isCombined: false    
          },
          include: { historyLog: true }
        });

        // ЗАПИСЫВАЕМ ИСТОРИЮ РОДИТЕЛЯ
        const parentHistoryEntry = await tx.requestItemHistory.create({
          data: {
            itemId: original.id,
            actor: role,
            actorName,
            type: 'DATA_UPDATE', 
            title: '🤖 AI Разделение',
            content: `Нейросеть разделила сборную позицию на ${totalParts} частей. Эта карточка стала: "${parentAiData.productName}". Вес изменен на ${weightForOriginal} кг.`,
            payload: { action: 'ai_split', aiData: extractedItems }
          }
        });
        updatedParent.historyLog.push(parentHistoryEntry);

        // 🔥 Б. СОЗДАЕМ ДЕТЕЙ
        const createPromises = childrenAiData.map((aiChild, index) => {
          return tx.requestItem.create({
            data: {
              requestId: original.requestId,
              groupId: groupId,
              rowNumber: original.rowNumber,
              
              productName: aiChild.productName, 
              invoiceName: aiChild.productName, 
              
              // Записываем кусок китайского текста для ребенка
              originalName: aiChild.originalName,
              invoiceOriginalName: aiChild.originalName, 
              
              weight: partsWeights[index + 1],
              quantity: partsQuantities[index + 1],
              seats: partsSeats[index + 1],
              photos: aiChild.photos || [],     
              sortOrder: original.sortOrder + 1 + index,
              status: ITEM_STATUS.NEW,
              isCombined: false                 
            }
          });
        });

        const createdChildren = await Promise.all(createPromises);

        // ЗАПИСЫВАЕМ ИСТОРИЮ ДЕТЕЙ
        const childHistoryPromises = createdChildren.map(child => 
          tx.requestItemHistory.create({
            data: {
              itemId: child.id,
              actor: role,
              actorName,
              type: 'DATA_UPDATE',
              title: '🤖 AI Выделение',
              content: `Позиция выделена нейросетью из сборной карточки (ID: ${original.id}).`,
              payload: { action: 'created_from_ai_split', parentId: original.id }
            }
          })
        );
        const childrenHistories = await Promise.all(childHistoryPromises);

        createdChildren.forEach((child, idx) => {
           child.historyLog = [childrenHistories[idx]];
        });

        return { updatedParent, children: createdChildren };
      });

      // 5. ДОСТАЕМ РЕЗУЛЬТАТЫ ИЗ ТРАНЗАКЦИИ
      const { updatedParent, children } = transactionResult;

      // 6. ОПОВЕЩАЕМ ВСЕХ ЧЕРЕЗ WEBSOCKET (Чтобы таблица на фронте моргнула и перестроилась)
      try {
        const io = getIO(); 
        io.to('workspace').to(`request-${updatedParent.requestId}`).emit('item:split', {
          parentId: updatedParent.id,
          updatedParent: updatedParent, 
          newChildren: children 
        });
      } catch (wsError) {
        console.warn("Ошибка при отправке сокета item:split:", wsError.message);
      }

      res.json({ 
        success: true, 
        splitHappened: true, 
        count: extractedItems.length, 
        updatedParent,
        children 
      });

    } catch (e) {
      console.error("AI Split Execute Error:", e);
      res.status(e.statusCode || 500).json({ error: e.message });
    }
  }

  // =====================================================================
  // 4. СЛИЯНИЕ (MERGE) - Превращает несколько позиций в одну
  // =====================================================================
  async merge(req, res) {
    try {
      const { ids } = req.body; // Массив ID: [10, 15, 20]

      if (!ids || ids.length < 2) {
        return res.status(400).json({ error: "Нужно минимум 2 элемента для слияния" });
      }

      const mergeResult = await prisma.$transaction(async (tx) => {
        // 1. Получаем все позиции
        const items = await tx.requestItem.findMany({
          where: { id: { in: ids } },
          orderBy: { id: 'asc' } // Самый старый (первый) будет "выжившим"
        });

        if (items.length !== ids.length) {
            throw new Error("Некоторые позиции не найдены");
        }

        const target = items[0]; // В него будем сливать
        const sources = items.slice(1); // Эти будем удалять

        // 2. Считаем суммы
        let totalWeight = parseFloat(target.weight) || 0;
        let totalQuantity = target.quantity || 0;
        let totalSeats = target.seats || 0;
        let allPhotos = [...(target.photos || [])];

        for (const item of sources) {
          totalWeight += parseFloat(item.weight) || 0;
          totalQuantity += (item.quantity || 0);
          totalSeats += (item.seats || 0);
            
          // Сливаем фото
          if (item.photos && item.photos.length > 0) {
            allPhotos = [...allPhotos, ...item.photos];
          }
        }

        // Собираем все фото, которые переезжают
        const movingPhotos = sources.flatMap(s => s.photos || []);

        // 3. Обновляем целевую (target) позицию (сохраняем в переменную)
        const updatedTarget = await tx.requestItem.update({
          where: { id: target.id },
          data: {
            weight: totalWeight,
            quantity: totalQuantity,
            seats: totalSeats,
            photos: allPhotos,
            status: 'NEW'
          },
          // Желательно вернуть и свежую историю, чтобы фронт сразу ее отрендерил
          include: { 
            historyLog: {
              orderBy: { createdAt: 'desc' },
              take: 1
            } 
          }
        });

        // ==========================================
        // 🔥 ФОРМИРУЕМ ИСТОРИЮ ОБЪЕДИНЕНИЯ
        // ==========================================
        
        // 1. Получаем данные инициатора
        const { id: userId, role } = req.user;
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { firstName: true, lastName: true }
        });
        const actorName = user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : 'System';

        // 2. Собираем детальную информацию по всем влитым позициям
        const mergedItemsDetails = sources.map(s => ({
          id: s.id,
          rowNumber: s.rowNumber,
          invoiceName: s.invoiceName,
          weight: s.weight,
          quantity: s.quantity,
          seats: s.seats
        }));

        // 3. Формируем читабельный текстовый список для UI (content)
        const mergedDetailsText = sources.map(s => {
          const rowText = s.rowNumber ? `Стр. Excel: ${s.rowNumber}` : `ID: ${s.id}`;
          const nameText = s.invoiceName ? `«${s.invoiceName}»` : 'Без наименования';
          const statsText = `Вес: ${s.weight || 0}, Кол-во: ${s.quantity || 0}, Мест: ${s.seats || 0}`;
          
          return `- ${rowText} | ${nameText} | ${statsText}`;
        }).join('\n');

        const humanContent = `В эту позицию влиты данные:\n${mergedDetailsText}`;

        // 4. Записываем математику итогового изменения целевой позиции
        const changes = {
          weight: { old: target.weight, new: totalWeight },
          quantity: { old: target.quantity, new: totalQuantity },
          seats: { old: target.seats, new: totalSeats }
        };

        // 5. Создаем запись в историю через транзакцию (tx)
        await tx.requestItemHistory.create({
          data: {
            itemId: target.id,
            actor: role,
            actorName,
            type: 'DATA_UPDATE',
            title: '🔗 Слияние позиций',
            content: humanContent,
            payload: { 
              mergedItems: mergedItemsDetails, // Подробный массив слитых строк сохраняется в JSON
              changes 
            }
          }
        });

        // ОБНОВЛЕНИЕ КЭША
        if (movingPhotos.length > 0) {
          // Обновляем ссылки в ai_caches на target.id
          CacheService.updateCacheSource(movingPhotos, target.id).catch(console.error);
        }


        // 4. Удаляем остальные (sources)
        await tx.requestItem.deleteMany({
          where: { id: { in: sources.map(i => i.id) } }
        });

        return {
          updatedTarget,
          deletedIds: sources.map(s => s.id),
          requestId: target.requestId
        };

      });

      // =========================================================
      // 🔥 4. ОПОВЕЩАЕМ ВСЕХ ЧЕРЕЗ WEBSOCKET
      // =========================================================
      try {
        const io = getIO();
        
        io.to('workspace').to(`request-${mergeResult.requestId}`).emit('item:merged', {
          targetId: mergeResult.updatedTarget.id,
          updatedTarget: mergeResult.updatedTarget, // Полные новые данные выжившей позиции
          deletedIds: mergeResult.deletedIds        // Массив ID, которые нужно вырезать из UI
        });
      } catch (wsError) {
        console.error("Ошибка при отправке сокета item:merged:", wsError);
      }

      res.json({ success: true });
    } catch (e) {
      console.error("Merge error:", e);
      res.status(500).json({ error: e.message });
    }
  }

  // =====================================================================
  // 5. CRUD ОДНОЙ ПОЗИЦИИ (Update / Delete)
  // =====================================================================
  
  // Ручное обновление позиции
  async update(req, res) {
    try {
      const { id } = req.params;
      const payload = req.body;
      const { id: userId, role } = req.user;
      const itemIdNum = parseInt(id, 10);

      // 1. Получаем старое состояние позиции для сравнения
      const oldItem = await prisma.requestItem.findUnique({
        where: { id: itemIdNum }
      });

      if (!oldItem) return res.status(404).json({ error: "Позиция не найдена" });

      // 2. Получаем имя пользователя (кто меняет)
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { firstName: true, lastName: true }
      });
      const actorName = user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : 'System';

      // 3. Вычисляем изменения полей (Diffing)
      const changes = {};
      const fieldsToTrack = [
        'tnvedCode', 'additionalCode', 'productName', 'weight',
        'description31', 'invoiceName', 'invoiceOriginalName',
        'ccNumber', 'dcNumber', 'manufacturer', 'trademark',
        'article', 'model', 'netWeightPerPiece', 'productId', 'photos'
      ];

      fieldsToTrack.forEach(field => {
        if (payload[field] !== undefined) {
          // Приводим к строке, чтобы избежать ложных срабатываний между null, "" и 0
          const oldVal = String(oldItem[field] ?? '');
          const newVal = String(payload[field] ?? '');

          if (oldVal !== newVal) {
            changes[field] = { old: oldItem[field], new: payload[field] };
          }
        }
      });

      const isStatusChanged = payload.status && payload.status !== oldItem.status;
      const hasDataChanges = Object.keys(changes).length > 0;

      const dateFields = ['ccDateFrom', 'ccDateTo', 'dcDateFrom', 'dcDateTo'];
      dateFields.forEach(field => {
        if (payload[field] === '') {
          // Если пришла пустая строка, превращаем в null
          payload[field] = null; 
        } else if (payload[field]) {
          const parsedDate = new Date(payload[field]);
          if (!isNaN(parsedDate.getTime())) {
            payload[field] = parsedDate.toISOString(); 
          } else {
            payload[field] = null; // Если дата совсем кривая (например "неизвестно")
          }
        }
      });

      // =========================================================
      // 🔥 СОБИРАЕМ ЧИСТЫЙ ОБЪЕКТ ДЛЯ БАЗЫ (Sanitization)
      // =========================================================
      const safeData = {
        status: payload.status,
        isCombined: payload.isCombined,
        productName: payload.productName,
        originalName: payload.originalName,
        invoiceName: payload.invoiceName,
        invoiceOriginalName: payload.invoiceOriginalName,
        weight: payload.weight,
        quantity: payload.quantity,
        seats: payload.seats,
        tnvedCode: payload.tnvedCode,
        description31: payload.description31?.toUpperCase(), // Пример трансформации (если нужно)
        manufacturer: payload.manufacturer?.toUpperCase(),
        trademark: payload.trademark?.toUpperCase(),
        model: payload.model?.toUpperCase(),
        article: payload.article?.toUpperCase(),
        additionalCode: payload.additionalCode,
        marking: payload.marking?.toUpperCase(),
        netWeightPerPiece: payload.netWeightPerPiece,
        ccNumber: payload.ccNumber,
        ccDateFrom: payload.ccDateFrom,
        ccDateTo: payload.ccDateTo,
        dcNumber: payload.dcNumber,
        dcDateFrom: payload.dcDateFrom,
        dcDateTo: payload.dcDateTo,
        updatedAt: payload.updatedAt,
        photos: payload.photos
      };

      // Удаляем undefined ключи (на случай, если фронт их вообще не прислал)
      Object.keys(safeData).forEach(key => {
        if (safeData[key] === undefined) {
          delete safeData[key];
        }
      });

      // 🔥 1. ПРАВИЛЬНАЯ ПРИВЯЗКА К БАЗЕ ТОВАРОВ
      if (payload.productId !== undefined) {
        if (payload.productId === null) {
          safeData.product = { disconnect: true };
        } else {
          safeData.product = { connect: { id: parseInt(payload.productId, 10) } };
        }
      }

      // 🔥 2. ПРАВИЛЬНАЯ ПРИВЯЗКА МЕНЕДЖЕРА
      if (payload.status === 'VERIFIED') {
        // Автоматическая привязка: если статус меняется на VERIFIED, менеджером становится тот, кто нажал кнопку
        safeData.manager = { connect: { id: userId } };
      } else if (payload.managerId !== undefined) {
        // Ручное управление (если статус не меняется на VERIFIED, но пришел payload)
        if (payload.managerId === null) {
          safeData.manager = { disconnect: true };
        } else {
          safeData.manager = { connect: { id: parseInt(payload.managerId, 10) } };
        }
      }

      // 🔥 3. ПРАВИЛЬНАЯ ПРИВЯЗКА ДЕКЛАРАНТА (Worker)
      if (payload.status === 'REVIEWED') {
        // Автоматическая привязка: если статус меняется на REVIEWED, декларантом становится тот, кто нажал кнопку
        safeData.worker = { connect: { id: userId } };
      } else if (payload.workerId !== undefined) {
        // Ручное управление (если статус не меняется на REVIEWED, но пришел payload)
        if (payload.workerId === null) {
          safeData.worker = { disconnect: true };
        } else {
          safeData.worker = { connect: { id: parseInt(payload.workerId, 10) } };
        }
      }
      
      // 4. Формируем ТРАНЗАКЦИЮ
      const transactionQueries = [];
      let combineHistoryQuery = null;
      
      // 🔥 НОВЫЙ БЛОК: Красивая запись объединения/разъединения
      if (payload.isCombined !== undefined && oldItem.isCombined !== payload.isCombined) {
        
        const isNowCombined = payload.isCombined;
        
        combineHistoryQuery = prisma.requestItemHistory.create({
            data: {
              itemId: itemIdNum,
              actor: role,
              actorName,
              type: 'STATUS_CHANGE', // Можно использовать этот тип для красивой иконки, или DATA_UPDATE
              title: isNowCombined ? '📦 Объединение' : '✂️ Разъединение',
              content: isNowCombined 
                ? 'Позиция помечена как объединенная' 
                : 'Позиция помечена как отдельная (разъединенная)',
              // Мы не передаем объект changes, поэтому на фронте не будет уродливых стрелочек (old -> new)
              payload: { action: 'combine_toggled' }
            }
          });
      }

      // А. Обновление самой позиции
      transactionQueries.push(
        prisma.requestItem.update({
          where: { id: itemIdNum },
          data: safeData
        })
      );

      if (combineHistoryQuery) transactionQueries.push(combineHistoryQuery);

      // Б. Запись в историю: Изменение данных
      if (hasDataChanges) {
        
        // 1. Словарь для перевода технических ключей в человеческие названия
        const fieldLabels = {
          tnvedCode: 'Код ТН ВЭД',
          additionalCode: 'Доп. код (РБ)',
          invoiceName: 'Наименование из инвойса',
          invoiceOriginalName: 'Оригинальное наименование из инвойса',
          weight: 'Вес', 
          productName: 'Наименование (RU)',
          originalName: 'Оригинальное наименование',
          description31: 'Описание (Гр. 31)',
          manufacturer: 'Производитель',
          trademark: 'Торговая марка',
          model: 'Модель',
          article: 'Артикул',
          marking: 'Маркировка',
          netWeightPerPiece: 'Вес 1 шт (Нетто)',
          ccNumber: '№ Сертификата',
          ccDateFrom: 'Дата СС (от)',
          ccDateTo: 'Дата СС (до)',
          dcNumber: '№ Декларации',
          dcDateFrom: 'Дата ДС (от)',
          dcDateTo: 'Дата ДС (до)',
          productId: 'Связь с базой (ID)',
          isCombined: 'Объединение',
          photos: 'Фотографии'
        };

        // 2. Собираем красивые названия измененных полей в одну строку
        const updatedFieldNames = Object.keys(changes)
          .map(key => fieldLabels[key] || key) // Если нет в словаре, выведет как есть
          .join(', ');

        const humanContent = `Изменены поля: ${updatedFieldNames}`;

        transactionQueries.push(
          prisma.requestItemHistory.create({
            data: {
              itemId: itemIdNum,
              actor: role,
              actorName,
              type: 'DATA_UPDATE',
              title: 'Редактирование данных',
              content: humanContent,  // 🔥 Записываем человеческий текст ("Изменены поля: Код ТН ВЭД...")
              payload: { changes }    // 🔥 А детальные данные (old/new) остаются для UI
            }
          })
        );
      }

      // В. Запись в историю: Смена статуса
      if (isStatusChanged) {
        transactionQueries.push(
          prisma.requestItemHistory.create({
            data: {
              itemId: itemIdNum,
              actor: role,
              actorName,
              type: 'STATUS_CHANGE',
              title: 'Изменение статуса',
              content: `Статус изменен: ${oldItem.status} ➔ ${payload.status}`,
              payload: { oldStatus: oldItem.status, newStatus: payload.status }
            }
          })
        );
      }

      transactionQueries.push(
        prisma.request.update({
          where: { id: oldItem.requestId },
          data: {comment: `обновление позиции ${itemIdNum}`}
        })
      );

      // 5. Выполняем транзакцию разом
      const transactionResult = await prisma.$transaction(transactionQueries).then(results => ({
        updatedItem: results[0],
        historyEntries: results.slice(1, -1)
      }));

      const { updatedItem, historyEntries: newHistoryEntries } = transactionResult;

      // --- ШАГ 2: Уведомляем фронтенд ---
      const io = getIO();
        
      const eventData = {
        itemId: itemIdNum,
        updatedFields: updatedItem,
        historyEntries: newHistoryEntries
      };

      // Шлем всем, кто в потоке задач, и тем, кто внутри конкретной заявки
      emitItemUpdated(io, ['workspace', `request-${oldItem.requestId}`], eventData);

      // ====================================================================
      // 🔥 ШАГ 3: ФОНОВАЯ ОБРАБОТКА (Справочник + Обучение ИИ)
      // ====================================================================
      if (
        isStatusChanged && 
        payload.status === 'VERIFIED' && 
        ['MANAGER', 'ADMIN'].includes(role) &&
        updatedItem.tnvedCode
      ) {
        // Просто запускаем ракету и забываем
        verifiedLearningService.handleVerifiedItem(updatedItem).catch(err =>
          console.error('Background Verification Task Error:', err)
        );
      }

      // --- ЛОГИКА ГЕЙМИФИКАЦИИ ---
      let isFirstHero = false;

      // Проверяем на "героя" только если:
      // 1. Статус действительно изменился
      // 2. Позиция перешла в статус, который считается завершенным для текущего этапа
      if (isStatusChanged && ['REVIEWED', 'VERIFIED', 'PROBLEM'].includes(payload.status)) {
        // Запускаем в фоне (await), чтобы отдать результат на клиент
        isFirstHero = await checkFirstHeroStatus(user.id, user.role);
      }

      // Отправляем ответ на фронтенд, подмешав наш флаг!
      res.json({
        ...updatedItem,   // Возвращаем все данные позиции как обычно
        isFirstHero       // И добавляем секретный флаг 🏆
      });

    } catch (error) {
      console.error("UpdateItem Error:", error);
      res.status(500).json({ error: error.message });
    }
  }

  // Удаление одной позиции
  async delete(req, res) {
      try {
          await prisma.requestItem.delete({ where: { id: parseInt(req.params.id) } });
          res.json({ success: true });
      } catch (e) {
          res.status(500).json({ error: e.message });
      }
  }

  // Добавление фото к позиции
  async uploadPhoto(req, res) {
    try {
      const { id } = req.params;
            
      if (!req.file) {
        return res.status(400).json({ error: 'Файл не загружен' });
      }

      // 1. Формируем публичную ссылку (Умный рубильник)
      let photoUrl = null;
      if (process.env.STORAGE_PROVIDER === 'minio') {
          // Наш MinioStorage уже заботливо положил сюда готовый путь (вида /czh-uploads/...)
          photoUrl = req.file.path; 
      } else {
          // Локальный режим
          photoUrl = `/uploads/requests/images/${req.file.filename}`;
      }

      // 2. Обновляем БД (добавляем фото в массив)
      const updatedItem = await prisma.requestItem.update({
        where: { id: parseInt(id) },
        data: {
          photos: {
            push: photoUrl 
          }
        },
        select: { id: true, photos: true }
      });

      // 3. Возвращаем URL
      return res.json({ 
        success: true, 
        url: photoUrl,
        photos: updatedItem.photos
      });

    } catch (e) {
      console.error(e);
      // 🔥 ЕСЛИ ОШИБКА БД: Удаляем загруженный файл, чтобы не мусорить
      if (req.file) {
        if (process.env.STORAGE_PROVIDER === 'minio') {
           // В MinioStorage req.file.filename содержит имя объекта внутри корзины
           minioClient.removeObject(BUCKET_NAME, req.file.filename, () => {
             console.log(`[MinIO] Откат: файл ${req.file.filename} удален`);
           });
        } else {
           fs.unlink(req.file.path, () => {
             console.log(`[Local Disk] Откат: файл ${req.file.path} удален`);
           });
        }
      }
      return res.status(500).json({ error: 'Ошибка при сохранении фото' });
    }
  }

  // Удаление фото из позиции
  async deletePhoto(req, res) {
    try {
      const { id } = req.params;
      const { photoUrl } = req.body;

      if (!photoUrl) {
        return res.status(400).json({ error: 'Не указан URL фото' });
      }

      // 1. Получаем текущий список фото
      const item = await prisma.requestItem.findUnique({
        where: { id: parseInt(id) },
        select: { photos: true }
      });

      if (!item) {
        return res.status(404).json({ error: 'Позиция не найдена' });
      }

      // 2. Фильтруем массив (удаляем искомый URL)
      const newPhotos = item.photos.filter(p => p !== photoUrl);

      // 3. Обновляем БД
      await prisma.requestItem.update({
        where: { id: parseInt(id) },
        data: {
          photos: newPhotos 
        }
      });

      // 4. 🔥 ФИЗИЧЕСКОЕ УДАЛЕНИЕ ФАЙЛА (Умный рубильник)
      try {
        const isMinio = process.env.STORAGE_PROVIDER === 'minio';

        if (isMinio && photoUrl.includes(`/${BUCKET_NAME}/`)) {
          // Облачное удаление
          const objectName = photoUrl.split(`/${BUCKET_NAME}/`)[1];
          await minioClient.removeObject(BUCKET_NAME, objectName);
          console.log(`[MinIO] Файл успешно удален: ${objectName}`);
        } else {
          // Локальное удаление
          const projectRoot = process.cwd();
          // Убираем начальный слеш, чтобы path.resolve работал корректно
          const cleanPath = photoUrl.replace(/^\/?/, ''); 
          
          let filePath = path.resolve(projectRoot, cleanPath);
          
          // Фолбэк, если структура папок хитрая
          if (!fs.existsSync(filePath)) {
             filePath = path.resolve(projectRoot, 'uploads', path.basename(cleanPath));
          }
                  
          if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
            console.log(`[Local Disk] Файл успешно удален: ${filePath}`);
          } else {
            console.warn(`[Local Disk] Файл не найден для удаления: ${filePath}`);
          }
        }
      } catch (err) {
        console.error("Ошибка физического удаления файла:", err.message);
        // Не останавливаем ответ, ссылка из БД уже удалена
      }

      return res.json({ success: true });

    } catch (e) {
      console.error(e);
      return res.status(500).json({ error: 'Ошибка удаления фото' });
    }
  }

  // Отдельный метод для добавления комментария
  async addComment(req, res) {
    try {
      const { id } = req.params; // Это itemId
      const { text } = req.body;
      const { id: userId, role } = req.user;

      if (!text || !text.trim()) {
        return res.status(400).json({ error: "Пустой комментарий" });
      }

      const itemIdInt = parseInt(id);

      // 1. 🔥 ИСПРАВЛЕНИЕ: Сначала находим сам Item, чтобы узнать requestId
      const item = await prisma.requestItem.findUnique({
        where: { id: itemIdInt },
        select: { id: true, requestId: true } // Нам нужны только ID
      });

      if (!item) {
        return res.status(404).json({ error: "Позиция не найдена" });
      }

      // 2. Достаем имя пользователя (Actor Name)
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { firstName: true, lastName: true }
      });

      const actorName = user 
        ? `${user.firstName || ''} ${user.lastName || ''}`.trim() 
        : 'Unknown User';

      // 3. Создаем запись в истории
      const entry = await prisma.requestItemHistory.create({
        data: {
          itemId: itemIdInt,
          actor: role,          // 'MANAGER', 'ADMIN' и т.д.
          actorName: actorName, 
          type: 'COMMENT',      // Тип события
          title: 'Комментарий',
          content: text,
          payload: null,
          // Prisma сама проставит createdAt, если в схеме стоит @default(now())
        }
      });

      // 4. 🔥 SOCKET: Уведомляем всех
      const io = getIO();
      
      // Формируем payload ТОЧНО ТАК, как ждет фронтенд:
      // handleCommentAdded = ({ itemId, comment }) => ...
      const eventPayload = {
        itemId: itemIdInt,
        comment: entry
      };

      // А. Тем, кто сидит внутри конкретной заявки
      io.to(`request-${item.requestId}`).emit('item:comment_added', eventPayload);

      // Б. Тем, кто сидит в Потоке Задач (Workspace)
      // Раньше ты слал в listRoom, но теперь у нас есть workspace для задач
      io.to('workspace').emit('item:comment_added', eventPayload);

      res.json(entry);

    } catch (e) {
      console.error("AddComment Error:", e);
      res.status(500).json({ error: e.message });
    }
  }

}

  // =====================================================================
  // Вспомогательные методы для обучения
  // =====================================================================
  //Метод 1: Добавление нового товара в Справочник (Базу)
  async function createProductReference(item) {
    try {
      console.log(`[Product DB] Создание нового эталонного товара на основе позиции ID ${item.id}...`);
        
      const newProduct = await prisma.productReference.create({
        data: {
          // Маппинг полей из RequestItem в ProductReference
          chineseName: item.invoiceOriginalName || item.originalName || null,
          name: item.productName || null,
          tnvedCode: item.tnvedCode || null,
          additionalCode: item.additionalCode || null,
          article: item.article || null,
          model: item.model || null,
          description31: item.description31 || null,
          marking: item.marking || null,
          trademark: item.trademark || null,
          manufacturer: item.manufacturer || null,
          ccNumber: item.ccNumber || null,
          ccDateFrom: item.ccDateFrom || null,
          ccDateTo: item.ccDateTo || null,
          dcNumber: item.dcNumber || null,
          dcDateFrom: item.dcDateFrom || null,
          dcDateTo: item.dcDateTo || null,
          weightPerPiece: item.netWeightPerPiece || null, 
        }
      });

      console.log(`✅ [Product DB] Успешно создан новый товар ID ${newProduct.id}`);
      return newProduct.id;

    } catch (e) {
      console.error(`❌ [Product DB] Ошибка создания товара:`, e.message);
      return null; // Возвращаем null при ошибке, чтобы основной процесс не упал
    }
  }

  // Устаревший внутренний путь оставлен для совместимости: выбранный эталон неизменяем.
  async function updateMissingProductFields(productId) {
    try {
      const existingProduct = await prisma.productReference.findUnique({
        where: { id: productId }
      });

      if (!existingProduct) {
        console.warn(`⚠️ [Product DB] Товар ID ${productId} не найден.`);
        return;
      }
      console.log(`[Product DB] Товар ID ${productId} выбран как неизменяемый эталон.`);
    } catch (e) {
      console.error(`❌ [Product DB] Ошибка проверки эталона ID ${productId}:`, e.message);
    }
  }

  // Метод 3: Оркестратор
  async function handleVerifiedItem(item) {
    let finalProductId = item.productId;

    // 1. БЫСТРЫЙ ЭТАП (БД): Создаем или дополняем
    if (!finalProductId) {
      // Ветки НЕТ ID -> Создаем новый
      finalProductId = await createProductReference(item);
    } else {
      // Ветка ЕСТЬ ID -> Обогащаем существующий недостающими данными
      await updateMissingProductFields(finalProductId, item);
    }

    // Если товар успешно создан или уже существовал, фиксируем статус в заявке
    if (finalProductId) {
      await prisma.requestItem.update({
        where: { id: item.id },
        data: {
          productId: finalProductId, // Если был, перезапишет тем же самым, если не было — добавит
          status: 'VERIFIED'
        }
      });
    } else {
      // Если по какой-то причине ID так и не появился (ошибка БД), прерываем процесс
      return null;
    }

    // 2. МЕДЛЕННЫЙ ЭТАП (ИИ и Картинки): Отправляем в фон!
    const context = `${item.productName || ''} ${item.description31 || ''} ${item.invoiceName || ''}`.trim();

    if (item.photos && item.photos.length > 0) {
      console.log(`🧠 [Learning] Отправляем картинки в фон для товара #${finalProductId}`);
      CacheService.linkImagesToProduct(item.photos, finalProductId, context)
        .then(() => console.log(`✅ [Learning] Картинки для #${finalProductId} успешно привязаны и векторизованы.`))
        .catch((e) => console.error(`❌ [Learning] Ошибка привязки картинок:`, e));
    }

    // 3. Создаём HISTORY-запись в tnved_embeddings для текстового поиска
    if (item.tnvedCode && context) {
      (async () => {
        try {
          const vector = await vectorService.getEmbedding(context);
          if (vector && vector.length === 1536) {
            await prisma.$executeRaw`
              INSERT INTO "tnved_embeddings" ("code", "description", "source", "embedding", "productReferenceId")
              VALUES (${item.tnvedCode}, ${context}, 'HISTORY', ${JSON.stringify(vector)}::vector, ${finalProductId})
            `;
            console.log(`✅ [Learning] HISTORY-вектор сохранён для ТН ВЭД ${item.tnvedCode}`);
          }
        } catch (e) {
          if (!e.message?.includes('unique')) {
            console.error(`❌ [Learning] Ошибка сохранения HISTORY:`, e.message);
          }
        }
      })();
    }

    return finalProductId;
  }

  // Вспомогательный метод в классе контроллера
  async function checkFirstHeroStatus(userId, role) {
    try {
      // 1. Определяем "незаконченные" статусы (те, что требуют работы)
      const pendingStatuses = ['NEW', 'AI_PROCESSED', 'AI_LINKED', 'DOUBTFUL'];
      
      // Формируем условие: ищем позиции, которые висят на этом пользователе
      const whereClause = {
        status: { in: pendingStatuses },
      };

      // Учитываем роль (декларант или менеджер)
      if (role === 'WORKER') {
        whereClause.workerId = userId;
      } else {
        // Если менеджер ведет свои заявки, проверяем по managerId
        whereClause.managerId = userId; 
      }

      // Считаем, сколько позиций осталось
      const pendingCount = await prisma.requestItem.count({
        where: whereClause
      });

      // Если работа еще есть — он пока не герой
      if (pendingCount > 0) {
        return false;
      }

      // ==========================================
      // 2. РАБОТА ВЫПОЛНЕНА! Проверяем, первый ли он сегодня.
      // ==========================================
      // Получаем начало сегодняшнего дня
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);

      // 💡 ТУТ В БУДУЩЕМ БУДЕТ ПРОВЕРКА БАЗЫ ДАННЫХ
      // Например, можно создать таблицу `DailyHero`:
      /*
      const existingHero = await prisma.dailyHero.findFirst({
        where: { date: { gte: startOfDay } }
      });

      if (existingHero) return false; // Упс, кто-то успел раньше

      // Записываем победителя в базу!
      await prisma.dailyHero.create({ data: { userId, date: new Date() } });
      */

      // Пока базы нет, просто возвращаем true, 
      // как только человек добил свой список до нуля.
      return true; 

    } catch (error) {
      console.error("Ошибка при проверке статуса героя:", error);
      return false; // В случае ошибки тихо возвращаем false, чтобы не сломать основной процесс
    }
  };

module.exports = new ItemController();
