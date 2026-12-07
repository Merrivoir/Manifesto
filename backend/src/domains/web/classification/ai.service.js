// modules/ai/AiService.js
const AiFactory = require('../../../platform/ai/ai.factory');
const { getAiConfig } = require('./user-ai-config.service'); 
const vectorService = require('./vector.service');
const prisma = require('../../../platform/database/prisma');
const CacheService = require('./cache.service');
const researchService = require('./tnved-research.service');
const { DECISION, buildRecognition } = require('./precedent-ranking.service');
const path = require('path');
const fs = require('fs');

class AiService {
  _shortText(value, max = 180) {
    if (!value) return null;
    const normalized = String(value).replace(/\s+/g, ' ').trim();
    if (normalized.length <= max) return normalized;
    return `${normalized.slice(0, max)}...`;
  }

  // ===========================================================================
  // ГЛАВНЫЙ МЕТОД: Анализ входящей позиции
  // ===========================================================================
  // 🔥 ИЗМЕНЕНО: Теперь вместо modelId мы принимаем userId
  async analyzeItem(item, userId) {
    const { fullTextContext, physicalImagePaths } = await this._prepareContext(item);
    const visualDataList = await this._processImagesPipeline(userId, physicalImagePaths, fullTextContext, item.id);
    const imageDescriptions = visualDataList.map(v => v.description).filter(Boolean);
    const exactCandidates = visualDataList
      .map((entry, index) => entry?.productMatch?.tnvedCode ? {
        code: entry.productMatch.tnvedCode,
        description: entry.productMatch.description31,
        source: 'EXACT_IMAGE',
        signal: `EXACT_IMAGE_${index + 1}`,
        productReferenceId: entry.productMatch.id,
        linkedProductName: entry.productMatch.name,
        similarity: 1
      } : null)
      .filter(Boolean);

    const searchInputs = visualDataList
      .map((entry, index) => entry.vector ? {
        vector: entry.vector,
        signal: `VISUAL_IMAGE_${index + 1}`
      } : null)
      .filter(Boolean);

    const textSignals = [
      { text: item.invoiceOriginalName, signal: 'CHINESE_NAME' },
      { text: item.invoiceName, signal: 'INVOICE_NAME' }
    ].filter(entry => String(entry.text || '').trim());
    const textVectors = await Promise.all(textSignals.map(async entry => ({
      signal: entry.signal,
      vector: await vectorService.getEmbedding(String(entry.text).trim())
    })));
    searchInputs.push(...textVectors.filter(entry => entry.vector));

    const candidatesArrays = await Promise.all(searchInputs.map(entry =>
      this._findPrecedentCandidates(entry.vector, entry.signal)
    ));
    const candidates = [...exactCandidates, ...candidatesArrays.flat()];
    const recognition = buildRecognition(candidates);

    console.log('🎯 [AI] Консенсус верифицированных прецедентов', {
      itemId: item.id,
      decision: recognition.decision,
      predictedCode: recognition.predictedCode,
      score: recognition.calibratedConfidence,
      margin: recognition.margin,
      sourceAgreement: recognition.sourceAgreement
    });

    if (recognition.decision !== DECISION.RESEARCH_REVIEW) {
      return this._buildPrecedentRecognitionResult(item, recognition, candidates);
    }

    let research = null;
    try {
      research = await researchService.research({
        chineseName: item.invoiceOriginalName,
        invoiceName: item.invoiceName,
        visualDescriptions: imageDescriptions,
        baseCandidates: recognition.codeCandidates
      }, userId);
    } catch (error) {
      console.warn(`⚠️ [TNVED Research] Исследование позиции ${item.id} не завершено: ${error.message}`);
      research = {
        decision: DECISION.RESEARCH_REVIEW,
        primaryCandidate: recognition.predictedCode ? {
          code: recognition.predictedCode,
          supportLevel: 'WEAK',
          reasoning: ['Недостаточно прецедентов; автоматическое решение запрещено.'],
          assumptions: []
        } : null,
        alternatives: [],
        summary: 'Требуется ручной подбор кода менеджером.',
        error: error.message
      };
    }

    return this._buildResearchRecognitionResult(item, recognition, candidates, research);
  }

  // ===========================================================================
  // ДОПОЛНИТЕЛЬНЫЙ МЕТОД: Фоновое обновление кэша
  // ===========================================================================
  // 🔥 ИЗМЕНЕНО: Добавили userId (по умолчанию null для системных фоновых задач)
  async backgroundEnrichImage(path, hash, context, userId = null) {
    try {
      console.log(`\n[🧠 AI] Начинаем фоновый анализ картинки (${hash.substring(0,6)})...`);
      
      // 🔥 ИЗМЕНЕНО: Получаем конфиг и создаем провайдера
      const visionConfig = await getAiConfig(userId, 'VISION');
      const provider = AiFactory.createFromConfig(visionConfig);
        
      // 1. Vision (Передаем промпт)
      const analysis = await provider.analyzeImage(visionConfig.prompt, context, [path]);
      
      const desc = analysis.visual_description;
      
      if (!desc) {
         console.warn(`[⚠️ AI] Vision не вернул описание! Вот что пришло:`, analysis);
         return;
      }
      
      // ... (остальной код векторизации и сохранения без изменений)
      const vec = await vectorService.getEmbedding(desc);
      if (!vec || vec.length !== 1536) return;

      const CacheService = require('./cache.service');
      await CacheService.updateImageAnalysis(hash, {
        description: desc,
        vector: vec,
        meta: { source: 'AUTO_ENRICHMENT' }
      });

    } catch (e) {
      console.error(`❌ [Learning Error]:`, e.message);
    }
  }

  // ===========================================================================
  // PIPELINE ОБРАБОТКИ КАРТИНОК
  // ===========================================================================
  // 🔥 ИЗМЕНЕНО: Принимаем userId
  async _processImagesPipeline(userId, imagePaths, textContext, itemId) {
    if (!imagePaths?.length) {
      return [];
    }

    // 🔥 ИЗМЕНЕНО: Вытягиваем конфиг ОДИН РАЗ перед циклом для оптимизации
    const visionConfig = await getAiConfig(userId, 'VISION');
    const provider = AiFactory.createFromConfig(visionConfig);

    const promises = imagePaths.map(async (path) => {
      let currentHash = null;

      try {
        const cacheData = await CacheService.ensureImageRecord(path, itemId);
        if (!cacheData) {
          return null;
        }
        
        currentHash = cacheData.hash;
        const record = cacheData.record;

        if (record.productId) {
          const product = await prisma.productReference.findUnique({
            where: { id: record.productId }
          });
          if (product && product.tnvedCode) {
            console.log(`⚡ [AI] Cache hit по фото для item ${itemId}: ${product.name} (${product.tnvedCode})`);
            return { 
              description: record.visualDescription, 
              vector: record.embedding,
              productMatch: product
            };
          }
        }

        if (record.visualDescription && record.embedding && record.embedding.length === 1536) {
          console.log('♻️ [AI] Визуальное описание из кэша', {
            itemId,
            visualDescription: this._shortText(record.visualDescription)
          });
          return { description: record.visualDescription, vector: record.embedding };
        }

        let description = record.visualDescription;
        let rawAnalysis = record.metadata?.raw; 

        if (!description) {
           console.log(`[🤖 API] Запрашиваем Vision для описания... модель: ${visionConfig.model}`);
           // 🔥 ИЗМЕНЕНО: Передаем кастомный промпт
           const analysis = await provider.analyzeImage(visionConfig.prompt, textContext, [path]);
           description = analysis.visual_description;
           rawAnalysis = analysis;
        }

        if (description) {
          console.log('🖼️ [AiService] Визуальное описание по фото', {
            itemId,
            visualDescription: this._shortText(description)
          });
          const vector = await vectorService.getEmbedding(description);

          if (!vector || vector.length !== 1536) return null;

          await CacheService.updateImageAnalysis(currentHash, {
            description,
            vector,
            meta: { provider: visionConfig.model, raw: rawAnalysis } // Сохраняем имя модели
          });

          return { description, vector };
        }

      } catch (e) {
        console.error(`❌ Ошибка фото ${path}:`, e.message);
        return null;
      }
    });

    const results = await Promise.all(promises);
    return results.filter(item => item !== null && (item.productMatch || item.vector));
  }

  // ===========================================================================
  // ПОИСК КАНДИДАТОВ (Knowledge Base)
  // ===========================================================================
  async _findPrecedentCandidates(vector, signal = 'TEXT') {
    if (!vector) return [];

    try {
      const textQuery = prisma.$queryRaw`
        SELECT
          t.code,
          t.description,
          t.source,
          t."productReferenceId",
          (1 - (t.embedding <=> ${vector}::vector)) as similarity,
          p."name" as "linkedProductName"
        FROM "tnved_embeddings" t
        LEFT JOIN "ProductReference" p ON t."productReferenceId" = p.id
        WHERE t.source IN ('HISTORY', 'HISTORY_DESCRIPTION', 'HISTORY_CHINESE_NAME')
        AND t."productReferenceId" IS NOT NULL
        AND (1 - (t.embedding <=> ${vector}::vector)) > 0.35
        ORDER BY similarity DESC LIMIT 15;
      `;

      const visualQuery = prisma.$queryRaw`
        SELECT
          p."tnvedCode" as code,
          c."visualDescription" as description,
          'VISUAL_MATCH' as source,
          c."productId" as "productReferenceId",
          (1 - (c.embedding <=> ${vector}::vector)) as similarity,
          p."name" as "linkedProductName"
        FROM "ai_caches" c
        JOIN "ProductReference" p ON c."productId" = p.id
        WHERE c."productId" IS NOT NULL
        AND p."tnvedCode" IS NOT NULL
        AND (1 - (c.embedding <=> ${vector}::vector)) > 0.35
        ORDER BY similarity DESC LIMIT 15;
      `;

      const [textCandidates, visualCandidates] = await Promise.all([textQuery, visualQuery]);
      return [...textCandidates, ...visualCandidates].map(candidate => ({ ...candidate, signal }));

    } catch (e) {
      console.error('Precedent Search Error:', e.message);
      return [];
    }
  }


  // ===========================================================================
  // ОПРЕДЕЛЕНИЕ КАТЕГОРИИ ТОВАРА ПО ФОТО (для телеграм бота)
  // ===========================================================================
  async estimateCategoryAndPrice(imagePath, textContext, userId) {
    // 1. Наша "рыба" - хардкод категорий и цен за кг
    const PRICING_TABLE = {
      "ОДЕЖДА_И_ТЕКСТИЛЬ": { pricePerKg: 4.5, name: "Одежда и текстиль" },
      "ЭЛЕКТРОНИКА": { pricePerKg: 7.0, name: "Электроника" },
      "ОБУВЬ": { pricePerKg: 6.0, name: "Обувь" },
      "ХРУПКОЕ": { pricePerKg: 8.5, name: "Хрупкие товары (стекло, керамика)" },
      "ОБЩИЙ_ГРУЗ": { pricePerKg: 3.5, name: "Хозтовары, пластик, металл" }
    };

    // 2. Получаем конфиг Vision (используем твой существующий механизм)
    const visionConfig = await getAiConfig(null, 'VISION'); 
    const provider = AiFactory.createFromConfig(visionConfig);

    // 3. Формируем жесткий системный промпт для классификации
    const prompt = `
      Ты логистический AI-агент. Внимательно изучи фотографию товара.
        Контекст от клиента: "${textContext || 'Нет описания'}"
        
        Твоя задача:
        1. Максимально подробно описать товар (что это, из чего сделано, выглядит ли хрупким).
        2. Отнести товар СТРОГО к одной из категорий: ${Object.keys(PRICING_TABLE).join(', ')}.

        Верни ТОЛЬКО валидный JSON:
        {
            "detailed_description": "подробное визуальное описание",
            "category": "ВЫБРАННАЯ_КАТЕГОРИЯ",
            "confidence": 0.95
        }
    `;

    try {
      const aiResponse = await provider.analyzeImage(prompt, '', [imagePath]);
        
      let result;
      // Защита: проверяем, не пришла ли нам битая строка "[object Object]"
      if (typeof aiResponse === 'string' && aiResponse !== "[object Object]") {
        try {
          result = JSON.parse(aiResponse);
        } catch (parseErr) {
          console.error("❌ Ошибка парсинга JSON от ИИ. Сырой ответ:", aiResponse);
          throw new Error("Invalid JSON from AI");
        }
      } else if (typeof aiResponse === 'object' && aiResponse !== null) {
        result = aiResponse;
      } else {
        console.error("❌ Неизвестный формат ответа от ИИ:", aiResponse);
        throw new Error("Bad response format");
      }

      const matchedCategory = PRICING_TABLE[result.category] ? result.category : "ОБЩИЙ_ГРУЗ";
      const pricing = PRICING_TABLE[matchedCategory];

      return {
        categoryKey: matchedCategory,
        categoryName: pricing.name,
        pricePerKg: pricing.pricePerKg,
        detailedDescription: result.detailed_description || "Описание не сгенерировано.",
        confidence: result.confidence || 0
      };

    } catch (e) {
      console.error("⚠️ Ошибка при оценке категории для бота:", e.message);
      return { 
        categoryKey: "ОБЩИЙ_ГРУЗ", 
        pricePerKg: 3.5, 
        categoryName: "Общий груз",
        detailedDescription: "Не удалось проанализировать изображение из-за ошибки ИИ."
      };
    }
  }

  async recognizeCompanyCard(filePath, userId) {
    const visionConfig = await getAiConfig(userId, 'VISION');
    const provider = AiFactory.createFromConfig(visionConfig);
    const prompt = `
      Ты распознаешь карточку предприятия для логистической сделки.
      Извлеки только достоверные данные. Если поля нет или ты не уверен, верни null.
      Верни строго JSON без markdown:
      {
        "companyName": "полное наименование компании",
        "inn": "ИНН/БИН/регистрационный номер",
        "legalAddress": "юридический адрес",
        "contactName": "контактное лицо",
        "phone": "телефон",
        "email": "email"
      }
    `;

    try {
      const aiResponse = await provider.analyzeImage(prompt, '', [filePath]);
      let result = aiResponse;

      if (typeof aiResponse === 'string') {
        result = JSON.parse(aiResponse.replace(/```json|```/g, '').trim());
      }

      if (!result || typeof result !== 'object') return {};

      return {
        companyName: result.companyName || null,
        inn: result.inn || null,
        legalAddress: result.legalAddress || null,
        contactName: result.contactName || null,
        phone: result.phone || null,
        email: result.email || null
      };
    } catch (error) {
      console.warn('[AI] Company card recognition failed:', error.message);
      return {};
    }
  }

  // ===========================================================================
  // --- Вспомогательные методы ---
  // ===========================================================================

  async _prepareContext(item) {
    const contextParts = [];
    if (item.invoiceName && item.invoiceName.trim()) contextParts.push(`Название: ${item.invoiceName.trim()}`);
    if (item.invoiceOriginalName && item.invoiceOriginalName.trim()) contextParts.push(`Оригинальное название: ${item.invoiceOriginalName.trim()}`);
    
    console.log('Данные из инвойса', item.invoiceName?.trim(), item.invoiceOriginalName?.trim());

    const projectRoot = process.cwd();
    const photos = item.photos || [];
    const MAX_PHOTOS = 10;
    
    // Массив путей, которые мы передадим дальше
    const validImagePaths = [];

    console.log('Количество фотографий', photos.length);

    const bucketName = process.env.MINIO_BUCKET_NAME || 'czh-uploads';
    const isMinio = process.env.STORAGE_PROVIDER === 'minio';

    for (const photoObj of photos) {
      const dbPath = typeof photoObj === 'string' ? photoObj : photoObj.url; 
      if (!dbPath) continue;

      // ==========================================
      // ПРОПУСКАЕМ ПУТЬ ДАЛЬШЕ В ЗАВИСИМОСТИ ОТ ХРАНИЛИЩА
      // ==========================================
      if (isMinio && dbPath.includes(`/${bucketName}/`)) {
        // Если облако — просто отдаем сырой путь. 
        // CacheService и OpenAI сами скачают файл в память!
        validImagePaths.push(dbPath);
      } else {
        // Если локально — проверяем, существует ли файл на диске
        const cleanPath = dbPath.replace(/^\/?/, ''); 
        let fullPath = path.resolve(projectRoot, cleanPath);
        
        if (!fs.existsSync(fullPath)) {
          fullPath = path.resolve(projectRoot, 'uploads', path.basename(cleanPath));
        }
        
        if (fs.existsSync(fullPath)) {
          validImagePaths.push(fullPath);
        }
      }

      if (validImagePaths.length >= MAX_PHOTOS) break;
    }

    return {
      fullTextContext: contextParts.join('\n'),
      physicalImagePaths: validImagePaths // Оставляем старое название переменной, чтобы не ломать analyzeItem
    };
  }

  async _buildPrecedentRecognitionResult(item, recognition, candidates) {
    const bestReference = recognition.referenceCandidates[0] || null;
    const canLink = recognition.decision === DECISION.AUTO_ACCEPT && bestReference?.productReferenceId;
    const product = canLink
      ? await prisma.productReference.findUnique({ where: { id: bestReference.productReferenceId } })
      : null;
    const effectiveRecognition = recognition.decision === DECISION.AUTO_ACCEPT && !product
      ? { ...recognition, decision: DECISION.BASE_REVIEW }
      : recognition;
    const productName = product?.name
      || bestReference?.productName
      || item.productName
      || item.invoiceName
      || item.invoiceOriginalName
      || 'ТОВАР';
    const description = product?.description31 || bestReference?.description31 || null;
    const supportCount = recognition.codeCandidates[0]?.supportingReferenceIds?.length || 0;
    const reasoning = effectiveRecognition.decision === DECISION.AUTO_ACCEPT
      ? `Код выбран по консенсусу ${supportCount} верифицированных прецедентов; итоговый score ${recognition.calibratedConfidence}, отрыв ${recognition.margin}.`
      : `База предложила код ${recognition.predictedCode}, но evidence недостаточно для автопринятия. Требуется проверка менеджера.`;

    return {
      aiResult: {
        selection: {
          code: recognition.predictedCode,
          confidence: recognition.calibratedConfidence,
          matched_id: product?.id || null
        },
        analysis: {
          reasoning,
          weight_kg: product?.weightPerPiece || null,
          regulatory_docs: null,
          missing_info: null
        },
        attributes: {
          name: productName,
          material: null,
          function: null,
          specs: description,
          brand: product?.trademark || null,
          model: product?.model || null
        }
      },
      modelId: 'PRECEDENT_CONSENSUS',
      candidates: candidates.sort((a, b) => Number(b.similarity) - Number(a.similarity)).slice(0, 30),
      suggestedProductId: product?.id || null,
      recognition: effectiveRecognition,
      meta: {
        recognition: effectiveRecognition,
        source: 'VERIFIED_PRECEDENT_CONSENSUS',
        embeddingModel: vectorService.modelName || 'text-embedding-3-small'
      }
    };
  }

  _buildResearchRecognitionResult(item, recognition, candidates, research) {
    const primary = research?.primaryCandidate || null;
    const code = primary?.code || recognition.predictedCode || null;
    const reasoning = primary?.reasoning?.join(' ') || research?.summary || 'Требуется ручной подбор кода.';
    return {
      aiResult: {
        selection: {
          code,
          confidence: null,
          matched_id: null
        },
        analysis: {
          reasoning,
          weight_kg: null,
          regulatory_docs: primary?.supportingReferences?.join('\n') || null,
          missing_info: primary?.assumptions?.join('; ') || null
        },
        attributes: {
          name: item.productName || item.invoiceName || item.invoiceOriginalName || 'ТОВАР',
          material: null,
          function: null,
          specs: research?.summary || null,
          brand: null,
          model: null
        }
      },
      modelId: research?.model || 'TNVED_RESEARCH',
      candidates: candidates.sort((a, b) => Number(b.similarity) - Number(a.similarity)).slice(0, 30),
      suggestedProductId: null,
      recognition: { ...recognition, decision: DECISION.RESEARCH_REVIEW, predictedCode: code },
      research,
      meta: {
        recognition: { ...recognition, decision: DECISION.RESEARCH_REVIEW, predictedCode: code },
        research,
        source: 'TNVED_RESEARCH'
      }
    };
  }

  _buildCacheMatchResult(product, customReason, customSource) {
    return {
      aiResult: {
        selection: {
          code: product.tnvedCode,
          confidence: 0.99,
          matched_id: product.id,
        },
        analysis: {
          reasoning: customReason || `Товар "${product.name}" мгновенно распознан по фотографии из базы.`,
          weight_kg: product.weightPerPiece || null,
          regulatory_docs: null,
          missing_info: null,
        },
        attributes: {
          name: product.name,
          material: null,
          function: null,
          specs: product.description31,
          brand: product.trademark,
          model: product.model,
        }
      },
      modelId: 'CACHE_MATCH',
      candidates: [],
      suggestedProductId: product.id,
      meta: { source: customSource || 'INSTANT_CACHE_MATCH' }
    };
  }

  _determineLinkId(aiResult, candidates) {
    if (aiResult?.selection?.matched_id) return aiResult.selection.matched_id;
    const bestMatch = candidates.find(c => 
      c.code === aiResult?.selection?.code && 
      (c.source === 'HISTORY' || c.source === 'PRODUCT') && 
      c.productReferenceId
    );
    return bestMatch ? bestMatch.productReferenceId : null;
  }

}

module.exports = new AiService();
