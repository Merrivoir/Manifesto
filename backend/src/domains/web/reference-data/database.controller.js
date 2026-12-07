const prisma = require('../../../platform/database/prisma');
const ExcelJS = require('exceljs');
const fs = require('fs'); 

// --- ХЕЛПЕРЫ ---
const parseDate = (value) => {
    if (!value) return null;
    if (typeof value === 'object' && !(value instanceof Date)) {
        if (value.result) value = value.result;
        else if (value.text) value = value.text;
    }
    if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
    
    let date;
    const strValue = String(value).trim();
    if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(strValue)) {
        const parts = strValue.split('.');
        date = new Date(`${parts[2]}-${parts[1]}-${parts[0]}`);
    } else {
        date = new Date(value);
    }
    return isNaN(date.getTime()) ? null : date;
};

const parseFloatSafe = (incomingValue) => {
    let value = incomingValue;
    if (value && typeof value === 'object') {
        if (value.result !== undefined) value = value.result;
        else if (value.text !== undefined) value = value.text;
    }
    if (value === null || value === undefined) return null;
    if (typeof value === 'number' && !isNaN(value)) return value;
    const clean = String(value).replace(',', '.').replace(/[^0-9.-]/g, '');
    const num = parseFloat(clean);
    return isNaN(num) ? null : num;
};


class DatabaseController {

  // 1. ИМПОРТ (Оптимизированный In-Memory Diffing + createMany)
  async importReference(req, res) {
    try {
      if (!req.file) return res.status(400).json({ error: 'Файл не загружен' });

      console.log('📦 Запуск умного импорта...');

      // --- ШАГ 1: Собираем слепок текущей базы ---
      // Выбираем только поля, нужные для поиска дублей, чтобы не тратить память
      const existingRecords = await prisma.productReference.findMany({
        select: { tnvedCode: true, name: true, description31: true }
      });

      // Функция нормализации (удаляет двойные пробелы, переводит в нижний регистр)
      const makeHash = (code, name, desc) => {
        const cleanCode = code ? String(code).trim().toLowerCase() : '';
        const cleanName = name ? String(name).replace(/\s+/g, ' ').trim().toLowerCase() : '';
        const cleanDesc = desc ? String(desc).replace(/\s+/g, ' ').trim().toLowerCase() : '';
        return `${cleanCode}:::${cleanName}:::${cleanDesc}`;
      };

      // Создаем Set для мгновенной проверки (O(1))
      const existingHashes = new Set();
      existingRecords.forEach(r => existingHashes.add(makeHash(r.tnvedCode, r.name, r.description31)));
      
      console.log(`🗄 В базе сейчас записей: ${existingHashes.size}`);

      // --- ШАГ 2: Читаем Excel ---
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.readFile(req.file.path);
      
      let worksheet = workbook.worksheets[0];
      if (!worksheet) {
        worksheet = workbook.getWorksheet(1);
      }
      
      const rowsToInsert = [];
      let skippedCount = 0;

      worksheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return; // Пропуск шапки

        // Читаем ключевые поля для проверки
        const tnvedCode = row.getCell(5).text || null;
        const name = row.getCell(6).text || null;
        const description31 = row.getCell(7).text || null;

        const hash = makeHash(tnvedCode, name, description31);

        // --- ШАГ 3: Проверка на дубликат ---
        if (existingHashes.has(hash)) {
            skippedCount++;
            return; // Пропускаем строку, она уже есть в БД (или добавлена ранее из этого же файла)
        }

        // Если это новинка — добавляем в массив и обновляем Set (защита от дублей ВНУТРИ самого Excel)
        existingHashes.add(hash);
        
        rowsToInsert.push({
            chineseName:    row.getCell(1).text || null,
            additionalCode: row.getCell(2).text || null,
            article:        row.getCell(3).text || null,
            model:          row.getCell(4).text || null,
            tnvedCode:      tnvedCode,
            name:           row.getCell(6).text || null,
            description31:  description31,
            marking:        row.getCell(8).text || null,
            trademark:      row.getCell(9).text || null,
            manufacturer:   row.getCell(10).text || null,
            
            ccNumber:       row.getCell(11).text || null,
            ccDateFrom:     parseDate(row.getCell(12).value),
            ccDateTo:       parseDate(row.getCell(13).value),
            
            dcNumber:       row.getCell(14).text || null,
            dcDateFrom:     parseDate(row.getCell(15).value),
            dcDateTo:       parseDate(row.getCell(16).value),
            
            eacSign:        row.getCell(17).text || null,
            
            weightPerPiece: parseFloatSafe(row.getCell(18).value),
            netWeight:      parseFloatSafe(row.getCell(19).value),
            quantity:       parseFloatSafe(row.getCell(20).value),
        });
      });

      console.log(`📊 Обработка файла завершена. Новых записей: ${rowsToInsert.length}, Пропущено дублей: ${skippedCount}`);

      // --- ШАГ 4: Вставка батчами (чанками) ---
      // Если новых строк 11 000, вставляем их порциями по 3000, чтобы БД не поперхнулась
      const CHUNK_SIZE = 3000;
      let insertedCount = 0;

      for (let i = 0; i < rowsToInsert.length; i += CHUNK_SIZE) {
         const chunk = rowsToInsert.slice(i, i + CHUNK_SIZE);
         const result = await prisma.productReference.createMany({
            data: chunk,
            skipDuplicates: true // На всякий случай оставляем броню на уровне БД
         });
         insertedCount += result.count;
      }

      // Удаляем временный файл
      const fs = require('fs');
      fs.unlink(req.file.path, (err) => {
        if (err) console.error("Ошибка удаления временного файла:", err);
      });

      res.json({ 
          success: true, 
          inserted: insertedCount, 
          skipped: skippedCount,
          message: `Успешно добавлено ${insertedCount} новых записей.`
      });

    } catch (e) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  }

  // 2. ПОЛУЧЕНИЕ СПИСКА (Исправленный getAll)
  async getAll(req, res) {
    try {
        // 1. Читаем limit. 
        // Если прислали (даже 0), используем его. Если нет - по умолчанию 20.
        const limit = req.query.limit !== undefined ? parseInt(req.query.limit) : 20;
        
        const page = parseInt(req.query.page) || 1;
        const search = req.query.search || '';

        const where = search ? {
          OR: [
            { chineseName: { contains: search, mode: 'insensitive' } },
            { name: { contains: search, mode: 'insensitive' } },
            { article: { contains: search, mode: 'insensitive' } },
            { tnvedCode: { contains: search } },
          ]
        } : {};

        const queryOptions = {
            where,
            orderBy: { id: 'desc' }
        };

        // 2. 🔥 ВАЖНО: Применяем limit только если он больше 0.
        // Если limit === 0, то этот блок пропускается, и Prisma отдает ВСЁ.
        if (limit > 0) {
            queryOptions.take = limit;
            queryOptions.skip = (page - 1) * limit;
        }

        // Выполняем запрос
        const [items, total] = await Promise.all([
            prisma.productReference.findMany(queryOptions),
            prisma.productReference.count({ where })
        ]);
          
        // 3. Возвращаем объект
        res.json({ items, total, page });

    } catch (e) {
        res.status(500).json({ error: e.message });
    }
  }

  // 3. СОЗДАНИЕ ОДНОЙ ЗАПИСИ (РУЧНОЕ) - Новое
  async create(req, res) {
      try {
          const newItem = await prisma.productReference.create({
              data: req.body
          });
          res.json(newItem);
      } catch (e) {
          res.status(500).json({ error: e.message });
      }
  }

  // 4. ОБНОВЛЕНИЕ
  async update(req, res) {
    const { id } = req.params;
    // Удаляем id из тела запроса, чтобы Prisma не ругалась (нельзя менять Primary Key)
    const { id: _, createdAt, updatedAt, ...data } = req.body;

    // Призма не умеет сама кастить "2023-06-20" в DateTime, нужно помочь
    const dateFields = ['ccDateFrom', 'ccDateTo', 'dcDateFrom', 'dcDateTo'];

    dateFields.forEach(field => {
      if (data[field]) {
        data[field] = new Date(data[field]); 
      }
    });
    // --------------------------
    
    try {
      const updated = await prisma.productReference.update({
        where: { id: parseInt(id) },
        data: data
      });
      res.json(updated);
    } catch(e) {
      res.status(500).json({error: e.message});
    }
  }

  // 5. УДАЛЕНИЕ
  async delete(req, res) {
    const { id } = req.params;
    try {
        await prisma.productReference.delete({ where: { id: parseInt(id) } });
        res.json({ success: true });
    } catch(e) {
        res.status(500).json({error: "Не удалось удалить запись"});
    }
  }

  // 6. УМНЫЙ ПОИСК (Оставляем на вырост)
  // Пригодится для Select-компонентов при создании Заявки
  async search(req, res) {
    try {
      const { q } = req.query; 

      if (!q || q.trim().length === 0) return res.json([]);

      const results = await prisma.productReference.findMany({
        where: {
          OR: [
            { article: { contains: q, mode: 'insensitive' } },      
            { model: { contains: q, mode: 'insensitive' } },        
            { name: { contains: q, mode: 'insensitive' } },         
            { chineseName: { contains: q, mode: 'insensitive' } },  
            { tnvedCode: { contains: q } },                         
          ]
        },
        take: 20, // Ограничиваем выдачу
        orderBy: { updatedAt: 'desc' }
      });

      res.json(results);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  }

  // 7. СТАТИСТИКА БАЗЫ ДАННЫХ (Для дашборда в настройках)
  async getDatabaseStats(req, res) {
    try {
      // Выполняем все запросы параллельно
      const [
        // 1. База товаров
        totalProducts,
        normalizedProducts,

        // 2. Векторная база
        totalVectors,
        officialVectors,
        historyVectors,
        historyLinkedVectors,

        // 3. Визуальный кэш
        totalCaches,
        linkedCaches,
        vectorizedCachesRaw 
      ] = await Promise.all([
        // 1
        prisma.productReference.count(),
        prisma.productReference.count({ where: { cleanName: { not: null } } }),
        
        // 2 (Здесь стандартный count работает, т.к. фильтруем по текстовому полю source)
        prisma.TnvedEmbedding.count(),
        prisma.TnvedEmbedding.count({ where: { source: 'OFFICIAL' } }),
        prisma.TnvedEmbedding.count({ where: { source: 'HISTORY' } }),
        prisma.TnvedEmbedding.count({ where: { productReferenceId: { not: null } } }),

        // 3 (Здесь тоже стандартный count работает, т.к. фильтруем по текстовому полю imageUrl)
        prisma.aiCache.count(),
        prisma.aiCache.count({ where: { productId: { not: null } } }),
        
        // 🔥 СЫРОЙ ЗАПРОС
        prisma.$queryRaw`SELECT COUNT(*) as count FROM "ai_caches" WHERE "embedding" IS NOT NULL`
      ]);

      // Prisma возвращает COUNT как BigInt, конвертируем в обычное число
      const vectorizedCaches = Number(vectorizedCachesRaw[0].count);

      res.json({
        success: true,
        data: {
          products: {
            total: totalProducts,
            normalized: normalizedProducts,
            pending: totalProducts - normalizedProducts
          },
          vectors: {
            total: totalVectors,
            official: officialVectors,
            history: historyVectors,
            historyLinked: historyLinkedVectors
          },
          visualCache: {
            total: totalCaches,
            vectorized: vectorizedCaches, // Отдаем посчитанное число
            linked: linkedCaches
          }
        }
      });
    } catch (error) {
      console.error("Dashboard Stats Error:", error);
      res.status(500).json({ success: false, error: 'Ошибка получения статистики БД' });
    }
  }
}

module.exports = new DatabaseController();