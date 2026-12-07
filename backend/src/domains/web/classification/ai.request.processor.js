const prisma = require('../../../platform/database/prisma');
const { ITEM_STATUS } = require('../requests/workflow.constants');
const { emitItemUpdated } = require('../requests/item-events');
const { buildAiItemUpdate } = require('./ai-result.mapper');

class RequestProcessor {
  constructor({ db = prisma, aiService = null, socketFactory = null } = {}) {
    this.db = db;
    this.aiService = aiService;
    this.socketFactory = socketFactory || (() => require('../../../platform/http/realtime-gateway').getIO());
  }

  _createStepLogger(context) {
    return () => {};
  }
  
  // Внутренний метод очереди
  async processBatch(items, userId, useMock = false) {
    const CONCURRENCY = 5; // Ограничиваем одновременные запросы к ИИ/БД
    const summary = { total: items.length, processedCount: 0, failedCount: 0 };
    const io = this.socketFactory();
    let completedCount = 0;

    // Разбиваем на чанки для контроля нагрузки
    for (let i = 0; i < items.length; i += CONCURRENCY) {
      const chunk = items.slice(i, i + CONCURRENCY);
      
      // Запускаем параллельно внутри чанка
      const results = await Promise.all(chunk.map(async (item) => {
        try {
          // Вызываем ЕДИНЫЙ метод обработки
          const result = await this._processItemBase(item, userId, useMock);
          completedCount += 1;
          io.to('request-list').to(`request-${item.requestId}`).emit('ai:progress', {
            requestId: item.requestId,
            current: completedCount,
            total: items.length
          });
          return result;
        } catch (err) {
          console.error(`❌ Fatal error processing item ${item.id}:`, err.message);
          await this._updateStatus(item.id, ITEM_STATUS.AI_ERROR).catch(() => {});
          emitItemUpdated(io, [`request-${item.requestId}`, 'workspace'], {
            itemId: item.id,
            updatedFields: { status: ITEM_STATUS.AI_ERROR }
          });
          completedCount += 1;
          io.to('request-list').to(`request-${item.requestId}`).emit('ai:progress', {
            requestId: item.requestId,
            current: completedCount,
            total: items.length
          });
          return { itemId: item.id, success: false, status: ITEM_STATUS.AI_ERROR };
        }
      }));

      results.forEach(result => {
        if (result?.success) summary.processedCount += 1;
        else summary.failedCount += 1;
      });
    }

    return summary;
  }

  async processSingle(item, userId, useMock = false) {
    return this._processItemBase(item, userId, useMock);
  }

  // --- ГЛАВНЫЙ МЕТОД ОБРАБОТКИ ---
  async _processItemBase(item, userId, useMock) {
    const io = this.socketFactory();
    const detailRoom = `request-${item.requestId}`;
    const logStep = this._createStepLogger({
      itemId: item.id,
      requestId: item.requestId,
      userId,
      mode: useMock ? 'MOCK' : 'REAL'
    });

    try {
      logStep('start', 'Старт обработки позиции', {
        currentStatus: item.status,
        hasImage: !!item.imagePath,
        invoiceOriginalName: item.invoiceOriginalName || null
      });

      // 1. Статус "В работе" (если еще не стоит)
      if (item.status !== ITEM_STATUS.AI_PROCESSING) {
        logStep('status-update-start', 'Установка статуса AI_PROCESSING');
        await this._updateStatus(item.id, ITEM_STATUS.AI_PROCESSING);
        logStep('status-update-done', 'Статус AI_PROCESSING установлен');
      } else {
        logStep('status-skip', 'Пропуск обновления статуса (уже AI_PROCESSING)');
      }
      
      emitItemUpdated(io, [detailRoom, 'workspace'], {
        itemId: item.id,
        updatedFields: { status: ITEM_STATUS.AI_PROCESSING }
      });
      logStep('socket-detail-processing', 'Отправлен item_updated в detail-room', {
        room: detailRoom,
        status: 'AI_PROCESSING'
      });

      // 2. Получение результатов (AI или Mock)
      logStep('result-provider-start', 'Запуск провайдера результата', {
        provider: useMock ? 'MOCK' : 'AI_SERVICE'
      });
      const resultData = useMock 
        ? await this._generateMockResult(item) 
        : await this._generateRealAiResult(item, userId);
      logStep('result-provider-done', 'Результат провайдера получен', {
        productId: resultData.productId || null,
        tnvedCode: resultData.tnvedCode || null,
        confidence: resultData.confidence || null,
        model: resultData.model || null
      });

      // 3. ТРАНЗАКЦИЯ (Чтение Reference -> Запись Item -> Запись History)
      logStep('transaction-start', 'Старт транзакции сохранения результата');
      const [newHistoryEntry, updatedItem] = await this.db.$transaction(async (tx) => {
        
        // А. Формируем данные для "Слепка" (Snapshot)
        let productReference = null;

        if (resultData.productId) {
          logStep('product-verify-start', 'Проверка productId в productReference', {
            candidateProductId: resultData.productId
          });
          // Ищем товар в базе
          const ref = await tx.productReference.findUnique({
            where: { id: resultData.productId }
          });

          if (ref) {
            productReference = ref;
            logStep('product-verify-found', 'productId подтвержден по справочнику', {
              verifiedProductId: ref.id,
              refName: ref.name,
              refTnved: ref.tnvedCode
            });
          } else {
            console.warn(`⚠️ ИИ предложил productId ${resultData.productId}, но он не найден в базе. Сбрасываем связь.`);
            logStep('product-verify-missed', 'productId не найден, связь сброшена', {
              candidateProductId: resultData.productId
            });
          }
        } else {
          logStep('product-verify-empty', 'Провайдер не вернул productId');
        }

        const itemUpdate = buildAiItemUpdate(resultData, productReference);
        const verifiedProductId = itemUpdate.productId;
        const finalStatus = itemUpdate.status;
        logStep('final-status', 'Рассчитан финальный статус', {
          finalStatus,
          verifiedProductId,
          snapshotKeys: Object.keys(itemUpdate)
        });

        // Б. Запись в Историю
        logStep('history-create-start', 'Создание записи истории');
        const historyEntry = await tx.requestItemHistory.create({
          data: {
            itemId: item.id,
            actor: 'AI',
            actorName: resultData.model || 'AI',
            type: "AI_ANALYSIS",
            title: "Результат ИИ-анализа",
            content: verifiedProductId ? "Нашел товар в базе" : "Подобрал код ТН ВЭД",
            payload: { 
              tnvedCode: resultData.tnvedCode,
              confidence: resultData.confidence,
              decision: resultData.decision || null,
              codeCandidates: resultData.codeCandidates || [],
              referenceCandidates: resultData.referenceCandidates || [],
              sourceAgreement: resultData.sourceAgreement || null,
              scoreVersion: resultData.scoreVersion || null,
              research: resultData.research || null,
              inferenceMeta: resultData.meta || null,
              productName: resultData.productName,
              reasoning: resultData.reasoning,
              estimatedWeight: resultData.weightPiece,
              regulatoryInfo: resultData.regulatoryDocs,
              missingInfo: resultData.missingInfo,
            }
          }
        });
        
        logStep('history-create-done', 'Запись истории создана', {
          historyId: historyEntry.id,
          actorName: historyEntry.actorName,
          type: historyEntry.type
        });

        // В. Обновление позиции
        logStep('item-update-start', 'Обновление позиции по результату ИИ');
        const updated = await tx.requestItem.update({
          where: { id: item.id },
          data: itemUpdate
        });
        logStep('item-update-done', 'Позиция обновлена', {
          status: updated.status,
          productId: updated.productId
        });

        return [historyEntry, updated];
      });
      logStep('transaction-done', 'Транзакция сохранения завершена', {
        historyId: newHistoryEntry.id,
        updatedStatus: updatedItem.status
      });

      // 4. Уведомления
      emitItemUpdated(io, [detailRoom, 'workspace'], {
        itemId: item.id,
        updatedFields: updatedItem,
        historyEntries: [newHistoryEntry]
      });
      logStep('socket-detail-final', 'Отправлен финальный item_updated в detail-room', {
        room: detailRoom
      });

      logStep('done', 'Обработка позиции успешно завершена');
      return { itemId: item.id, success: true, status: updatedItem.status };

    } catch (e) {
      logStep('error', 'Ошибка обработки позиции', {
        message: e.message,
        stack: e.stack
      });
      console.error(`❌ Error processing item ${item.id}:`, e.message);
      await this._updateStatus(item.id, ITEM_STATUS.AI_ERROR);
      logStep('error-status-updated', 'Статус позиции обновлен на AI_ERROR');
      emitItemUpdated(io, [detailRoom, 'workspace'], {
        itemId: item.id,
        updatedFields: { status: ITEM_STATUS.AI_ERROR }
      });
      logStep('error-socket-emitted', 'Отправлен item:updated с AI_ERROR', { room: detailRoom });
      return { itemId: item.id, success: false, status: ITEM_STATUS.AI_ERROR, error: e.message };
    }
  }

  // --- ПРОВАЙДЕР: РЕАЛЬНЫЙ AI ---
  async _generateRealAiResult(item, userId) {
    // 1. Вызываем сервис (Vision + Vector Search + LLM)
    const aiService = this.aiService || require('./ai.service');
    const response = await aiService.analyzeItem(item, userId);
    
    // response.aiResult - это тот самый JSON из промпта
    const llm = response.aiResult || {};
    const selection = llm.selection || {};
    const analysis = llm.analysis || {};
    const attributes = llm.attributes || {};
    const recognition = response.recognition || response.meta?.recognition || {};

    // 2. Генерируем описание через отдельную функцию
    const descData = this._buildDescription31(llm, item);

    return {
      // Данные из билдера
      productName: descData.productName,
      description31: descData.description31,
      
      // ID товара (если ИИ нашел связь)
      productId: recognition.decision === 'AUTO_ACCEPT'
        ? (selection.matched_id || response.suggestedProductId || null)
        : null,
      tnvedCode: selection.code,
      confidence: recognition.calibratedConfidence ?? selection.confidence ?? null,
      decision: recognition.decision || null,
      codeCandidates: recognition.codeCandidates || [],
      referenceCandidates: recognition.referenceCandidates || [],
      sourceAgreement: recognition.sourceAgreement || null,
      scoreVersion: recognition.scoreVersion || null,
      research: response.research || response.meta?.research || null,
      
      // Данные анализа (для истории и менеджера)
      reasoning: analysis.reasoning,
      regulatoryDocs: analysis.regulatory_docs,
      weightPiece: analysis.weight_kg,
      missingInfo: analysis.missing_info,

      // Специфичные свойства
      material: attributes.material,
      function: attributes.function,
      specs: attributes.specs,

      meta: response.meta,
      model: response.modelId
    };
  }

  // --- ПРОВАЙДЕР: MOCK (ЗАГЛУШКА) ---
  async _generateMockResult(item) {
    // Имитация задержки (1-3 сек)
    const delay = Math.floor(Math.random() * 2000) + 1000;
    await new Promise(resolve => setTimeout(resolve, delay));

    // Пытаемся найти рандомный товар в базе для имитации AI_LINKED
    const randomProduct = await this.db.productReference.findFirst({
        // Можно добавить skip: random... для большей случайности
    }); 
    
    // С шансом 50% привязываем к базе
    const isLinked = randomProduct && Math.random() > 0.5;
    const realProductId = isLinked ? randomProduct.id : null;

    return {
      tnvedCode: isLinked ? (randomProduct.tnvedCode || '8481805990') : '3926909709',
      productName: isLinked ? randomProduct.name : `СГЕНЕРИРОВАНО (MOCK ${item.id})`,
      description31: `Генерация заглушкой. Товар ${isLinked ? 'найден в базе' : 'не найден'}.`,
      confidence: 0.75,
      productId: realProductId,
      reasoning: "Тестовая генерация данных (Mock Mode)"
    };
  }

  // --- ХЕЛПЕР: ПОДСЧЕТ ПРОГРЕССА ---
  async _calculateRequestProgress(requestId) {
    const [total, current] = await Promise.all([
      // 1. Всего (Активные + Не сборные)
      this.db.requestItem.count({
        where: {
          requestId: requestId,
          status: { not: ITEM_STATUS.INACTIVE },
          isCombined: false
        }
      }),
      // 2. Готово (Активные + Не сборные + Готовый статус)
      this.db.requestItem.count({
        where: {
          requestId: requestId,
          isCombined: false,
          status: {
             // "Готово" = всё, кроме "Новое", "В работе" и "Скрытое"
             notIn: [ITEM_STATUS.NEW, ITEM_STATUS.AI_PROCESSING, ITEM_STATUS.INACTIVE]
          }
        }
      })
    ]);
    
    return { total, current };
  }

  // Чистый хелпер (только БД)
  async _updateStatus(id, status) {
    return this.db.requestItem.update({ where: { id }, data: { status } });
  }

  // Герет описание31 на основе данных от ИИ и оригинальной позиции (для страховки)
  _buildDescription31(aiData, originalItem) {
    const attrs = aiData.attributes || {};
    const isHistoryMatch = !!aiData.selection.matched_id;

    // Хелпер для очистки мусора от ИИ (он любит писать 'n/a', 'None', 'Нет')
    const clean = (val) => {
      if (!val) return null;
      const s = String(val).trim();
      if (['n/a', 'N/A', 'none', 'None', 'нет', 'не указано'].includes(s)) return null;
      return s;
    };

    // 1. Базовая часть (Название: Материал, Функция)
    const name = clean(attrs.name) || "ТОВАР";
    let mainPart = name.toUpperCase();
    
    // Если это НЕ историческое совпадение, пишем подробнее, чтобы брокер проверил
    // Если историческое - тоже пишем, лишним не будет (но можно сократить при желании)
    const material = clean(attrs.material);
    const func = clean(attrs.function);
    const specs = clean(attrs.specs);

    if (material) mainPart += `: ${material}`;
    if (func)     mainPart += `, ${func}`;
    if (specs)    mainPart += `. ${specs}`;

    // 2. Идентификация (Бренд, Артикул)
    let idPart = "";
    const brand = clean(attrs.brand);
    const model = clean(attrs.model);

    if (brand) idPart += ` ТМ: ${brand}.`;
    if (model) idPart += ` МОД/АРТ: ${model}.`;

    // 3. 🔥 ИСПОЛЬЗОВАНИЕ originalItem (Страховка)
    // Добавляем оригинальное название в конце в скобках.
    // Это спасет, если ИИ ошибся в артикуле или транслитерации.
    let originalPart = "";
    if (originalItem && originalItem.invoiceOriginalName) {
        // Убираем лишние пробелы
        const orig = originalItem.invoiceOriginalName.trim();
        if (orig) {
            originalPart = ` (ОРИГ.: ${orig})`;
        }
    }

    // Сборка
    // Убираем двойные точки/пробелы, которые могли возникнуть при склейке
    const fullDesc = `${mainPart}.${idPart}${originalPart}`
        .replace(/\.\./g, '.')  // Две точки -> одна
        .replace(/\s\./g, '.')  // Пробел перед точкой
        .replace(/\s+/g, ' ')   // Двойные пробелы
        .trim();

    return {
      productName: name, 
      description31: fullDesc 
    };
  }

}

module.exports = new RequestProcessor();
module.exports.RequestProcessor = RequestProcessor;
