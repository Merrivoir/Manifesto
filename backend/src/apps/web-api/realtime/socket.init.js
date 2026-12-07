const { Server } = require("socket.io");
const jwt = require("jsonwebtoken"); // Нужен для валидации токена
const prisma = require('../../../platform/database/prisma');
const redis = require('../../../platform/redis/client'); 
const realtimeGateway = require('../../../platform/http/realtime-gateway');

const WorkspaceHandler = require('./handler.workspace');
const RequestHandler = require('./handler.request');

let io;

// Глобальный кеш блокировок в памяти
const socketLocks = new Map();

// Ключи для Redis
const REDIS_ONLINE_KEY = "users:online"; 
const REDIS_CONN_COUNT_PREFIX = "user:connections:"; // 🔥 Новый префикс для счетчика вкладок

/**
 * Вспомогательная функция для сборки и отправки списка онлайн-пользователей в админку
 */
async function broadcastOnlineUsers() {
  try {
    // Получаем всех пользователей, у которых есть активные сокеты в Redis
    const onlineUsersData = await redis.hgetall(REDIS_ONLINE_KEY);
    const onlineIds = Object.keys(onlineUsersData).map(Number);

    if (onlineIds.length === 0) {
      io.to('settings').emit('admin:online_users', []);
      return;
    }

    // Тянем данные из базы, чтобы админ видел красивые имена и роли
    const users = await prisma.user.findMany({
      where: { id: { in: onlineIds } },
      select: {
        id: true,
        phone: true,
        firstName: true,
        lastName: true,
        role: true,
        photoUrl: true
      }
    });

    // Отправляем только в админскую комнату "settings"
    io.to('settings').emit('admin:online_users', users);
  } catch (err) {
    console.error("🔥 Ошибка при рассылке списка онлайн-пользователей:", err.message);
  }
}

module.exports = {
  init: (httpServer) => {
    // ==========================================
    // ОЧИСТКА REDIS ПРИ СТАРТЕ СЕРВЕРА
    // ==========================================
    (async () => {
      try {
        // 1. Удаляем общий хеш онлайн-пользователей
        await redis.del(REDIS_ONLINE_KEY);
        
        // 2. Находим и удаляем все счетчики вкладок
        const keys = await redis.keys(`${REDIS_CONN_COUNT_PREFIX}*`);
        if (keys.length > 0) {
          await redis.del(...keys);
        }
        
        console.log('🧹 [Redis] Статусы онлайн и счетчики вкладок очищены после рестарта');
      } catch (err) {
        console.error('❌ [Redis] Ошибка при очистке статусов:', err.message);
      }
    })();
    
    io = new Server(httpServer, {
      pingInterval: 30000, // Каждые 30 секунд слать пинг клиенту
      pingTimeout: 5000,
      cors: {
        origin: [/^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/, /^https:\/\/(.*\.)?262\.kz$/],
        methods: ["GET", "POST"],
        credentials: true
      }
    });
    realtimeGateway.setIO(io);

    // ==========================================
    // MIDDLEWARE: Проверка авторизации и isActive
    // ==========================================
    io.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth.token || socket.handshake.query.token;
        
        if (!token) {
          return next(new Error("Authentication error: Token missing"));
        }

        // 1. Проверяем валидность JWT
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        
        // 2. Проверяем пользователя в базе данных (и его активность!)
        const user = await prisma.user.findUnique({
          where: { id: Number(decoded.id) },
          select: { id: true, isActive: true, role: true }
        });

        if (!user) {
          return next(new Error("Authentication error: User not found"));
        }

        if (!user.isActive) {
          return next(new Error("Authentication error: Account is deactivated"));
        }

        // Кладем проверенные данные прямо в инстанс сокета
        socket.userId = user.id;
        socket.userRole = user.role;
        
        next();
      } catch (err) {
        return next(new Error("Authentication error: Invalid token"));
      }
    });

    // ==========================================
    // ОБРАБОТКА ПОДКЛЮЧЕНИЯ
    // ==========================================
    io.on("connection", async (socket) => {
    const userId = socket.userId;
    socketLocks.set(socket.id, new Set());

    // 1. Привязываем сокет к личной комнате пользователя (все вкладки юзера сидят тут)
    await socket.join(`user-${userId}`);

    // 2. 🔥 УМНЫЙ УЧЕТ ВКЛАДОК: Инкрементируем счетчик соединений для этого юзера
    // Если ключа не было, Redis создаст его со значением 1. Если был — увеличит на 1.
    const currentConnections = await redis.incr(`${REDIS_CONN_COUNT_PREFIX}${userId}`);

    // 3. Отмечаем в общем хеше, что пользователь в сети (если это первая вкладка)
    await redis.hset(REDIS_ONLINE_KEY, String(userId), "online");
    
    console.log(`👤 Connected: User ${userId} (создан сокет ${socket.id}). Всего вкладок: ${currentConnections}`);

    // Сразу пушим админам обновленный список
    await broadcastOnlineUsers();

      // 2. Маршрутизация (Вход в комнаты)
      socket.on('join_room', async (roomName) => {
        // Дополнительная защита: в комнату 'settings' пускаем только админов
        if (roomName === 'settings' && socket.userRole !== 'ADMIN') {
          return socket.emit('error', { message: 'Доступ запрещен' });
        }

        socket.join(roomName);
        console.log(`➡️ Socket ${socket.id} joined: ${roomName}`);

        switch (roomName) {
          case 'workspace':
            await WorkspaceHandler.syncLocks(socket, redis);
            break;

          case 'request-list':
            await RequestHandler.handleListJoin(socket, prisma);
            break;

          case 'settings':
            // Как только админ зашел в настройки — сразу скармливаем ему список тех, кто онлайн
            await broadcastOnlineUsers();
            break;

          default:
            if (roomName.startsWith('request-')) {
              const parts = roomName.split('-');
              const requestId = parts[1];
              if (requestId && !isNaN(requestId)) {
                await RequestHandler.handleDetailsJoin(socket, prisma, requestId);
              }
            }
            break;
        }
      });

      // 3. События Workspace
      socket.on('task:lock', (data) => {
        WorkspaceHandler.lockItem(io, socket, redis, socketLocks, data);
      });

      socket.on('task:unlock', (data) => {
        WorkspaceHandler.unlockItem(io, socket, redis, socketLocks, data);
      });

      // 4. 🔥 УМНЫЙ ДИСКОННEКТ
      socket.on("disconnect", async () => {
        console.log(`❌ Disconnected сокет: ${socket.id} для пользователя ${userId}`);
        
        // Очищаем блокировки тасок в Workspace для конкретной вкладки
        WorkspaceHandler.handleDisconnect(io, socket, redis, socketLocks);

        // Уменьшаем счетчик вкладок на 1
        const remainingConnections = await redis.decr(`${REDIS_CONN_COUNT_PREFIX}${userId}`);

        // Страховка: проверяем реальное наличие живых сокетов в комнате через Socket.io
        const activeSockets = await io.in(`user-${userId}`).fetchSockets();

        // Если счетчик упал до нуля ИЛИ комната действительно пуста (на случай сбоев сети)
        if (remainingConnections <= 0 || activeSockets.length === 0) {
          // Пользователь закрыл ПОСЛЕДНЮЮ вкладку — теперь он точно оффлайн
          await redis.hdel(REDIS_ONLINE_KEY, String(userId));
          await redis.del(`${REDIS_CONN_COUNT_PREFIX}${userId}`);
          
          console.log(`STATUS: User ${userId} полностью вышел из сети (все вкладки закрыты).`);
        } else {
          console.log(`STATUS: У пользователя ${userId} осталось еще ${activeSockets.length} активных вкладок.`);
        }

        // Рассылаем админам актуальный статус
        await broadcastOnlineUsers();
      });
    });

    return io;
  },

  getIO: realtimeGateway.getIO
};
