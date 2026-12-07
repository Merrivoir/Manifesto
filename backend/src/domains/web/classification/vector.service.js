// modules/ai/vector.service.js
const AiFactory = require('../../../platform/ai/ai.factory');

class VectorService {
  constructor() {
    this.modelName = 'text-embedding-3-small';
    // 🔥 ИЗМЕНЕНО: Вызываем наш новый системный метод из фабрики
    this.embedder = null;
  }

  getEmbedder() {
    if (!this.embedder) this.embedder = AiFactory.createSystemEmbedding();
    return this.embedder;
  }

  // Векторизация одной строки текста
  async getEmbedding(text) {
    if (!text || typeof text !== 'string') return null;
    try {
      const vector = await this.getEmbedder().getEmbedding(text);
      return vector;
    } catch (e) {
      console.error('VectorService Error:', e.message);
      return null;
    }
  }

  // Векторизация массива текстов
  async getBatchEmbeddings(texts) {
      // Работает отлично, параллельная векторизация
      return Promise.all(texts.map(t => this.getEmbedding(t)));
  }
}

module.exports = new VectorService();
