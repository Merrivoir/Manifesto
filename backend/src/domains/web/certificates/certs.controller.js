const prisma = require('../../../platform/database/prisma');
const axios = require('axios');

async function upsertFullCertificate(data) {
  return await prisma.$transaction(async (tx) => {
    
    // 1. Сохраняем или обновляем шапку сертификата
    const certificate = await tx.certificate.upsert({
      where: { number: data.number },
      update: {
        fsaId: data.fsaId,
        issueDate: new Date(data.regDate),
        endDate: data.expiryDate ? new Date(data.expiryDate) : new Date('2099-12-31'),
        statusId: data.statusId,
        statusName: data.statusName,
        technicalReglaments: Array.isArray(data.techReglaments) ? data.techReglaments.join('; ') : data.techReglaments,
        applicantName: data.applicant,
        manufacterName: data.manufacturer,
        validateType: data.validationType || 'Не указан', // Маппинг названия!
        rawProductData: data.rawProductData ? JSON.stringify(data.rawProductData) : null, 
        pdfPath: data.pdfPath,
        updatedAt: new Date(),
      },
      create: {
        fsaId: data.fsaId,
        number: data.number,
        issueDate: new Date(data.regDate),
        endDate: data.expiryDate ? new Date(data.expiryDate) : new Date('2099-12-31'),
        statusId: data.statusId,
        statusName: data.statusName,
        technicalReglaments: Array.isArray(data.techReglaments) ? data.techReglaments.join('; ') : data.techReglaments,
        applicantName: data.applicant,
        manufacterName: data.manufacturer,
        validateType: data.validationType || 'Не указан',
        rawProductData: data.rawProductData ? JSON.stringify(data.rawProductData) : null, 
        pdfPath: data.pdfPath,
      },
    });

    // 2. Очищаем старые товары, если это обновление
    await tx.certificateProduct.deleteMany({
      where: { certificateId: certificate.id },
    });

    // 3. Сохраняем новые товары плоским списком
    if (data.productGroups && data.productGroups.length > 0) {
      await Promise.all(
        data.productGroups.map(async (prod) => {
          
          // Безопасное преобразование строки в массив
          const formatToArray = (val) => {
            if (Array.isArray(val)) return val;
            if (typeof val === 'string' && val.trim() !== '') return [val.trim()];
            return [];
          };

          return tx.certificateProduct.create({
            data: {
              certificateId: certificate.id,
              productName: prod.productName || 'Без названия',
              
              // МАППИНГ И ФОРМАТИРОВАНИЕ ДЛЯ PRISMA
              tnvedCodes: formatToArray(prod.tnvedCodes),
              brands: formatToArray(prod.brand),     // Теперь "SANY" станет ["SANY"]
              markings: formatToArray(prod.marking), // Превращаем строку в массив
              models: formatToArray(prod.models),    // Тут и так массивы из TagsInput,
              articles: formatToArray(prod.articles),// но функция formatToArray защитит от ошибок
              
              originalString: prod.originalString || null 
            }
          });
        })
      );
    }

    // 4. Достаем полный документ
    const savedCertificate = await tx.certificate.findUnique({
      where: { id: certificate.id },
      include: { products: true }
    });

    // 5. Прогоняем через ту же самую функцию!
    return formatCertificateForFrontend(savedCertificate);

  }, { maxWait: 5000, timeout: 30000 });
}

// Функция для приведения формата БД к формату фронтенда
function formatCertificateForFrontend(cert) {
  if (!cert) return null;

  return {
    // 1. Шапка документа
    id: cert.id, // Полезно всегда отдавать внутренний ID базы
    fsaId: cert.fsaId,
    number: cert.number,
    statusId: cert.statusId,
    statusName: cert.statusName,
    techReglaments: cert.technicalReglaments,
    pdfPath: cert.pdfPath,
    applicant: cert.applicantName,
    manufacturer: cert.manufacterName,
    regDate: cert.issueDate,
    expiryDate: cert.endDate,
    
    // Безопасный парсинг сырых данных
    rawProductData: cert.rawProductData && typeof cert.rawProductData === 'string' 
      ? JSON.parse(cert.rawProductData) 
      : cert.rawProductData,

    // 2. Товары
    productGroups: (cert.products || []).map(prod => ({
      id: prod.id,
      productName: prod.productName,
      brand: prod.brands ? prod.brands.join(', ') : '',
      marking: prod.markings ? prod.markings.join(', ') : '',
      articles: prod.articles || [],
      models: prod.models || [],
      tnvedCodes: prod.tnvedCodes || [],
      originalString: prod.originalString || '',
    }))
  };
}

// GET /api/certs/list
async function list(req, res) {
  const { search, page = 1, limit = 10, type } = req.query; 
  const skip = (page - 1) * limit;

  try {
    // Собираем условия в массив AND, чтобы они работали одновременно
    const conditions = [];

    // 1. "Костыль" для фильтрации по типу документа через подстроку в номере
    if (type === 'DECLARATION') {
      conditions.push({ number: { contains: 'Д-', mode: 'insensitive' } }); // Русская Д
    } else if (type === 'CERTIFICATE') {
      // На всякий случай ищем и русскую С, и английскую C, так как при ручном вводе часто путают раскладку
      conditions.push({
        OR: [
          { number: { contains: 'С-', mode: 'insensitive' } }, // Русская С
          { number: { contains: 'C-', mode: 'insensitive' } }  // Английская C
        ]
      });
    }

    // 2. Фильтр по поисковой строке (если пользователь что-то ввел в инпут модалки)
    if (search) {
      conditions.push({
        OR: [
          { number: { contains: search, mode: 'insensitive' } },
          { applicantName: { contains: search, mode: 'insensitive' } },
          { manufacterName: { contains: search, mode: 'insensitive' } },
          { products: { some: { articles: { has: search } } } },
          { products: { some: { models: { has: search } } } }
        ]
      });
    }

    // Если условия есть, передаем их в AND, иначе отдаем пустой объект (выборка всех записей)
    const where = conditions.length > 0 ? { AND: conditions } : {};

    const [items, total] = await Promise.all([
      prisma.certificate.findMany({
        where,
        include: { _count: { select: { products: true } } }, 
        orderBy: { updatedAt: 'desc' },
        skip: Number(skip),
        take: Number(limit),
      }),
      prisma.certificate.count({ where })
    ]);

    res.json({ items, total, page, totalPages: Math.ceil(total / limit) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}

// GET /api/certs/:id - Деталка со всеми вложениями
async function getById(req, res) {
  try {
    const item = await prisma.certificate.findUnique({
      where: { id: req.params.id },
      include: {
        productGroups: {
          include: { items: true }
        }
      }
    });
    res.json(item);
  } catch (e) {
    res.status(404).json({ error: 'Не найдено' });
  }
}

// GET /api/certs/search?number=... - Поиск по номеру
async function getCertificateByNumber(req, res) {
  try {
    const { number } = req.query;

    if (!number) {
      return res.status(400).json({ error: 'Не указан номер документа для поиска' });
    }

    let cleanNumber = decodeURIComponent(number).trim();
    console.log(`Ищем в БД номер: "${cleanNumber}"`);

    const cert = await prisma.certificate.findUnique({
      where: { number: cleanNumber },
      include: { products: true }
    });

    if (!cert) {
      return res.status(404).json({ message: 'Документ не найден в локальной базе' });
    }

    // Используем нашу утилиту!
    const formattedCert = formatCertificateForFrontend(cert);

    res.json(formattedCert);

  } catch (error) {
    console.error('DB Search Error:', error);
    res.status(500).json({ error: 'Внутренняя ошибка сервера при поиске в БД' });
  }
}

// POST /api/certs/save - Индивидуальное сохранение (Upsert)
async function save(req, res) {
  try {
    const result = await upsertFullCertificate(req.body);
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}

// POST /api/certs/bulk-save - Массовое сохранение
async function bulkSave(req, res) {
  const { certificates } = req.body;
  const results = { success: 0, failed: 0, errors: [] };

  for (const cert of certificates) {
    try {
      await upsertFullCertificate(cert);
      results.success++;
    } catch (e) {
      results.failed++;
      results.errors.push({ number: cert.number, error: e.message });
    }
  }
  res.json(results);
}

// DELETE /api/certs/:id - Удаление
const _delete = async (req, res) => {
  try {
    await prisma.certificate.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
};

// POST /api/certs/download - Скачивание всех документов по массиву (для массовой загрузки в Requests)
async function downloadMultiple(req, res) {
  try {
    const { id } = req.body; // ID заявки

    console.log(`[PROXY DOWNLOAD] Старт обработки заявки ID: ${id}`);

    // ==========================================
    // ШАГ 1: Достаем ТОЛЬКО номера из нашей базы
    // ==========================================
    const request = await prisma.request.findUnique({
      where: { id: parseInt(id) },
      include: { items: true } 
    });

    if (!request) return res.status(404).json({ error: 'Заявка не найдена' });

    // Собираем все номера и сразу удаляем дубликаты
    const rawNumbers = request.items.flatMap(item => [item.dcNumber, item.ccNumber]).filter(Boolean);
    const uniqueNumbers = [...new Set(rawNumbers)];

    if (uniqueNumbers.length === 0) {
      return res.status(400).json({ error: 'В заявке нет номеров документов для скачивания' });
    }

    console.log(`[PROXY DOWNLOAD] Найдено ${uniqueNumbers.length} уникальных номеров. Запрашиваем свежие ID у ФСА...`);

    // ==========================================
    // ШАГ 2: Ищем свежие ID через SWG-бэкенд
    // ==========================================
    const itemsToSend = [];
    const searchErrors = [];

    // Делаем запросы последовательно (или чанками), чтобы ФСА не забанил за спам поисками
    for (const number of uniqueNumbers) {
      try {
        const isDeclaration = number.includes('Д-');
        
        // Дергаем ваш метод поиска на SWG
        const searchRes = await axios.post('https://swg.262.kz/api/fsa/search', { searchNumber: number });
        
        const foundItems = searchRes.data?.items || [];
        
        if (foundItems.length > 0) {
          // Берем первый (самый актуальный) результат из поиска
          itemsToSend.push({
            id: foundItems[0].id, // Тот самый свежий fsaId!
            isDeclaration: isDeclaration,
            number: number
          });
        } else {
          console.warn(`[PROXY WARN] Документ ${number} не найден в реестре ФСА.`);
          searchErrors.push(number);
        }
        
        // Маленькая пауза между поисками (очень важно для ФСА!)
        await new Promise(resolve => setTimeout(resolve, 300));

      } catch (err) {
        console.error(`[PROXY ERROR] Ошибка поиска для ${number}:`, err.message);
        searchErrors.push(number);
      }
    }

    if (itemsToSend.length === 0) {
      return res.status(404).json({ error: 'Ни один из документов заявки не найден в реестре ФСА' });
    }

    console.log(`[PROXY DOWNLOAD] Успешно найдено ${itemsToSend.length} ID. Запускаем сборку архива...`);

    // ==========================================
    // ШАГ 3: Запускаем потоковое скачивание архива
    // ==========================================
    const swgResponse = await axios.post('https://swg.262.kz/api/certs/download', 
      { items: itemsToSend }, 
      {
        responseType: 'stream', 
        timeout: 600000 // 10 минут (поиск + скачивание 50 файлов займет время)
      }
    );

    // Пробрасываем заголовки
    res.setHeader('Content-Type', swgResponse.headers['content-type'] || 'application/zip');
    
    // Если были ошибки поиска, можно добавить пометку в название
    const warningSuffix = searchErrors.length > 0 ? '_С_ОШИБКАМИ' : '';
    res.setHeader('Content-Disposition', `attachment; filename="documents_${id}${warningSuffix}.zip"`);

    // Переливаем поток клиенту
    swgResponse.data.pipe(res);

    swgResponse.data.on('end', () => {
      console.log(`✅ [PROXY DOWNLOAD] Архив успешно передан!`);
    });

    swgResponse.data.on('error', (streamErr) => {
      console.error('❌ [PROXY STREAM ERROR]', streamErr);
      if (!res.headersSent) res.status(500).json({ error: 'Ошибка передачи архива' });
    });

  } catch (error) {
    console.error('--- [PROXY GLOBAL ERROR] ---', error.message);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Внутренняя ошибка сервера при пакетном скачивании' });
    } else {
      res.end();
    }
  }
}

module.exports = {
  formatCertificateForFrontend,
  list,
  getById,
  getCertificateByNumber,
  save,
  bulkSave,
  downloadMultiple,
  delete: _delete,
};
