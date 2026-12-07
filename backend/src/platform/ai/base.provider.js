// src/ai/providers/base.provider.js
class BaseAiProvider {
  constructor(config) {
    this.config = config;
  }

  // 1. Генерация текста (с поддержкой JSON режима)
  async generateText(systemPrompt, userQuery, jsonMode = false) {
    throw new Error('Method "generateText" not implemented');
  }

  // 2. Анализ картинок (Vision)
  async analyzeImage(systemPrompt, textContext, imagePaths) {
    throw new Error('Method "analyzeImage" not implemented');
  }

  // 3. Multi-turn dialogue with application tools.
  async runToolConversation(options) {
    throw new Error('Method "runToolConversation" not implemented');
  }

  async runToolConversationStream(options) {
    return this.runToolConversation(options);
  }
}

module.exports = BaseAiProvider;
