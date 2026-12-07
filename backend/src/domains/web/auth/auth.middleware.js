const jwt = require('jsonwebtoken');
const prisma = require('../../../platform/database/prisma');
const JWT_SECRET = process.env.JWT_SECRET;

module.exports = async function(req, res, next) {
  // 1. Извлекаем токен (код зависит от вашей реализации, обычно из Headers)
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: "Токен не предоставлен" });
  }

  try {
    // 2. Проверяем подпись токена
    const decoded = jwt.verify(token, JWT_SECRET);
    
    // 3. Проверка активности пользователя в базе данных
    // Важно: в токене при логине вы должны зашивать id пользователя (например, { id: user.id })
    const user = await prisma.user.findUnique({
      where: { id: Number(decoded.id) },
      select: { isActive: true, role: true } // Берем только нужные поля для оптимизации
    });

    // Если пользователя нет в базе или он деактивирован
    if (!user) {
      return res.status(404).json({ error: "Пользователь не найден" });
    }

    if (!user.isActive) {
      return res.status(403).json({ error: "Аккаунт заблокирован или неактивен" });
    }
    
    // 4. Если всё ок — кладем данные из токена (и можно из БД) в запрос
    req.user = {
      ...decoded,
      role: user.role // Обновляем роль из БД на случай, если она изменилась, а токен старый
    };
    
    // 5. Пропускаем дальше
    next();
  } catch (e) {
    return res.status(403).json({ error: "Неверный или просроченный токен" });
  }
};