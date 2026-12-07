const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const axios = require('axios');
const jwt = require('jsonwebtoken');

const { getIO } = require('../../../platform/http/realtime-gateway');

class AuthController {

  // --- 1. ОТПРАВКА КОДА (Только для зарегистрированных) ---
  sendCode = async (req, res) => {
    try {
      const { phone } = req.body;
      
      // 1. Очистка номера (оставляем только цифры)
      let cleanPhone = phone.replace(/\D/g, '');

      // 1.1. Мягкая корректировка: меняем '8' на '7' для 11-значных номеров
      if (cleanPhone.length === 11 && cleanPhone.startsWith('8')) {
        cleanPhone = '7' + cleanPhone.slice(1);
        console.log(`🪄 Авто-корректировка номера: 8... -> ${cleanPhone}`);
      }

      // 2. ГЛАВНОЕ ИЗМЕНЕНИЕ: Сначала ищем пользователя в базе
      const user = await prisma.user.findUnique({
        where: { phone: cleanPhone },
        include: { WhatsappConfig: true } // Сразу тянем конфиг, если есть
      });

      // 3. ЗАЩИТА: Если пользователя нет или он неактивен — посылаем лесом
      if (!user || !user.isActive) {
        // Задержка 1-2 сек, чтобы хакеры не могли быстро брутфорсить базу (Timing Attack)
        // Она сработает и для несуществующих, и для забаненных пользователей
        await new Promise(resolve => setTimeout(resolve, 1600));
        
        // Безопаснее отдавать одинаковую ошибку, чтобы не выдавать статус номера в системе.
        // Но если внутри закрытой системы нужно явно сказать про бан, можно сделать раздельные сообщения,
        // главное — сохранить setTimeout для обоих случаев.
        if (user && !user.isActive) {
          return res.status(403).json({ 
            error: 'Ваш аккаунт деактивирован. Обратитесь к администратору.' 
          });
        }

        return res.status(403).json({ 
          error: 'Этот номер не зарегистрирован в системе. Обратитесь к администратору.' 
        });
      }

      // --- Если мы тут, значит пользователь существует ---

      // 4. Генерация кода (Админу — рандом, остальным — формат MMDD)
      const now = new Date();
      let code;

      if (user.role === 'ADMIN') {
        // Генерируем случайное 4-значное число от 1000 до 9999
        code = Math.floor(1000 + Math.random() * 9000).toString();
      } else {
        const month = (now.getMonth() + 1).toString().padStart(2, '0'); // Месяцы в JS идут от 0 до 11
        const day = now.getDate().toString().padStart(2, '0');
        code = month + day;
      }

      const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 мин
      console.log(`🔑 ГЕНЕРАЦИЯ КОДА [Роль: ${user.role}] для ${cleanPhone}: ${code}`);

      // 5. Обновляем существующего пользователя
      const updatedUser = await prisma.user.update({
        where: { id: user.id },
        data: {
          loginCode: code,
          loginCodeExpiresAt: expiresAt,
          loginAttempts: 0
        }
      });

      // 6. Отправка в WhatsApp
      if (user.role === 'ADMIN') {
        // Логика для Админа: отправляем ТОЛЬКО в реальный WhatsApp
        if (user.WhatsappConfig) {
          await this._sendToWhatsApp(user.WhatsappConfig, cleanPhone, `Ваш код администратора: ${code}`);
        } else {
          console.error(`❌ КРИТИЧЕСКАЯ ОШИБКА: У администратора ${cleanPhone} отсутствует WhatsappConfig!`);
        }
      } else {
        // Логика для всех остальных (как и было)
        if (user.WhatsappConfig) {
          await this._sendToWhatsApp(user.WhatsappConfig, cleanPhone, `Ваш код: ${code}`);
        } else {
          console.log(`⚠️ Нет WhatsApp конфига у пользователя. Код: [ ${code} ]`);
        }
      }

      // 7. Отправка через Сокеты (для Админки)
      try {
        const io = getIO();
        io.emit('otp_generated', {
          userId: updatedUser.id,
          phone: updatedUser.phone,
          code: code,
        });
        console.log(`📡 Socket sent: OTP for ${cleanPhone}`);
      } catch (socketError) {
        console.error("Socket error:", socketError.message);
      }

      res.json({ success: true, message: "Code sent", user: { firstName: user.firstName } });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  }

  // --- 2. ПРОВЕРКА КОДА ---
  verifyCode = async (req, res) => {
    try {
      const { phone, code } = req.body;
      let cleanPhone = phone.replace(/\D/g, '');
      
      // 1.1. Мягкая корректировка: меняем '8' на '7' для 11-значных номеров
      if (cleanPhone.length === 11 && cleanPhone.startsWith('8')) {
        cleanPhone = '7' + cleanPhone.slice(1);
        console.log(`🪄 Авто-корректировка номера: 8... -> ${cleanPhone}`);
      }

      // 1. Достаем юзера
      const user = await prisma.user.findUnique({
        where: { phone: cleanPhone }
      });

      if (!user) return res.status(400).json({ error: "Пользователь не найден" });

      // 2. Проверки (Валидация)
      if (!user.loginCodeExpiresAt || new Date() > user.loginCodeExpiresAt) {
        return res.status(400).json({ error: "Код истек" });
      }
      
      if (user.loginAttempts >= 3) {
         return res.status(400).json({ error: "Слишком много попыток" });
      }

      if (user.loginCode !== code) {
        // Увеличиваем счетчик ошибок
        await prisma.user.update({
             where: { id: user.id },
             data: { loginAttempts: { increment: 1 } }
        });
        return res.status(400).json({ error: "Неверный код" });
      }

      // 3. Успех: чистим код
      await prisma.user.update({
        where: { id: user.id },
        data: { loginCode: null, loginCodeExpiresAt: null, loginAttempts: 0 }
      });

      // 4. Генерируем токен
      const token = jwt.sign(
        { id: user.id, role: user.role },
        process.env.JWT_SECRET,
        { expiresIn: '7d' }
      );

      res.json({ success: true, token, user });

    } catch (e) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  }

  // --- 3. ПОЛУЧЕНИЕ ПРОФИЛЯ ---
  getMe = async (req, res) => {
    try {
      const user = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: {
          id: true,
          role: true,
          firstName: true,
          lastName: true,
          phone: true,
          photoUrl: true,
          isActive: true,
          WhatsappConfig: {
            select: {
              apiUrl: true,
              apiMediaUrl: true,
              idInstance: true,
              apiTokenInstance: true,
            }
          }
        }
      });
      if (!user) return res.status(401).json({ error: 'Пользователь не найден' });
      res.json(user);
    } catch (e) {
      res.status(500).json({ error: 'Ошибка сервера' });
    }
  }

  // --- HELPER: ОТПРАВКА В WHATSAPP ---
  async _sendToWhatsApp(config, phone, message) {
    try {
      const { idInstance, apiTokenInstance, apiUrl } = config;
      const cleanHost = apiUrl ? apiUrl.replace(/\/$/, '') : 'https://api.green-api.com';
      const url = `${cleanHost}/waInstance${idInstance}/sendMessage/${apiTokenInstance}`;
      
      await axios.post(url, {
        chatId: `${phone}@c.us`,
        message: message
      });
      console.log("✅ WhatsApp отправлен");
    } catch (error) {
      console.error("❌ Ошибка WhatsApp:", error.message);
    }
  }
}

module.exports = new AuthController();
