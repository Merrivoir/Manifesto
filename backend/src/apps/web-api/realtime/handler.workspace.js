const LOCK_TTL = 300; // 5 минут (время жизни блокировки в Redis)

// Хендлер для управления Workspace (Потоком задач)
module.exports = {
  
  // 1. СИНХРОНИЗАЦИЯ (При входе в комнату)
  async syncLocks(socket, redis) {
    try {
      let cursor = '0';
      const keys = [];
      
      // Ищем ключи безопасно (порциями)
      do {
        // MATCH ищет по паттерну, COUNT 100 - сколько элементов просматривать за раз
        const reply = await redis.scan(cursor, 'MATCH', 'lock:item:*', 'COUNT', '100');
        cursor = reply[0]; // обновляем курсор
        keys.push(...reply[1]); // добавляем найденные ключи
      } while (cursor !== '0');

      const currentLocks = {};

      if (keys.length > 0) {
        const values = await redis.mget(keys);
        
        keys.forEach((key, index) => {
          if (values[index]) {
            const itemId = key.split(':')[2];
            currentLocks[itemId] = JSON.parse(values[index]);
          }
        });
      }

      socket.emit('workspace:sync_locks', currentLocks);
    } catch (e) {
      console.error('Error syncing workspace locks:', e);
    }
  },

  // 2. БЛОКИРОВКА ЗАДАЧИ
  async lockItem(io, socket, redis, socketLocks, { itemId, userInfo }) {
    const userId = socket.userId;
    const itemIdNum = Number(itemId);
    const lockKey = `lock:item:${itemIdNum}`;

    const lockData = JSON.stringify({
      userId,
      socketId: socket.id,
      userInfo, // { name: 'Ivan', avatar: '...' }
      timestamp: Date.now()
    });

    try {
      // 🔥 SET NX: Записать, только если ключа НЕТ. 
      // EX: Удалить через LOCK_TTL секунд.
      const result = await redis.set(lockKey, lockData, 'NX', 'EX', LOCK_TTL);

      if (result === 'OK') {
        // Успех!
        // 1. Добавляем в локальный кеш сокета (для быстрого disconnect)
        if (!socketLocks.has(socket.id)) {
            socketLocks.set(socket.id, new Set());
        }
        socketLocks.get(socket.id).add(itemIdNum);

        // 2. Уведомляем ВСЕХ в воркспейсе
        io.to('workspace').emit('task:locked', {
          itemId: itemIdNum,
          userId,
          userInfo
        });
      } else {
        // Не успел, занято
        socket.emit('notification', { type: 'error', message: 'Задача уже занята!' });
        
        // Шлем актуальное состояние (вдруг у юзера рассинхрон)
        const existingLock = await redis.get(lockKey);
        if (existingLock) {
          io.to('workspace').emit('task:locked', {
            itemId: itemIdNum,
            ...JSON.parse(existingLock)
          });
        }
      }
    } catch (e) {
      console.error(`Error locking item ${itemId}:`, e);
    }
  },

  // 3. РАЗБЛОКИРОВКА (Ручная)
  async unlockItem(io, socket, redis, socketLocks, { itemId }) {
    const userId = socket.userId;
    const itemIdNum = Number(itemId);
    const lockKey = `lock:item:${itemIdNum}`;

    try {
      // Lua-скрипт: Удаляем ключ ТОЛЬКО если userId внутри совпадает с нашим
      const script = `
        local current = redis.call("get", KEYS[1])
        if current then
          local decoded = cjson.decode(current)
          if tostring(decoded.userId) == tostring(ARGV[1]) then
            return redis.call("del", KEYS[1])
          end
        end
        return 0
      `;

      const result = await redis.eval(script, 1, lockKey, userId);

      if (result === 1) {
        // Удалили успешно (ключ был наш)
        if (socketLocks.has(socket.id)) {
          socketLocks.get(socket.id).delete(itemIdNum);
        }
        io.to('workspace').emit('task:unlocked', { itemId: itemIdNum });
      }
    } catch (e) {
      console.error(`Error unlocking item ${itemId}:`, e);
    }
  },

  // 4. АВТО-ОЧИСТКА (При разрыве соединения)
  async handleDisconnect(io, socket, redis, socketLocks) {
    const userHeldItems = socketLocks.get(socket.id);
    if (!userHeldItems || userHeldItems.size === 0) {
      socketLocks.delete(socket.id);
      return;
    }

    // Lua-скрипт: Удаляем ключ ТОЛЬКО если socketId внутри совпадает с нашим
    const script = `
      local current = redis.call("get", KEYS[1])
      if current then
        local decoded = cjson.decode(current)
        if decoded.socketId == ARGV[1] then
          return redis.call("del", KEYS[1])
        end
      end
      return 0
    `;

    for (const itemId of userHeldItems) {
      const lockKey = `lock:item:${itemId}`;
      // Выполняем скрипт (1 ключ, сам ключ, аргумент socket.id)
      const result = await redis.eval(script, 1, lockKey, socket.id);
      
      if (result === 1) {
        io.to('workspace').emit('task:unlocked', { itemId });
      }
    }
    socketLocks.delete(socket.id);
  }
};