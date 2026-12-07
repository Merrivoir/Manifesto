const axios = require('axios'); // Убедись, что axios установлен

class SettingsController {
  
  // Получение настроек пользователя
  async getSettings(req, res) {
    try {
      const userId = req.user.id; // Берем ID из токена авторизации
      let settings = await prisma.userSettings.findUnique({ where: { userId } });
      
      if (!settings) {
        // Если настроек еще нет, возвращаем пустой объект, чтобы фронт не падал
        settings = { openaiApiKey: '', geminiApiKey: '', promptVision: '', promptNormalization: '', promptClassification: '', promptHumanizer: '' };
      }
      res.json(settings);
    } catch (e) {
      res.status(500).json({ message: 'Ошибка загрузки настроек' });
    }
  }

  // Сохранение настроек пользователя
  async saveSettings(req, res) {
    console.log(`\n⚙️ [Settings] Старт сохранения настроек для пользователя ID: ${req.user.id}`);
    
    try {
      const userId = req.user.id;
      const body = req.body;

      console.log(`📦 [Settings] ШАГ 1: Получены сырые данные от клиента:`, JSON.stringify(body, null, 2));

      // 🔥 ШАГ 2: Собираем "чистый" объект. 
      // Мы игнорируем старые поля (openaiApiKey, geminiApiKey) и берем только то, что есть в Prisma схеме.
      // (Если promptHumanizer есть в схеме - оставь его, если нет - закомментируй)
      const dataToSave = {
        apiKeys: body.apiKeys || {},
        gatewayURL: body.gatewayURL || null,
        
        promptVision: body.promptVision || null,
        modelVision: body.modelVision || null,
        
        promptNormalization: body.promptNormalization || null,
        modelNormalization: body.modelNormalization || null,
        
        promptClassification: body.promptClassification || null,
        modelClassification: body.modelClassification || null,
        
        // promptHumanizer: body.promptHumanizer || null, 
      };

      console.log(`✨ [Settings] ШАГ 3: Подготовленные данные для БД (очищенные от мусора):`, dataToSave);

      console.log(`💾 [Settings] ШАГ 4: Выполнение Prisma upsert...`);
      const settings = await prisma.userSettings.upsert({
        where: { userId },
        update: dataToSave,
        create: { ...dataToSave, userId }
      });

      console.log(`✅ [Settings] ШАГ 5: Настройки успешно сохранены! Запись ID: ${settings.id}`);
      
      res.json({ success: true, settings });
      
    } catch (e) {
      // Подробное логирование самой ошибки
      console.error(`❌ [Settings] КРИТИЧЕСКАЯ ОШИБКА:`, e.message);
      if (e.code) console.error(`Код ошибки Prisma:`, e.code);
      if (e.meta) console.error(`Детали Prisma:`, e.meta);
      
      res.status(500).json({ 
        message: 'Ошибка сохранения настроек', 
        details: e.message // Опционально: можно отдать на фронт, чтобы сразу видеть причину
      });
    }
  }

  // Быстрая проверка API ключей на валидность ("Пинг")
  async verifyApiKeys(req, res) {
    const keysToTest = req.body; // Фронт может прислать как один ключ, так и сразу все
    const results = {};

    // 1. Словарь провайдеров и логика их проверки
    const verifiers = {
      openai: async (key) => {
        await axios.get('https://api.openai.com/v1/models', {
          headers: { Authorization: `Bearer ${key}` },
          timeout: 5000
        });
      },
      
      gemini: async (key) => {
        await axios.get(`https://generativelanguage.googleapis.com/v1beta/models?key=${key}`, {
          timeout: 5000
        });
      },
      
      deepseek: async (key) => {
        // У DeepSeek API полностью совместимо с OpenAI
        await axios.get('https://api.deepseek.com/models', {
          headers: { Authorization: `Bearer ${key}` },
          timeout: 5000
        });
      },
      
      anthropic: async (key) => {
        // У Anthropic свои специфичные заголовки
        await axios.get('https://api.anthropic.com/v1/models', {
          headers: { 
            'x-api-key': key,
            'anthropic-version': '2023-06-01'
          },
          timeout: 5000
        });
      }
    };

    // 2. Параллельно проверяем все присланные ключи
    // Оборачиваем в Promise.all, чтобы не ждать их по очереди
    const verifyPromises = Object.entries(keysToTest).map(async ([provider, key]) => {
      // Если ключ пустой или провайдер нам неизвестен — пропускаем
      if (!key || typeof key !== 'string' || !verifiers[provider]) {
        results[provider] = null;
        return;
      }

      try {
        await verifiers[provider](key);
        results[provider] = true; // Успех
      } catch (e) {
        console.error(`[${provider.toUpperCase()}] Verification Error:`, e.response?.data?.error || e.message);
        results[provider] = false; // Провал
      }
    });

    await Promise.all(verifyPromises);

    // Возвращаем объект вида { openai: true, gemini: false, deepseek: null }
    res.json(results);
  }
  
}

module.exports = new SettingsController();