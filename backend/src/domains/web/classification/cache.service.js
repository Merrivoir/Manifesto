const imghash = require('imghash');
const fs = require('fs');
const path = require('path');
const prisma = require('../../../platform/database/prisma');

class CacheService {
  _createTrace(context) {
    return () => {};
  }

  //=================================================================================
  // ВСПОМОГАТЕЛЬНЫЕ МЕТОДЫ
  //=================================================================================
  // Получает хэш напрямую из MinIO (через Buffer) или локального диска
  async _getHash(rawPath) {
    if (!rawPath) return null;
    const trace = this._createTrace({
      operation: '_getHash',
      path: rawPath
    });
    trace('start', 'Старт вычисления хэша');
    
    const bucketName = process.env.MINIO_BUCKET_NAME || 'czh-uploads';
    const isMinio = process.env.STORAGE_PROVIDER === 'minio' && rawPath.includes(`/${bucketName}/`);
    trace('mode-selected', 'Определен режим хранилища', {
      isMinio,
      bucketName
    });

    if (isMinio) {
      // ☁️ MINIO MODE
      const { minioClient } = require('../../../platform/storage/minio.client');
      const objectName = rawPath.split(`/${bucketName}/`)[1];
      
      try {
        const stream = await minioClient.getObject(bucketName, objectName);
        
        // Читаем поток в оперативную память (Buffer)
        const buffer = await new Promise((resolve, reject) => {
          const chunks = [];
          stream.on('data', chunk => chunks.push(chunk));
          stream.on('end', () => resolve(Buffer.concat(chunks)));
          stream.on('error', reject);
        });
        
        // imghash отлично умеет работать с Buffer напрямую!
        const hash = await imghash.hash(buffer, 16);
        trace('done', 'Хэш вычислен из MinIO', {
          objectName,
          hashPrefix: hash.substring(0, 8)
        });
        return hash;
      } catch (e) {
        console.warn(`[CacheService] ⚠️ Ошибка чтения из MinIO для хэша: ${e.message}`);
        trace('error', 'Ошибка чтения/хэширования MinIO объекта', {
          message: e.message,
          objectName
        });
        return null;
      }
    } else {
      // 📁 LOCAL MODE (Оставляем для старого сервера)
      const projectRoot = process.cwd();
      const cleanPath = String(rawPath).replace(/^\/?/, ''); 
      
      let fullPath = path.resolve(projectRoot, cleanPath);
      if (!fs.existsSync(fullPath)) {
        fullPath = path.resolve(projectRoot, 'uploads', path.basename(cleanPath));
      }
      if (fs.existsSync(fullPath)) {
        const hash = await imghash.hash(fullPath, 16);
        trace('done', 'Хэш вычислен из локального файла', {
          fullPath,
          hashPrefix: hash.substring(0, 8)
        });
        return hash;
      }
      trace('file-missing', 'Локальный файл не найден для хэширования', { fullPath });
      return null;
    }
  }

  //=================================================================================
  // ОСНОВНЫЕ МЕТОДЫ
  //=================================================================================
  async getImageData(filePath) {
    const trace = this._createTrace({
      operation: 'getImageData',
      filePath
    });
    try {
      trace('start', 'Старт получения записи кэша по изображению');
      const hash = await this._getHash(filePath);
      if (!hash) return null;
      trace('hash-done', 'Хэш вычислен', { hashPrefix: hash.substring(0, 8) });

      const record = await prisma.AiCache.findUnique({
        where: { imageHash: hash }
      });
      trace('done', 'Запись кэша получена', {
        exists: !!record,
        cacheId: record?.id || null
      });
      return { hash, record };
    } catch (e) {
      console.error(`❌ Hash Error: ${e.message}`);
      trace('error', 'Ошибка getImageData', { message: e.message });
      return null;
    }
  }

  // ГАРАНТИРУЕТ запись в БД (Raw Upsert за один проход)
  async ensureImageRecord(filePath, itemId = null) {
    const trace = this._createTrace({
      operation: 'ensureImageRecord',
      itemId,
      filePath
    });
    try {
      trace('start', 'Старт ensureImageRecord');
      // Вызываем наш новый умный хэшер
      const hash = await this._getHash(filePath);
      if (!hash) return null;
      trace('hash-done', 'Хэш вычислен', {
        hashPrefix: hash.substring(0, 8)
      });

      trace('upsert-start', 'Старт raw upsert ai_caches');

      const rawRecords = await prisma.$queryRaw`
        INSERT INTO "ai_caches" (
          "imageHash", "sourceItemId", "metadata", "updatedAt"
        ) VALUES (
          ${hash}, ${itemId}, ${JSON.stringify({ status: 'PENDING' })}::jsonb, NOW()
        )
        ON CONFLICT ("imageHash") 
        DO UPDATE SET 
          "imageHash" = "ai_caches"."imageHash"
        RETURNING 
          "id", "imageHash", "sourceItemId", "productId", "visualDescription", 
          "embedding"::text, "metadata";
      `;

      if (!rawRecords || rawRecords.length === 0) {
        throw new Error("База данных не вернула запись после Upsert");
      }
      trace('upsert-done', 'Raw upsert выполнен', {
        recordsReturned: rawRecords.length
      });

      const record = rawRecords[0];

      if (record.embedding) {
        record.embedding = JSON.parse(record.embedding);
      }

      trace('done', 'ensureImageRecord завершен', {
        cacheId: record.id,
        hasDescription: !!record.visualDescription,
        hasEmbedding: !!record.embedding
      });

      return { hash, record };
    } catch (e) {
      console.error(`❌ Cache Ensure Error (Raw): ${e.message}`);
      trace('error', 'Ошибка ensureImageRecord', {
        message: e.message
      });
      return null;
    }
  }

  //=================================================================================
  // БИЗНЕС-ЛОГИКА
  //=================================================================================
  async linkImagesToProduct(photoPaths, productId, itemContext = "") {
    if (!photoPaths?.length || !productId) return;
    const trace = this._createTrace({
      operation: 'linkImagesToProduct',
      productId,
      photosCount: photoPaths.length
    });
    trace('start', 'Старт линковки фото к товару');
    console.log(`🔗 [Cache.Service] Linking ${photoPaths.length} photos to Product #${productId}`);

    for (const rawPath of photoPaths) {
      trace('photo-start', 'Обработка фото для линковки', { rawPath });
      const result = await this.ensureImageRecord(rawPath, null);
        
      if (!result || !result.hash) {
          console.warn(`Skipping missing file: ${rawPath}`);
          trace('photo-skip', 'Пропуск фото: не удалось получить hash/record', { rawPath });
          continue; 
      }

      const { hash, record } = result;

      try {
        await prisma.$executeRaw`
          UPDATE "ai_caches" 
          SET "productId" = ${productId}, "updatedAt" = NOW()
          WHERE "imageHash" = ${hash};
        `;

        const hasVector = record.embedding || (record.visualDescription && record.visualDescription.length > 0);
            
        if (!hasVector) {
          console.log(`🧠 [Auto-Train] Запуск фонового обучения для ${hash.substring(0,6)}...`);
          trace('auto-train-start', 'Запуск backgroundEnrichImage', {
            hashPrefix: hash.substring(0, 8),
            rawPath
          });
          const AiService = require('./ai.service'); 
          
          // ВАЖНО: Мы передаем rawPath (строку из БД) в AiService
          AiService.backgroundEnrichImage(rawPath, hash, itemContext)
            .catch(e => console.error("Enrich Error:", e.message));
        } else {
          console.log(`✅ [Auto-Train] Пропуск: Картинка ${hash.substring(0,6)} уже имеет вектор.`);
          trace('auto-train-skip', 'Пропуск auto-train: вектор/описание уже есть', {
            hashPrefix: hash.substring(0, 8)
          });
        }
      } catch (dbError) {
        console.error(`Link error:`, dbError.message);
        trace('photo-error', 'Ошибка линковки фото к продукту', {
          rawPath,
          message: dbError.message
        });
      }
    }
    trace('done', 'Линковка фото к товару завершена');
  }

  async updateCacheSource(photoPaths, newItemId) {
    if (!photoPaths || photoPaths.length === 0) return;
    const trace = this._createTrace({
      operation: 'updateCacheSource',
      newItemId,
      photosCount: photoPaths.length
    });
    trace('start', 'Старт relink sourceItemId');
    console.log(`🔄 [Cache] Relinking photos to Item #${newItemId}...`);

    for (const rawPath of photoPaths) {
      const hash = await this._getHash(rawPath);
      if (!hash) {
        trace('photo-skip', 'Пропуск фото при relink: hash не вычислен', { rawPath });
        continue;
      }

      try {
          await prisma.$executeRaw`
            UPDATE "ai_caches" 
            SET "sourceItemId" = ${newItemId}, "updatedAt" = NOW()
            WHERE "imageHash" = ${hash};
          `;
          trace('photo-done', 'sourceItemId обновлен для фото', {
            hashPrefix: hash.substring(0, 8)
          });
      } catch (e) {
          console.warn(`⚠️ Relink failed: ${e.message}`);
          trace('photo-error', 'Ошибка relink фото', {
            hashPrefix: hash.substring(0, 8),
            message: e.message
          });
      }
    }
    trace('done', 'Relink sourceItemId завершен');
  }

  async updateImageAnalysis(hash, { description, vector, meta }) {
    if (!hash) return;
    const trace = this._createTrace({
      operation: 'updateImageAnalysis',
      hashPrefix: hash.substring(0, 8)
    });
    trace('start', 'Старт updateImageAnalysis', {
      hasDescription: !!description,
      vectorLength: vector?.length || 0
    });
    if (!vector || vector.length !== 1536) {
      console.warn(`[💾 DB] Отмена записи: неверный размер вектора.`);
      trace('invalid-vector', 'Отмена записи: вектор невалидной длины');
      return;
    }

    try {
      const vectorString = JSON.stringify(vector);
      trace('db-update-start', 'Старт SQL update ai_caches');
      await prisma.$executeRaw`
        UPDATE "ai_caches"
        SET 
          "visualDescription" = ${description},
          "embedding" = ${vectorString}::vector, 
          "metadata" = ${JSON.stringify({ ...meta, status: 'DONE' })}::jsonb,
          "updatedAt" = NOW()
        WHERE "imageHash" = ${hash};
      `;
      trace('done', 'updateImageAnalysis завершен', {
        status: 'DONE'
      });
    } catch (e) {
      console.error(`[❌ DB] Ошибка сохранения Raw SQL:`, e.message);
      trace('error', 'Ошибка updateImageAnalysis', {
        message: e.message
      });
    }
  }

  async searchByText(query) {
    try {
        return await prisma.$queryRaw`
          SELECT * FROM "ai_caches"
          WHERE "visualDescription" ILIKE ${`%${query}%`}
          LIMIT 5
        `;
    } catch(e) { return [] }
  }
}

module.exports = new CacheService();