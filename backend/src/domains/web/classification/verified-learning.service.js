const prisma = require('../../../platform/database/prisma');
const CacheService = require('./cache.service');

function clean(value) {
  if (value === undefined || value === null) return null;
  const normalized = String(value).replace(/\s+/g, ' ').trim();
  return normalized || null;
}

function referenceData(item) {
  return {
    chineseName: clean(item.invoiceOriginalName || item.originalName),
    name: clean(item.productName),
    tnvedCode: clean(item.tnvedCode),
    additionalCode: clean(item.additionalCode),
    article: clean(item.article),
    model: clean(item.model),
    description31: clean(item.description31),
    marking: clean(item.marking),
    trademark: clean(item.trademark),
    manufacturer: clean(item.manufacturer),
    ccNumber: clean(item.ccNumber),
    ccDateFrom: item.ccDateFrom || null,
    ccDateTo: item.ccDateTo || null,
    dcNumber: clean(item.dcNumber),
    dcDateFrom: item.dcDateFrom || null,
    dcDateTo: item.dcDateTo || null,
    weightPerPiece: item.netWeightPerPiece ?? null
  };
}

function duplicateWhere(data) {
  return {
    tnvedCode: data.tnvedCode,
    name: data.name,
    description31: data.description31,
    chineseName: data.chineseName,
    additionalCode: data.additionalCode,
    article: data.article,
    model: data.model,
    marking: data.marking,
    trademark: data.trademark,
    manufacturer: data.manufacturer,
    ccNumber: data.ccNumber,
    ccDateFrom: data.ccDateFrom,
    ccDateTo: data.ccDateTo,
    dcNumber: data.dcNumber,
    dcDateFrom: data.dcDateFrom,
    dcDateTo: data.dcDateTo,
    weightPerPiece: data.weightPerPiece
  };
}

class VerifiedLearningService {
  constructor({ db = prisma, cache = CacheService, embeddings = null } = {}) {
    this.db = db;
    this.cache = cache;
    this.embeddings = embeddings;
  }

  async ensureProductReference(item) {
    if (item.productId) {
      const selected = await this.db.productReference.findUnique({ where: { id: Number(item.productId) } });
      if (selected) return { product: selected, created: false, selectedExisting: true };
    }

    const data = referenceData(item);
    const duplicate = await this.db.productReference.findFirst({ where: duplicateWhere(data) });
    if (duplicate) return { product: duplicate, created: false, selectedExisting: false };

    const product = await this.db.productReference.create({ data });
    return { product, created: true, selectedExisting: false };
  }

  async handleVerifiedItem(item) {
    const { product, created, selectedExisting } = await this.ensureProductReference(item);
    if (!product?.id) return null;

    await this.db.requestItem.update({
      where: { id: item.id },
      data: { productId: product.id, status: 'VERIFIED' }
    });

    await this._recordFeedback(item, product.id);

    const descriptionContext = [item.productName, item.description31, item.invoiceName]
      .map(clean)
      .filter(Boolean)
      .join(' ');
    const chineseContext = clean(item.invoiceOriginalName || item.originalName);

    await this.indexVerifiedObservation(item, product.id, { descriptionContext, chineseContext, includeImages: true });

    return { productId: product.id, created, selectedExisting };
  }

  async indexVerifiedObservation(item, productId, options = {}) {
    const descriptionContext = options.descriptionContext || [item.productName, item.description31, item.invoiceName]
      .map(clean)
      .filter(Boolean)
      .join(' ');
    const chineseContext = options.chineseContext || clean(item.invoiceOriginalName || item.originalName);
    await Promise.all([
      this._indexTextExample(item, productId, 'HISTORY_DESCRIPTION', descriptionContext),
      this._indexTextExample(item, productId, 'HISTORY_CHINESE_NAME', chineseContext),
      options.includeImages && item.photos?.length
        ? this.cache.linkImagesToProduct(item.photos, productId, descriptionContext)
        : Promise.resolve()
    ]);
  }

  async rebuildIndex({ includeImages = false, onProgress = null } = {}) {
    await this.db.$executeRaw`
      DELETE FROM "tnved_embeddings"
      WHERE source IN ('HISTORY_DESCRIPTION', 'HISTORY_CHINESE_NAME')
    `;
    const total = await this.db.requestItem.count({
      where: { status: 'VERIFIED', tnvedCode: { not: null }, productId: { not: null } }
    });
    let processed = 0;
    let cursor = null;

    while (processed < total) {
      const items = await this.db.requestItem.findMany({
        where: { status: 'VERIFIED', tnvedCode: { not: null }, productId: { not: null } },
        orderBy: { id: 'asc' },
        take: 200,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {})
      });
      if (!items.length) break;
      for (const item of items) {
        await this.indexVerifiedObservation(item, item.productId, { includeImages });
        processed += 1;
        if (onProgress) onProgress({ processed, total, itemId: item.id });
      }
      cursor = items.at(-1).id;
    }
    return { total, processed };
  }

  async _indexTextExample(item, productId, source, description) {
    if (!item.tnvedCode || !description) return;
    const existing = await this.db.tnvedEmbedding.findFirst({
      where: { code: item.tnvedCode, source, productReferenceId: productId, description },
      select: { id: true }
    });
    if (existing) return;

    const embeddings = this.embeddings || require('./vector.service');
    const vector = await embeddings.getEmbedding(description);
    if (!vector || vector.length !== 1536) return;
    await this.db.$executeRaw`
      INSERT INTO "tnved_embeddings" ("code", "description", "source", "embedding", "productReferenceId")
      VALUES (${item.tnvedCode}, ${description}, ${source}, ${JSON.stringify(vector)}::vector, ${productId})
    `;
  }

  async _recordFeedback(item, productId) {
    const latestAnalysis = await this.db.requestItemHistory.findFirst({
      where: { itemId: item.id, type: 'AI_ANALYSIS' },
      orderBy: { createdAt: 'desc' }
    });
    if (!latestAnalysis) return;
    const predictedCode = latestAnalysis.payload?.tnvedCode || null;
    const finalCode = item.tnvedCode || null;
    await this.db.requestItemHistory.create({
      data: {
        itemId: item.id,
        actor: 'MANAGER',
        actorName: item.managerId ? `USER_${item.managerId}` : null,
        type: 'AI_FEEDBACK',
        title: predictedCode === finalCode ? 'AI-код подтверждён' : 'AI-код исправлен',
        content: predictedCode === finalCode
          ? `Код ${finalCode} подтверждён менеджером.`
          : `Предварительный код ${predictedCode || 'не определён'} заменён на ${finalCode}.`,
        payload: {
          analysisHistoryId: latestAnalysis.id,
          predictedCode,
          finalCode,
          corrected: predictedCode !== finalCode,
          predictedDecision: latestAnalysis.payload?.decision || null,
          codeCandidates: latestAnalysis.payload?.codeCandidates || [],
          productId,
          verifiedObservation: {
            chineseName: item.invoiceOriginalName || item.originalName || null,
            invoiceName: item.invoiceName || null,
            photos: item.photos || [],
            description31: item.description31 || null,
            finalCode,
            productId
          }
        }
      }
    });
  }
}

module.exports = new VerifiedLearningService();
module.exports.VerifiedLearningService = VerifiedLearningService;
module.exports.referenceData = referenceData;
