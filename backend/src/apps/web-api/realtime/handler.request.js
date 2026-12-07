// src/socket/handlers/request.handler.js

/**
 * Хелпер: Подсчет статистики по Items
 * (Вынесли сюда, чтобы не захламлять основной файл)
 */
const { AI_FINISHED_ITEM_STATUSES, ITEM_STATUS } = require('../../../domains/web/requests/workflow.constants');

const calculateRequestStats = (items) => {
  // Исключаем мусор (неактивные и сборные строки)
  const relevantItems = items.filter(i => i.status !== ITEM_STATUS.INACTIVE && !i.isCombined);
  const total = relevantItems.length;

  // Считаем готовые (или в процессе, если нужно отображать прогресс)
  const processed = relevantItems.filter(i => AI_FINISHED_ITEM_STATUSES.includes(i.status)).length;

  return { total, processed };
};

module.exports = {
  
  /**
   * СЦЕНАРИЙ А: Вход в общий список заявок
   * Цель: Восстановить прогресс-бары для всех активных заявок
   */
  async handleListJoin(socket, prisma) {
    try {
      const activeRequests = await prisma.request.findMany({
        where: { status: 'AI_PROCESSING' }, // Ищем только те, что в работе
        include: { 
          items: { select: { status: true, isCombined: true } } 
        }
      });

      // Формируем пакет обновлений
      const updates = activeRequests.map(req => {
        const stats = calculateRequestStats(req.items);
        if (stats.total === 0) return null;

        return {
          requestId: req.id,
          total: stats.total,
          current: stats.processed,
          status: req.status
        };
      }).filter(Boolean);

      // Отправляем пакетно, если есть данные
      if (updates.length > 0) {
        socket.emit('dashboard:sync_status', updates);
        console.log(`📊 [RequestList] Synced ${updates.length} active requests for socket ${socket.id}`);
      }

    } catch (e) {
      console.error('❌ Error handling request-list join:', e);
    }
  },

  /**
   * СЦЕНАРИЙ Б: Вход в конкретную заявку
   * Цель: Заблокировать UI и показать актуальный прогресс
   */
  async handleDetailsJoin(socket, prisma, requestId) {
    if (!requestId) return;

    try {
      // Легкий запрос, нужны только статусы items
      const request = await prisma.request.findUnique({
        where: { id: Number(requestId) },
        select: { 
          status: true,
          items: { select: { status: true, isCombined: true } }
        }
      });

      // Если заявка в процессе обработки AI
      if (request && request.status === 'AI_PROCESSING') {
        const stats = calculateRequestStats(request.items);

        // Если есть что обрабатывать и процесс еще не завершен на 100%
        if (stats.total > 0 && stats.processed < stats.total) {
          
          // 1. Блокируем интерфейс (показываем спиннер/лоадер)
          socket.emit('request_locked', { status: request.status });
          
          // 2. Инициализируем прогресс-бар (Total)
          socket.emit('ai:process_start', { total: stats.total });
          
          // 3. Устанавливаем текущую позицию (Current)
          socket.emit('ai:progress', {
            requestId: Number(requestId),
            current: stats.processed,
            total: stats.total
          });

          // Временная совместимость со старым frontend.
          socket.emit('item_updated', {
            itemId: null,
            progress: { current: stats.processed, total: stats.total }
          });
          
          console.log(`🔄 [Request #${requestId}] Restored progress: ${stats.processed}/${stats.total}`);
        }
      }
    } catch (e) {
      console.error(`❌ Error handling request-${requestId} join:`, e);
    }
  }
};
