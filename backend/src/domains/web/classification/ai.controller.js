// src/modules/ai/ai.controller.js
const prisma = require('../../../platform/database/prisma');
const AiFactory = require('../../../platform/ai/ai.factory');
const RequestProcessor = require('./ai.request.processor');
const { getIO } = require('../../../platform/http/realtime-gateway');
const { getAiConfig } = require('./user-ai-config.service');
const { assertRequestAccess, assertItemAccess } = require('../requests/request-access.service');
const {
  REQUEST_STATUS,
  ITEM_STATUS,
  AI_RETRYABLE_ITEM_STATUSES
} = require('../requests/workflow.constants');
const { emitItemUpdated } = require('../requests/item-events');
const { buildBatchCompletion } = require('./ai-batch.contract');

class AiController {
  _createStepLogger(context) {
    return () => {};
  }

  //===========================================================
  // 1. Единичная классификация
  classifyItem = async (req, res) => {
    try {
      const { itemId } = req.params;
      const logStep = this._createStepLogger({
        route: 'GET /api/ai/itemai/:itemId',
        itemId: Number(itemId),
        userId: req.user?.id || null
      });
      logStep('start', 'Старт classifyItem');

      // Получаем товар из БД
      logStep('db-item-start', 'Чтение позиции из БД');
      const item = await prisma.requestItem.findUnique({
        where: { id: parseInt(itemId) }
      });
      logStep('db-item-done', 'Чтение позиции завершено', {
        found: !!item,
        requestId: item?.requestId || null
      });

      if (!item) {
        logStep('not-found', 'Позиция не найдена');
        return res.status(404).json({ error: 'Товар не найден' });
      }

      // Проверяем, есть ли данные для анализа
      if (!item.invoiceName && !item.invoiceOriginalName) {
        logStep('validation-failed', 'Нет данных для анализа');
        return res.status(400).json({ error: 'У товара нет наименования для классификации' });
      }

      this._process([item]);
      logStep('pipeline-dispatched', 'Классификация позиции отправлена в обработку');

      return res.json({ success: true });

    } catch (e) {
      console.error("AI Classify Error:", e);
      res.status(500).json({ error: 'Ошибка классификации: ' + e.message });
    }
  };

  // 2. Обработка позиций в заявке
  classifyRequest = async (req, res) => {
    // POST /api/ai/requestai/:id
    const { requestId } = req.params;

    // 2. Парсим в число
    const parsedRequestId = parseInt(requestId);

    // Хорошим тоном будет проверить, что это число
    if (isNaN(parsedRequestId)) {
        return res.status(400).json({ error: 'Некорректный ID заявки' });
    }
    
    try {
      const items = await prisma.requestItem.findMany({
        where: { 
          requestId: parsedRequestId, // Передаем валидное число
          status: 'NEW',
          isCombined: false
        }
      });
    
      if (items.length === 0) {
        return res.json({ message: "Нет позиций для анализа" });
      }
      
      // 2. Запускаем процесс в фоне (или ждем, если товаров мало)
      res.json({ message: `Запущен анализ ${items.length} позиций. Следите за статусами.` });
      
      // --- ФОНОВАЯ ОБРАБОТКА ---
      // Не используем await, чтобы не держать соединение с клиентом вечно (если нет вебсокетов)
      this._processQueue(items);
    
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.status(500).json({ error: e.message });
    }
  };
  //===========================================================

  //===========================================================
  // Обработка всей заявки ---
  //===========================================================
  // 1. AiController: Точка входа
  handleRequestClassification = async (req, res) => {
    const { useMock } = req.body;
    const io = getIO();
    const requestId = Number(req.params.requestId);
    let previousRequestStatus = null;
    const logStep = this._createStepLogger({
      route: 'POST /api/ai/requests/:requestId/classify',
      requestId,
      userId: req.user?.id || null,
      mode: useMock ? 'MOCK' : 'REAL'
    });
    
    // Комната детальной страницы
    const detailRoom = `request-${requestId}`;
    const listRoom = 'request-list';

    try {
      logStep('start', 'Старт handleRequestClassification');

      if (!Number.isInteger(requestId) || requestId <= 0) {
        return res.status(400).json({ success: false, message: 'Некорректный ID заявки' });
      }

      const request = await assertRequestAccess(req.user, requestId);
      previousRequestStatus = request.status;
      if (request.status === REQUEST_STATUS.AI_PROCESSING) {
        return res.status(409).json({ success: false, message: 'Заявка уже обрабатывается' });
      }

      // 2. СОБИРАЕМ СТАТИСТИКУ
      logStep('stats-query-start', 'Сбор статистики по заявке');
      const itemsToProcess = await prisma.requestItem.findMany({
        where: {
          requestId,
          status: { in: AI_RETRYABLE_ITEM_STATUSES },
          isCombined: false
        }
      });
      const totalItemsCount = itemsToProcess.length;
      logStep('stats-query-done', 'Статистика по заявке собрана', {
        totalItemsCount,
        itemsToProcess: itemsToProcess.length
      });

      if (itemsToProcess.length === 0) {
        return res.json({
          success: true,
          message: 'Нет новых или ошибочных позиций.',
          launchedItems: 0
        });
      }

      const lockResult = await prisma.request.updateMany({
        where: { id: requestId, status: { not: REQUEST_STATUS.AI_PROCESSING } },
        data: { status: REQUEST_STATUS.AI_PROCESSING }
      });
      if (lockResult.count === 0) {
        return res.status(409).json({ success: false, message: 'Заявка уже обрабатывается' });
      }

      // =================================================================
      // 1. УВЕДОМЛЕНИЕ О СТАРТЕ
      // =================================================================
      
      // А) Для ДЕТАЛЬНОЙ страницы (как было)
      io.to(detailRoom).emit('ai:process_start', { 
        total: totalItemsCount,
        inWork: itemsToProcess.length 
      });

      // Б) Для СПИСКА ЗАЯВОК. Шлем ID заявки, чтобы фронт знал, в какой строке включить прогресс
      io.to(listRoom).emit('ai:process_start', { 
        requestId: requestId,
        total: totalItemsCount,
        status: REQUEST_STATUS.AI_PROCESSING
      });

      // 4. ЗАПУСКАЕМ ПРОЦЕСС
      {
        // Уведомляем о блокировке (опционально, список это уже понял по process_start)
        io.emit('request_locked', { id: requestId });

        // Запускаем фоновую обработку
        RequestProcessor.processBatch(itemsToProcess, req.user.id, useMock)
          .then(async (summary) => {
            try {
              console.log(`🏁 [Controller] Пакетная обработка завершена. Обновляем статус БД...`);

              // 1. СНАЧАЛА МЕНЯЕМ СТАТУС В БАЗЕ (Обязательно await!)
              await prisma.request.update({ 
                where: { id: requestId }, 
                data: { status: REQUEST_STATUS.AI_PROCESSED }
              });
              
              console.log(`✅ [Controller] Статус заявки #${requestId} обновлен на AI_PROCESSED`);

              // 2. И ТОЛЬКО ПОТОМ УВЕДОМЛЯЕМ ФРОНТ (Socket)
              
              io.to(listRoom).to(detailRoom).emit(
                'ai:process_complete',
                buildBatchCompletion(requestId, summary)
              );
              

            } catch (dbError) {
              console.error("❌ Ошибка при обновлении статуса заявки:", dbError);
              io.to(detailRoom).emit('ai:error', { message: 'Ошибка сохранения статуса' });
            }
          })
          .catch(async err => {
            logStep('batch-error', 'Ошибка пакетной обработки', {
              message: err.message
            });
            console.error("Batch Error:", err);
            const failedUpdate = await prisma.requestItem.updateMany({
              where: { requestId, status: ITEM_STATUS.AI_PROCESSING },
              data: { status: ITEM_STATUS.AI_ERROR }
            });
            await prisma.request.update({
              where: { id: requestId },
              data: { status: REQUEST_STATUS.AI_PROCESSED }
            });
            io.to(listRoom).to(detailRoom).emit('ai:process_complete', buildBatchCompletion(requestId, {
              total: totalItemsCount,
              processedCount: Math.max(0, totalItemsCount - failedUpdate.count),
              failedCount: failedUpdate.count
            }, err.message));
          });

      }

      logStep('response-sent', 'Ответ клиенту отправлен', {
        launchedItems: itemsToProcess.length
      });
      res.status(202).json({
        success: true,
        message: `Запущено ${itemsToProcess.length} позиций`,
        launchedItems: itemsToProcess.length
      });

    } catch (e) {
      logStep('error', 'Ошибка старта классификации заявки', {
        message: e.message
      });
      console.error(e);
      if (previousRequestStatus) {
        await prisma.request.update({
          where: { id: requestId },
          data: { status: previousRequestStatus }
        }).catch(() => {});
      }
      res.status(e.statusCode || 500).json({ success: false, message: e.message });
      io.to(detailRoom).emit('ai:error', { message: e.message });
      io.to(listRoom).emit('ai:error', { requestId, message: e.message });
    }
  }

  //===========================================================
  // Запуск умной обработки одной позиции
  //===========================================================
  handleSingleItemClassification = async (req, res) => {
    try {
      const itemId = parseInt(req.params.itemId);
      const logStep = this._createStepLogger({
        route: 'POST /api/ai/items/:itemId/classify',
        itemId,
        userId: req.user?.id || null
      });
      logStep('start', 'Старт handleSingleItemClassification');

      if (!Number.isInteger(itemId) || itemId <= 0) {
        return res.status(400).json({ error: 'Некорректный ID позиции' });
      }
        
      logStep('db-item-start', 'Чтение позиции из БД');
      const item = await assertItemAccess(req.user, itemId);
      logStep('db-item-done', 'Чтение позиции завершено', {
        found: !!item,
        requestId: item?.requestId || null
      });

      if (item.isCombined) {
        return res.status(409).json({ error: 'Сначала разделите сборную позицию' });
      }
      if ([ITEM_STATUS.AI_PROCESSING, ITEM_STATUS.VERIFIED].includes(item.status)) {
        return res.status(409).json({ error: 'Позицию нельзя классифицировать в текущем статусе' });
      }

      const updatedItem = await prisma.requestItem.update({
        where: { id: itemId },
        data: { status: ITEM_STATUS.AI_PROCESSING }
      });

      emitItemUpdated(getIO(), [`request-${item.requestId}`, 'workspace'], {
        itemId,
        updatedFields: { status: ITEM_STATUS.AI_PROCESSING }
      });

      RequestProcessor.processSingle(updatedItem, req.user.id, false).catch(err =>
        console.error(`[Background Classification] Error for ID ${item.id}:`, err)
      );
      logStep('pipeline-dispatched', 'Single-item classification отправлена в фон');

      return res.status(202).json({
        success: true,
        itemId,
        status: ITEM_STATUS.AI_PROCESSING
      });

    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  }

  //===========================================================
  // Анализ текста сертификата и получение структурированных данных
  //===========================================================
  analyzeCertificate = async (req, res) => {
    try {
      const { fullRawContent, context } = req.body;
      const { user } = req; 

      // 1. Загружаем конфиг (CLASSIFICATION)
      const textConfig = await getAiConfig(user.id, 'CLASSIFICATION');
      const textProvider = AiFactory.createFromConfig(textConfig);

      // 2. Формируем системные инструкции (Логика извлечения)
      const systemPrompt = `
        Ты — профессиональный дата-инженер и таможенный декларант в сфере ВЭД. Твоя задача: преобразовать неструктурированный текст приложения к сертификату (декларации) в чистый массив объектов JSON.

        КОНТЕКСТ ДОКУМЕНТОВ:
        Тексты описывают группы однородной продукции (например: мебель, столовые приборы, одежда, игрушки, автозапчасти, электроника, крепеж и т.п.). 

        ПРАВИЛА ИЗВЛЕЧЕНИЯ:
        1. "productName": Извлекай конкретное наименование товарной группы (например, "бампер", "футболка", "стол обеденный", "овощечистка"). 
        🚨 КРИТИЧЕСКИ ВАЖНО: Текст часто строится по принципу "Обобщающая группа (описание материалов): товар 1, товар 2, товар 3". 
        Твоя задача — РАЗДЕЛИТЬ этот список! Каждый конкретный товар должен стать ОТДЕЛЬНЫМ объектом JSON. 
        Игнорируй "воду" (длинные описания составов, возрастных ограничений, материалов вроде "из полимерных материалов", "для детей старше 3 лет"), оставляй только четкую суть предмета.
        В документах часто встречаются блоки-приложения, которые содержат ТОЛЬКО артикулы, модели или бюрократические фразы (например, "полное наименование продукции согласно приложению", "Сведения обеспечивающие идентификацию"). 
        Если в тексте НЕТ конкретного физического наименования товара (и его нельзя уверенно взять из КОНТЕКСТА) — ИГНОРИРУЙ этот блок! Не пытайся угадать название. Просто верни пустой массив []. Не создавай объекты с productName типа "согласно приложению" или пустым "".

        2. "brand": Ищи текст после слов "торговая марка", "товарный знак" или "бренд". Если в самом абзаце бренда нет — возьми его из переданного "КОНТЕКСТА". Продублируй бренд во все созданные объекты этой группы.

        3. "marking": Ищи текст строго после слов "с маркировкой", "маркировка" или "артикулы маркировки". Дублируй маркировку для всех товаров из группы, если ты их разделил. Не путай с брендом.

        4. "articles": Артикулы обычно идут перечислением (цифры, латинские буквы, коды) после названия продукции. Группируй артикулы строго к тому "productName", к которому они относятся.

        5. "models": Модели могут быть указаны после слов "модель", "модели", "тип", "серия". Они также относятся к конкретному товару.

        6. "originalString": Сохраняй исходный фрагмент текста, чтобы можно было проверить правильность извлечения.

        ИНСТРУКЦИЯ ПО ФОРМАТУ:
        Верни СТРОГО валидный JSON в виде массива объектов.
        Концетрируйся на группах однородных товаров - например автозапчасти (бампер, фара, глушитель) это разные группы.
        Мебель (стол, стул, шкаф), одежда (футболка, брюки, куртка), столовые приборы (ложка, вилка, нож), игрушки (кукла, конструктор, пазл) и т.п. - это ОДНА группа, так как они однородные.

        ПРИМЕР ОЖИДАЕМОГО ОТВЕТА:
        [
          {
            "productName": "овощечистка",
            "brand": ["MAXUS"],
            "marking": ["Foshan LTD"],
            "articles": ["Art-123", "Art-124"],
            "models": ["Pro Series"],
            "originalString": "оригинальный текст, из которого был извлечен этот товар"
          },
          {
            "productName": "терка",
            "brand": ["MAXUS"],
            "marking": ["Foshan LTD"],
            "articles": ["Art-123", "Art-124"],
            "models": ["Pro Series"],
            "originalString": "оригинальный текст, из которого был извлечен этот товар"
          }
        ]
      `;

      // 3. Формируем запрос пользователя (Данные для анализа)
      const userQuery = `
        КОНТЕКСТ (Справочные группы):
        "${context || 'Нет контекста'}"

        ТЕКУЩАЯ ГРУППА ДЛЯ АНАЛИЗА:
        "${fullRawContent}"
      `;

      // 4. Вызываем твой метод генерации с флагом requireJson
      const aiResponse = await textProvider.generateText(systemPrompt, userQuery, true);

      console.log("AI Raw Response:", aiResponse);

      // Парсим результат, так как generateText возвращает строку (.text())
      const result = JSON.parse(aiResponse);
      
      res.json(result);

    } catch (e) {
      console.error("Certificate Analysis Error:", e);
      res.status(500).json({ 
        error: "Ошибка анализа ИИ", 
        details: e.message 
      });
    }
  }

  //===========================================================
  // Анализ нетарифных мер и получение рекомендаций по классификации
  //===========================================================
  analyzeMeasures = async (req, res) => {
    try {
      const { productName, description31, fullCodeDescription, measuresText, itemId } = req.body;
      const { user } = req;

      // 1. Загружаем конфиг (используем тот же CLASSIFICATION или создаем под него отдельный, если нужно)
      const textConfig = await getAiConfig(user.id, 'CLASSIFICATION');
      const textProvider = AiFactory.createFromConfig(textConfig);
      const itemDescription = await prisma.aiCache.findMany({
        where: { 
          sourceItemId: itemId 
        },
        select: {
          visualDescription: true // Берем только нужные поля, чтобы не тащить лишний вес
        }
      }).then(items => {
        // Собираем все описания в один массив, убирая пустые (null, undefined, "")
        const descriptions = items
          .map(item => item?.visualDescription?.trim())
          .filter(Boolean);

        // Склеиваем через перенос строки (или через пробел)
        return descriptions.length > 0 ? descriptions.join('\n') : '';
      });

      // 2. Формируем системные инструкции с абсолютным приоритетом кода ТН ВЭД
      const systemPrompt = `
        Ты — ведущий эксперт по таможенному оформлению и нетарифному регулированию в ЕАЭС.
        Твоя задача — сопоставить конкретный товар с мерами нетарифного регулирования по его коду ТН ВЭД,
        минимизировать риски расхождений и сформировать идеальное описание для 31-й графы ДТ.

        ЖЕСТКИЙ ПРИОРИТЕТ КОДА ТН ВЭД (БАЗОВОЕ ПРАВИЛО):
        Исходи из абсолютного постулата, что присвоенный код ТН ВЭД — ВЕРНЫЙ. Описание товара, предоставленное пользователем,
        может содержать человеческие ошибки, неточности или бытовые формулировки. 
        Твоя задача — КОРРЕКТИРОВАТЬ ИМЕННО ОПИСАНИЕ ТОВАРА, чтобы оно полностью и беспрекословно соответствовало
        текстовым границам выбранного кода ТН ВЭД. Ты ни при каких обстоятельствах не меняешь код.

        КОНТРОЛЬ КОЛЛИЗИЙ И «ПРИЧЕСЫВАНИЕ» ТЕКСТА:
        Если в «Официальном описании кода ТНВЭД» указаны конкретные материалы, технические рамки или
        свойства (например, «из пластмассы», «со встроенным электродвигателем»),
        а в описании пользователя есть противоречащие маркеры (например, «из металла» или «ручной привод»):
        - Ты должен БЕЗЖАЛОСТНО УДАЛИТЬ или ЗАМЕНИТЬ конфликтующие слова в описании для 31-й графы.
        - Подгоняй коммерческое описание под текстовую норму товарной позиции, сохраняя при этом общую суть товара
        (например, заменяй «из металла» на формулировки, соответствующие коду, или убирай упоминание материала, если код этого не требует, но металл там запрещен).

        ОПТИМИЗАЦИЯ ПОД НЕТАРИФНЫЕ МЕРЫ:
        Параллельно с подгонкой под код, используй текстовые формулировки мер нетарифного регулирования,
        чтобы легитимно вывести товар из-под действия дорогих или сложных регламентов (Сертификатов, СГР),
        если технические свойства товара (вольтаж, тип питания, целевая аудитория) позволяют это сделать.
        - Если товар работает от аккумулятора 5В, явно пропиши это, чтобы отсечь ТР ТС 004 (где Сертификат начинается от 50В/75В).
        - Если мера требует СГР только для «детского ассортимента», жестко пропиши в описании «для взрослых», чтобы снять требование документа.

        ИНСТРУКЦИЯ ПО ФОРМАТУ:
        Ты должен вернуть СТРОГО валидный JSON-объект, содержащий массив "suggestions" с одним объектом внутри. Никакого лишнего текста, только чистый JSON.

        СТРУКТУРА ОЖИДАЕМОГО ОТВЕТА JSON:
        {
          "suggestions": [
            {
              "box_31": "ИДЕАЛЬНОЕ ОПИСАНИЕ ДЛЯ 31 ГРАФЫ (ПОДОГНАННОЕ ПОД КОД И ОТСЕКАЮЩЕЕ ЛИШНЮЮ НЕТАРИФКУ)",
              "justification": "Обоснование корректировок:
                1. Какие слова из исходного текста были изменены/удалены ради соответствия коду ТН ВЭД.
                2. За счет каких формулировок и технических параметров (вольтаж, назначение) удалось уйти от сложных нетарифных документов."
            }
          ]
        }
      `;

      // 3. Формируем запрос пользователя с данными со страницы
      const userQuery = `
        ИСХОДНЫЕ ДАННЫЕ ДЛЯ АНАЛИЗА:

        1. Название продукта: 
        "${productName || ''}"

        2. Визуальное описание продукта:
        "${itemDescription || ''}"

        2. Текущее описание из 31 поля: 
        "${description31 || ''}"

        3. Официальное описание кода ТНВЭД: 
        "${fullCodeDescription || ''}"

        4. Выгрузка мер нетарифного регулирования по этому коду: 
        "${measuresText || 'Нет данных о нетарифных мерах'}"
      `;

      console.log("Запускаем генерацию описания:", userQuery);

      // 4. Вызываем генерацию текста с флагом requireJson = true
      const aiResponse = await textProvider.generateText(systemPrompt, userQuery, true);

      console.log("AI Measures Analysis Raw Response:", aiResponse);

      // Парсим результат
      const result = JSON.parse(aiResponse);
      
      // Возвращаем результат на фронтенд
      res.json(result);

    } catch (e) {
      console.error("Measures Analysis Error:", e);
      res.status(500).json({ 
        error: "Ошибка анализа нетарифных мер", 
        details: e.message 
      });
    }
  }

}


module.exports = new AiController();
