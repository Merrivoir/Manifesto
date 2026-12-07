// src/ai/providers/ai.factory.js
const UniversalAiProvider = require('./universal.provider');

class AiFactory {
  
  /**
   * Создает экземпляр провайдера на основе пользовательских настроек
   * @param {Object} config - Объект из configResolver: { provider, apiKey, model }
   */
  static createFromConfig(config) {
    const { provider, apiKey, model, gatewayUrl, thinkingMode } = config;

    if (!apiKey) throw new Error(`[AiFactory] Отсутствует ключ: ${provider}`);

    // Формируем базовый конфиг
    const providerConfig = {
      provider: provider, 
      apiKey: apiKey,
      modelName: model,
      thinkingMode,
    };

    // =========================================================
    // НАСТРОЙКИ AI ШЛЮЗА И БАЗОВЫХ URL
    // =========================================================
    if (gatewayUrl) {
      if (gatewayUrl.includes('cloudflare.com')) {
        const cfProvider = provider === 'gemini' ? 'google-ai-studio' : provider;
        providerConfig.baseURL = `${gatewayUrl.replace(/\/$/, '')}/${cfProvider}`;
      } else {
        providerConfig.baseURL = gatewayUrl;
      }
    } else {
      // Если шлюза нет, задаем родные URL для OpenAI-совместимых альтернатив
      switch (provider) {
        case 'deepseek':
          providerConfig.baseURL = 'https://api.deepseek.com';
          break;
        case 'qwen':
          // Официальный API Alibaba Cloud (Tongyi Qianwen)
          providerConfig.baseURL = 'https://dashscope.aliyuncs.com/compatible-mode/v1'; 
          break;
        case 'mistral':
          providerConfig.baseURL = 'https://api.mistral.ai/v1';
          break;
      }
    }

    // Привязываем настройки безопасности для Gemini
    if (provider === 'gemini') {
      providerConfig.safetySettings = [
        { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
      ];
    }

    return new UniversalAiProvider(providerConfig);
  }

  /**
   * Системный провайдер СТРОГО для векторизации (Embeddings).
   * Векторизация всегда должна делаться одной моделью для консистентности базы!
   */
  static createSystemEmbedding() {
    if (!process.env.OPENAI_API_KEY) {
      throw new Error("[AiFactory] Отсутствует системный OPENAI_API_KEY для векторизации");
    }

    const providerConfig = {
      provider: 'openai',
      apiKey: process.env.OPENAI_API_KEY,
      modelName: 'text-embedding-3-small' // Стандарт де-факто для векторов
    };

    // Применяем логику шлюза и для системных векторов тоже
    const gatewayUrl = process.env.AI_GATEWAY_URL;
    if (gatewayUrl) {
      if (gatewayUrl.includes('cloudflare.com')) {
        providerConfig.baseURL = `${gatewayUrl.replace(/\/$/, '')}/openai`;
      } else {
        providerConfig.baseURL = gatewayUrl;
      }
    }

    return new UniversalAiProvider(providerConfig);
  }
}

module.exports = AiFactory;
