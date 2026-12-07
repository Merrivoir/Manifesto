const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const ExcelJS = require('exceljs');
const prisma = require('../../../platform/database/prisma');
const excelReader = require('./excel.reader');

let minioClient = null;
if (process.env.STORAGE_PROVIDER === 'minio') {
  minioClient = require('../../../platform/storage/minio.client').minioClient; 
}

const BUCKET_NAME = process.env.MINIO_BUCKET_NAME || 'czh-uploads';

// СЛОВАРЬ АЛИАСОВ (Синонимы для авто-определения)
const COLUMN_ALIASES = {
  // Артикул / Маркировка / Номер накладной
  article: [
    'артикул', 'art', 'article', 'код товара', 'model', 'модель', 'item no', 
    'номер накладной', '货号' // <-- Добавлено из вашего примера
  ],

  // Русское наименование
  invoiceName: [
    'наименование', 'name', 'description', 'описание', 'товар', 'product', 
    'перечень товаров на рус', // <-- Точное совпадение
    'перечень товаров', '品名\nнаименования' // <-- Частичное совпадение
  ],

  // Китайское (Оригинальное) наименование
  invoiceOriginalName: [
    'оригинальное', 'китайское', 'chinese', 'factory name', 
    '货物名称', // <-- Самое частое в Китае
    'перечень товаров 货物名称' // <-- Комбинированный заголовок
  ],

  // Код ТН ВЭД (если есть)
  tnvedCode: [
    'код тн вэд', 'hs code', 'hscode', 'тнвэд', 'код', 'тн вед'
  ],

  manufacturer: [
    'производитель', 'manufacturer', 'factory', 'изготовитель', 'завод', '制造商'
  ],

  // Количество штук (самого товара)
  quantity: [
    'кол-во товара', // <-- Ваше
    'количество', 'кол-во', 'qty', 'quantity', 'count', 'шт', 'pcs', 
    '产品个数' // <-- "Количество продукта" (CN)
  ],

  // Вес (Брутто/Нетто)
  weight: [
    'вес', 'weight', 'mass', 'gw', 'gross', 'брутто', 'нетто', 'kg', 'кг',
    '重量' // <-- "Вес" (CN)
  ],

  // Количество мест (Коробок/Мешков)
  seats: [
    'кол-во мест', // <-- Ваше
    'мест', 'seats', 'packages', 'boxes', 'коробок', 'box', 'ctn',
    '件数' // <-- "Количество мест/единиц груза" (CN)
  ],
  
  // Цена (на всякий случай, если понадобится для декларации)
  price: [
    'цена', 'price', 'cost', 'amount', 'стоимость', 'usd', 'sum', 'total'
  ],

  // Фото (если в столбце ссылка, а не картинка)
  photoUrl: [
    'фото', 'photo', 'image', 'pic', 'link', 
    '照片' // <-- "Фото" (CN)
  ]
};

class ExcelService {

  // =========================================================
  // ЭТАП 1: АНАЛИЗ (БЫСТРЫЙ ПРОХОД БЕЗ КАРТИНОК)
  // =========================================================
  async analyzeFile(filePath) {
    // 🔥 ВАЖНО: Передаем null вместо путей! Ридер проигнорирует картинки.
    const rows = await excelReader.read(filePath, null);

    if (!rows || rows.length === 0) {
      throw new Error("Файл пуст или не удалось прочитать данные");
    }

    const { headerRowIndex, headers } = this._findHeaderRow(rows);
    const signature = this._generateSignature(headers);
    
    let recommendedMapping = {};
    let templateName = null;

    if (signature) {
      const template = await prisma.importTemplate.findUnique({ where: { signature } });
      if (template) {
        recommendedMapping = template.mapping;
        templateName = template.name;
        console.log(`🔎 [Excel] Найден шаблон в БД: ${template.name}`);
      }
    }

    if (Object.keys(recommendedMapping).length === 0) {
      recommendedMapping = this._detectColumns(headers);
    }

    return {
      status: templateName ? 'TEMPLATE_FOUND' : 'NEED_MAPPING',
      totalRows: rows.length,
      headerRowIndex: headerRowIndex, 
      headers: headers, 
      mapping: recommendedMapping,
      templateName: templateName,
      previewData: rows.slice(headerRowIndex + 1, headerRowIndex + 6) 
    };
  }

  // =========================================================
  // ЭТАП 2: БОЕВОЙ ПАРСИНГ (С КАРТИНКАМИ И СОХРАНЕНИЕМ)
  // =========================================================
  async parseFile(filePath, mapping, headerRowIndex, templateName) {
    const imageOptions = this._getPaths(); 
    const rows = await excelReader.read(filePath, imageOptions);

    console.log(`📂 [Excel] Старт парсинга. Строк: ${rows.length}. Индекс заголовка: ${headerRowIndex}`);

    // Сохраняем шаблон в фоне (если это новый ручной маппинг)
    const headerRow = rows[Number(headerRowIndex)]; 
    if (headerRow) {
      const signature = this._generateSignature(headerRow.cells);
      if (signature && Object.keys(mapping).length > 0) {
        this._saveTemplateSilent(signature, mapping, templateName);
      }
    }

    // Вытаскиваем данные
    const resultItems = this._extractDataFromRows(rows, mapping, headerRowIndex);
    return resultItems;
  }

  // =========================================================
  // ЭТАП: УМНАЯ ОБРАБОТКА (ОДИН ПРОХОД ФАЙЛА)
  // =========================================================
  async autoProcessFile(filePath) {
    // 1. Читаем файл ОДИН РАЗ, сразу с настройками для картинок
    const imageOptions = this._getPaths();
    const rows = await excelReader.read(filePath, imageOptions);

    if (!rows || rows.length === 0) {
      throw new Error("Файл пуст или не удалось прочитать данные");
    }

    // 2. Ищем заголовки и сигнатуру
    const { headerRowIndex, headers } = this._findHeaderRow(rows);
    const signature = this._generateSignature(headers);
    
    let mapping = {};
    let templateName = null;

    if (signature) {
      const template = await prisma.importTemplate.findUnique({ where: { signature } });
      if (template) {
        mapping = template.mapping;
        templateName = template.name;
        console.log(`🔎 [Excel] Найден шаблон в БД: ${template.name}`);
      }
    }

    // 3. ПРИНИМАЕМ РЕШЕНИЕ
    if (Object.keys(mapping).length > 0) {
      // 🔥 ШАБЛОН НАЙДЕН! 
      // Нам не нужно читать файл заново! Просто отдаем готовые rows в экстрактор.
      console.log(`📂 [Excel] Старт парсинга по шаблону. Строк: ${rows.length}. Индекс заголовка: ${headerRowIndex}`);
      
      const resultItems = this._extractDataFromRows(rows, mapping, headerRowIndex);
      
      return {
        status: 'PARSED',
        items: resultItems,
        templateName: templateName
      };
    } else {
      // ⚠️ ШАБЛОНА НЕТ!
      // Возвращаем данные для ручной разметки на фронтенде.
      const recommendedMapping = this._detectColumns(headers);
      
      return {
        status: 'NEEDS_MAPPING',
        totalRows: rows.length,
        headerRowIndex: headerRowIndex, 
        headers: headers, 
        mapping: recommendedMapping,
        previewData: rows.slice(headerRowIndex + 1, headerRowIndex + 6) 
      };
    }
  }

  // =========================================================
  // ЭТАП 3: ФОРМИРОВАНИЕ РЕЗУЛЬТАТА
  // =========================================================
  async createResultFile(outputPath, items) {
    // 1. Создаем абсолютно новую, чистую книгу
    const workbook = new ExcelJS.Workbook();
    
    // 2. Создаем единственный лист (назовем его "Результат" или "Sheet1")
   const sheet = workbook.addWorksheet('Sheet2', {
      views: [{ state: 'frozen', ySplit: 2 }] // Закрепляем шапку
    });

    // 3. Заполняем данными (используя твой существующий метод с картинками)
    const lastRow = await this._fillSheetWithImages(workbook, sheet, items);

    // 4. Рисуем границы для основной таблицы
    const thinBorder = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'thin' },
      right: { style: 'thin' }
    };

    // Проходимся по всем строкам с данными (начиная с 3-й)
    for (let r = 3; r <= lastRow + 1; r++) {
      const row = sheet.getRow(r);

      // Диапазон A - H (колонки с 1 по 8)
      for (let c = 1; c <= 9; c++) {
        row.getCell(c).border = thinBorder;
      }

      // Диапазон K - W (колонки с 11 по 23)
      for (let c = 12; c <= 24; c++) {
        row.getCell(c).border = thinBorder;
      }
    }

    // 5. Итоги
    if (items.length > 0) {
      this._addCalculationBlock(items, sheet, lastRow + 2);
      this._addCertificationBlock(items, sheet, lastRow + 2);
    }
    
    // 6. Сохраняем по переданному пути
    await workbook.xlsx.writeFile(outputPath);
    
    return outputPath;
  }

  // =========================================================
  // ПРИВАТНЫЕ ВЫДЕЛЕННЫЕ МЕТОДЫ (ДЛЯ ЧИСТОТЫ КОДА)
  // =========================================================

  async _saveTemplateSilent(signature, mapping, templateName) {
    try {
      await prisma.importTemplate.upsert({
        where: { signature },
        update: { mapping, updatedAt: new Date(), ...(templateName && { name: templateName }) },
        create: { 
          signature, mapping, 
          name: templateName || `Auto ${new Date().toLocaleDateString()}` 
        }
      });
      console.log(`✅ [Excel] Шаблон сохранен/обновлен`);
    } catch (e) {
      console.warn("⚠️ [Excel] Не удалось сохранить шаблон:", e.message);
    }
  }

  _extractDataFromRows(rows, mapping, headerRowIndex) {
    const resultItems = [];
    
    // Словарь для учета одинаковых хэшей (дубликатов строк)
    const hashCounter = {};

    rows.forEach((row, arrIndex) => {
      // Пропускаем заголовки и пустые строки
      if (arrIndex <= Number(headerRowIndex)) return;
      if (!row.cells || !row.cells.some(c => c && String(c).trim() !== '')) return;

      // ============================================================
      // 🔥 ГЕНЕРАЦИЯ СТАБИЛЬНОГО ХЭША ПО МАППИНГУ
      // ============================================================
      
      // 1. Извлекаем нужные поля до формирования объекта
      const rawName = this._getCell(row, mapping.invoiceName);
      const rawOrigName = this._getCell(row, mapping.invoiceOriginalName);
      const rawClient = this._getCell(row, mapping.client);

      // 2. Очищаем от null/undefined, приводим к нижнему регистру и убираем пробелы
      const safeName = String(rawName || '').replace(/null|undefined/gi, '').trim().toLowerCase();
      const safeOrigName = String(rawOrigName || '').replace(/null|undefined/gi, '').trim().toLowerCase();
      const safeClient = String(rawClient || '').replace(/null|undefined/gi, '').trim().toLowerCase();

      // 3. Склеиваем и хэшируем
      const rawString = `${safeName}|${safeOrigName}|${safeClient}`;
      let rowHash = crypto.createHash('md5').update(rawString).digest('hex');

      // 4. Защита от полных дубликатов
      if (hashCounter[rowHash]) {
        hashCounter[rowHash] += 1;
        rowHash = `${rowHash}_${hashCounter[rowHash]}`;
      } else {
        hashCounter[rowHash] = 1;
      }

      // ============================================================
      // СБОРКА ОБЪЕКТА ITEM
      // ============================================================
      const item = {
        rowNumber: row.index, 
        invoiceName:          rawName, 
        invoiceOriginalName:  rawOrigName,
        quantity:     this._parseNumber(this._getCell(row, mapping.quantity)) || 0,
        weight:       this._parseNumber(this._getCell(row, mapping.weight)) || 0,
        seats:        this._parseNumber(this._getCell(row, mapping.seats)) || 0,
        article:      this._getCell(row, mapping.article),
        tnvedCode:    this._getCell(row, mapping.tnvedCode),
        manufacturer: this._getCell(row, mapping.manufacturer),
        photos:       row.photos || [],
        comment:      rawClient,
        
        history: [{ _type: 'FINGERPRINT', hash: rowHash }]
      };
      
      item.isCombined = this._detectIsCombined(item);

      // ЛОГИКА ФИЛЬТРАЦИИ
      const hasName = safeName.length > 0 || safeOrigName.length > 0;
      const hasPhotos = Array.isArray(item.photos) && item.photos.length > 0;
      const hasQuantity = item.quantity > 0;
      
      console.log(`[Excel] Обработка строки ${row.index}: hasName=${hasName}, hasQuantity=${hasQuantity}, hash=${rowHash}`);
      
      // Если нет ни названия, ни количества — это 100% итоги или мусор
      if (!hasName && !hasQuantity) {
        console.log(`[Excel] ⏭️ Пропуск строки ${row.index} (Итоги/Мусор): нет названия и кол-ва. (Вес: ${item.weight}, Фото: ${hasPhotos ? 'Призрак' : 'Нет'})`);
        return;
      }

      resultItems.push(item);
    });

    console.log(`✅ [Excel] Успешно распарсено ${resultItems.length} позиций`);
    // 🔥 Применяем логику "размазывания" объединенных ячеек перед возвратом
    return this._resolveMergedCells(resultItems);
  }

  // =========================================================
  // ВСПОМОГАТЕЛЬНЫЕ МЕТОДЫ (Private-like)
  // =========================================================
  
  //Сборная позиция или нет
  _detectIsCombined({ invoiceName, invoiceOriginalName, quantity, photos }) {
  
    if (quantity === 1) {
    //console.log('isCombined=false (quantity=1)');
      return false;
    }

    const nameEnum = this._hasPunctuationEnumeration(invoiceName);
    const origEnum = this._hasPunctuationEnumeration(invoiceOriginalName);

    return nameEnum || origEnum;
  }

  _hasPunctuationEnumeration(text = '') {
    const result = /[,，、\/\+&]/.test(text);

    /* if (!result && text) {
      console.log('ENUM CHECK FAILED:', {
        text,
        chars: [...text].map(c => ({
          char: c,
          code: c.charCodeAt(0).toString(16)
        }))
      });
    } */

    return result;
  }

  // Вспомогательный метод для форматирования даты
  _formatDate(isoString) {
    if (!isoString) return '';
    const date = new Date(isoString);
    // Гарантированный формат ДД.ММ.ГГГГ независимо от локали сервера
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}.${month}.${year}`;
  }

  // Вызывать так: return this._resolveMergedCells(resultItems);
  _resolveMergedCells(items) {
    if (!items || items.length === 0) return items;

    // 1. ПРОТАСКИВАНИЕ ТЕКСТА (Наследование сверху вниз)
    let lastComment = '';
    for (const item of items) {
      if (item.comment && String(item.comment).trim() !== '') {
        lastComment = item.comment;
      } else {
        item.comment = lastComment; // Наследуем код клиента
      }
    }

    // 2. РАСПРЕДЕЛЕНИЕ ВЕСА И МЕСТ (Группировка)
    let i = 0;
    while (i < items.length) {
      let groupSize = 1;
      let totalGroupWeight = items[i].weight || 0;
      let totalGroupSeats = items[i].seats || 0;
      let totalGroupQuantity = items[i].quantity || 0;

      // Ищем границы группы: смотрим вперед, пока вес равен 0 (считаем их объединенными ячейками)
      let j = i + 1;
      while (j < items.length && (!items[j].weight || items[j].weight === 0)) {
        groupSize++;
        totalGroupQuantity += (items[j].quantity || 0);
        j++;
      }

      // Если в группе больше одного элемента и есть что делить
      if (groupSize > 1) {
        let distributedWeight = 0;

        for (let k = i; k < j; k++) {
          // --- ВЕС ---
          if (totalGroupWeight > 0) {
            let itemWeight = 0;
            if (totalGroupQuantity > 0) {
              // Пропорционально количеству
              itemWeight = totalGroupWeight * ((items[k].quantity || 0) / totalGroupQuantity);
            } else {
              // Если количеств нет, делим тупо поровну
              itemWeight = totalGroupWeight / groupSize;
            }
            
            // Округляем до 3 знаков после запятой, типично для таможни
            itemWeight = Number(itemWeight.toFixed(3));
            items[k].weight = itemWeight;
            distributedWeight += itemWeight;
          }

          // --- МЕСТА ---
          // Все места оставляем первой позиции, остальным принудительно ставим 0
          if (k === i) {
            items[k].seats = totalGroupSeats;
          } else {
            items[k].seats = 0;
          }
        }

        // --- КОРРЕКТИРОВКА ПОГРЕШНОСТИ ОКРУГЛЕНИЯ ВЕСА ---
        if (totalGroupWeight > 0) {
          const diff = Number((totalGroupWeight - distributedWeight).toFixed(3));
          if (diff !== 0) {
            items[i].weight = Number((items[i].weight + diff).toFixed(3));
          }
        }
      }

      // Прыгаем на следующую группу
      i = j;
    }

    return items;
  }

  async _fillSheetWithImages(workbook, sheet, items) {
    // 1. НАСТРОЙКА КОЛОНОК
    // Оставляем колонку Photo, но можно уменьшить её ширину, раз там будет только текст
    sheet.columns = [
      { header: 'Строка', key: 'rowNumber', width: 6 },
      { header: 'Клиентский код', key: 'comment', width: 12 },
      { header: 'Перечень товаров', key: 'invoiceOriginalName', width: 12 },
      { header: 'Перечень товаров рус', key: 'invoiceName', width: 12 },
      { header: 'Фото', key: 'photo' },
      { header: 'Кол-во мест', key: 'seats', width: 8 },
      { header: 'Кол-во товара', key: 'quantity', width: 8 },
      { header: 'Вес, kg', key: 'weight', width: 8 },
      { header: 'Вес штуки, kg', key: 'netWeightPerPiece', width: 8 },
      { header: 'Артикул', key: 'article', width: 10 },
      { header: 'Модель', key: 'model', width: 10 },
      { header: 'Код ТН ВЭД', key: 'tnvedCode', width: 10 },
      { header: 'Доп. код', key: 'additionalCode', width: 10 },
      { header: 'Наименование (RU)', key: 'productName', width: 14 },
      { header: 'Описание (Гр. 31)', key: 'description31', width: 14 },
      { header: 'Маркировка', key: 'marking', width: 10 },
      { header: 'Торговая марка', key: 'trademark', width: 10 },
      { header: 'Производитель', key: 'manufacturer', width: 10 },
      { header: 'СС', key: 'ccNumber', width: 10 },
      { header: 'СС от', key: 'ccDateFrom', width: 10 },
      { header: 'СС до', key: 'ccDateTo', width: 10 },
      { header: 'ДС', key: 'dcNumber', width: 10 },
      { header: 'ДС от', key: 'dcDateFrom', width: 10 },
      { header: 'ДС до', key: 'dcDateTo', width: 10 },
      { header: 'ID товара', key: 'productId', width: 10 },
    ];

    const allowedStatuses = ['REVIEWED', 'VERIFIED', 'DOUBTFUL'];

    // Вставляем пустую строку на 1-ю позицию (сдвигает шапку вниз на строку 2)
    sheet.spliceRows(1, 0, []); 

    // Вычисляем динамический диапазон данных
    const startDataRow = 3;
    const lastDataRow = 2 + items.filter(item => allowedStatuses.includes(item.status)).length;

    // Пишем формулу в ячейку L1
    const formulaCell = sheet.getCell('M1');
    formulaCell.value = { 
      formula: `SUMIFS($H${startDataRow}:$H${lastDataRow}, L${startDataRow}:L${lastDataRow}, "<>")` 
    };
    formulaCell.font = { bold: true, size: 11, color: { argb: 'FF000000' } };
    
    // Опционально: Добавим подпись слева от суммы (в J1), чтобы было понятно, что это за цифра
    const labelCell = sheet.getCell('L1');
    labelCell.value = 'Сумма:';
    labelCell.font = { bold: true };
    labelCell.alignment = { horizontal: 'right' };


    // === ОБНОВЛЕННОЕ ФОРМАТИРОВАНИЕ ШАПКИ ===
    // Шапка теперь находится на строке 2 !
    const headerRow = sheet.getRow(2); 
    headerRow.font = { bold: true, size: 10 };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E0E0' } };
    headerRow.height = 34;

    // 🔥 1. СОРТИРОВКА СТРОК ПО rowNumber
    // Делаем копию массива [...items], чтобы случайно не мутировать исходные данные в других частях программы
    const sortedItems = [...items].sort((a, b) => (a.rowNumber || 0) - (b.rowNumber || 0));
    // 1. ЗАВОДИМ СЧЕТЧИК ПЕРЕД ЦИКЛОМ
    let processedCount = 0;

    // В. ЦИКЛ ПО СТРОКАМ
    for (const item of sortedItems) {
      if (!item) continue;

      // 🔥 1. ЖЕСТКИЙ ФИЛЬТР ПО СТАТУСАМ
      // Если статус не из нашего списка — просто пропускаем строку
      if (!allowedStatuses.includes(item.status)) {
        continue; 
      }

      // 2. ФОРМИРУЕМ ДАННЫЕ СТРОКИ
      // Оставляем ячейку пустой для картинок
      const photoCellValue = (item.photos && item.photos.length > 0) ? '' : '-';

      const row = sheet.addRow({
        rowNumber: item.rowNumber,
        invoiceOriginalName: item.invoiceOriginalName,
        invoiceName: item.invoiceName,
        photo: photoCellValue,
        seats: item.seats,
        quantity: item.quantity,
        weight: item.weight,
        netWeightPerPiece: item.netWeightPerPiece || "-",
        article: item.article,
        model: item.model,
        tnvedCode: item.tnvedCode,
        additionalCode: item.additionalCode,
        productName: item.productName,
        description31: item.description31,
        marking: item.marking,
        trademark: item.trademark,
        manufacturer: item.manufacturer,
        ccNumber: item.ccNumber,
        ccDateFrom: this._formatDate(item.ccDateFrom),
        ccDateTo: this._formatDate(item.ccDateTo),
        dcNumber: item.dcNumber,
        dcDateFrom: this._formatDate(item.dcDateFrom),
        dcDateTo: this._formatDate(item.dcDateTo),
        productId: item.productId,
        comment: item.comment,
      });

      // 3. БАЗОВОЕ ФОРМАТИРОВАНИЕ И ВЫСОТА
      row.alignment = { vertical: 'middle', wrapText: true, horizontal: 'center' };
      row.height = 70; // Задаем одинаковую высоту для всех выводимых строк

      // 4. ОСОБОЕ ФОРМАТИРОВАНИЕ ДЛЯ ТЕКСТОВЫХ КОЛОНОК
      const textColumns = [
        'tnvedCode', 'additionalCode','productName', 'description31', 'marking', 
        'trademark', 'manufacturer', 'ccNumber', 'ccDateFrom', 
        'ccDateTo', 'dcNumber', 'dcDateFrom', 'dcDateTo', 'comment'
      ];

      textColumns.forEach(key => {
        const cell = row.getCell(key);
        cell.alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
        cell.font = { size: 9 };
      });

      // 5. УСЛОВНОЕ ФОРМАТИРОВАНИЕ (ЦВЕТА ФОНА)
        
      // А. Заливка всей строки в зависимости от статуса
      let rowColor = 'FFFFFFFF'; // Белый по умолчанию (на всякий случай)
        
      switch (item.status) {
        case 'REVIEWED':
          rowColor = 'FFE0F7FA'; // Светло-голубой (Cyan 100)
          break;
        case 'VERIFIED':
          rowColor = 'FFE8F5E9'; // Светло-зеленый (Green 50)
          break;
        case 'DOUBTFUL':
          rowColor = 'FFFFF3E0'; // Светло-оранжевый (Orange 50)
          break;
      }

      row.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: rowColor }
      };

      // Б. Точечная подсветка отдельных ячеек
      if (item.productId) {
        row.getCell('productId').fill = { 
          type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD4EDDA' } 
        };
      }

      const streamToBuffer = (stream) => {
        return new Promise((resolve, reject) => {
          const chunks = [];
          stream.on('data', (chunk) => chunks.push(chunk));
          stream.on('error', reject);
          stream.on('end', () => resolve(Buffer.concat(chunks)));
        });
      };

      // === КОНСТАНТЫ КОЛОНКИ С ФОТО ===
      const MAX_PHOTOS = 4;
      const PHOTO_COL_NUM = 5;     // Номер колонки (счет с 1)
      const PHOTO_COL_INDEX = 4;   // Индекс колонки (счет с 0)

      sheet.getColumn(PHOTO_COL_NUM).width = 50; 

      // === ФОТО ТОЛЬКО ЕСЛИ AI ===
      if (item.photos?.length) {

        const photos = item.photos.slice(0, MAX_PHOTOS);

        // === ГЕОМЕТРИЯ ЯЧЕЙКИ ===
        const CELL_WIDTH = 350; 
        const CELL_HEIGHT = 70; 
        const PADDING = 5;
        const GAP = 5; 

        const totalGapSpace = GAP * (MAX_PHOTOS - 1);
        const availableWidth = CELL_WIDTH - (PADDING * 2) - totalGapSpace;
        
        const imgWidth = Math.floor(availableWidth / MAX_PHOTOS);
        const imgHeight = CELL_HEIGHT - (PADDING * 2);

        row.height = CELL_HEIGHT; 

        // Используем for...of, чтобы работал await
        for (let index = 0; index < photos.length; index++) {
          const photoPath = photos[index];
          let imageBuffer;

          try {
            // 1. ПОЛУЧАЕМ БУФЕР ФАЙЛА В ЗАВИСИМОСТИ ОТ ХРАНИЛИЩА
            if (process.env.STORAGE_PROVIDER === 'minio') {
              // --- ВАРИАНТ А: MINIO ---
              // Очищаем путь от ведущих слешей для MinIO (например, "requests/img.jpg")
              let objectName = photoPath.replace(/^\/+/, '');
              
              const bucketPrefix = `${BUCKET_NAME}/`;
              if (objectName.startsWith(bucketPrefix)) {
                objectName = objectName.substring(bucketPrefix.length);
              } else if (objectName.startsWith('czh-uploads/')) {
                objectName = objectName.substring('czh-uploads/'.length);
              }
              
              try {
                const dataStream = await minioClient.getObject(BUCKET_NAME, objectName);
                imageBuffer = await streamToBuffer(dataStream);
              } catch (err) {
                console.warn(`☁️ [MinIO] Фото не найдено: ${objectName}`);
                continue; 
              }

            } else {
              // --- ВАРИАНТ Б: ЛОКАЛЬНЫЙ ДИСК ---
              const fullPath = path.resolve(process.cwd(), photoPath.replace(/^\/+/, ''));
              
              if (!fs.existsSync(fullPath)) {
                console.warn(`📁 [Local] Фото не найдено на диске: ${fullPath}`);
                continue;
              }
              imageBuffer = fs.readFileSync(fullPath);
            }

            // 2. НОРМАЛИЗАЦИЯ РАСШИРЕНИЯ ДЛЯ EXCELJS
            let ext = photoPath.split('.').pop().toLowerCase();
            if (ext === 'jpg') ext = 'jpeg';
            
            // ExcelJS строго требует только эти три формата
            if (!['jpeg', 'png', 'gif'].includes(ext)) {
               console.warn(`[Excel] Пропуск неподдерживаемого формата ${ext}: ${photoPath}`);
               continue;
            }

            // 3. ВСТАВЛЯЕМ В EXCEL
            const imageId = workbook.addImage({
              buffer: imageBuffer,
              extension: ext,
            });

            const currentOffsetX = PADDING + (index * (imgWidth + GAP));

            sheet.addImage(imageId, {
              tl: {
                col: PHOTO_COL_INDEX,
                row: row.number - 1,
                offsetX: currentOffsetX,
                offsetY: PADDING,
              },
              ext: {
                width: imgWidth,
                height: imgHeight,
              },
              editAs: 'oneCell', 
            });

          } catch (err) {
            console.error(`[Excel Export] Ошибка обработки фото ${photoPath}:`, err.message);
          }
        }
      }
      // 2. УВЕЛИЧИВАЕМ СЧЕТЧИК В КОНЦЕ УСПЕШНОЙ ИТЕРАЦИИ
      processedCount++;

    }
    return processedCount + 1;

  }

  _addCalculationBlock(items, sheet, startRow) {
    // 1. СЧИТАЕМ СУММЫ ПО ВСЕМ ПОЗИЦИЯМ (Без фильтров)
    let totalSeats = 0;
    let totalWeight = 0;

    items.forEach(item => {
      // Суммируем абсолютно все строки, которые пришли с бэкенда
      const seats = parseFloat(String(item.seats).replace(',', '.')) || 0;
      const weight = parseFloat(String(item.weight).replace(',', '.')) || 0;
      
      totalSeats += seats;
      totalWeight += weight;
    });

    // 2. Единый стиль для всего блока
    const baseStyle = {
      font: { name: 'Calibri', size: 11, bold: false, color: { argb: 'FF000000' } },
      border: {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' }
      },
      alignmentCenter: { horizontal: 'center', vertical: 'middle' },
      alignmentLeft: { horizontal: 'left', vertical: 'middle' }
    };
    
    startRow = startRow + 1; // Делаем отступ от данных

    // --- СТРОКА 1: Заголовки ---
    const row1 = startRow;
    sheet.getCell(`E${row1}`).value = "м";
    sheet.getCell(`G${row1}`).value = "в";

    // --- СТРОКА 2: Суммы ---
    const row2 = startRow + 1;
    sheet.getCell(`E${row2}`).value = totalSeats;   
    sheet.getCell(`G${row2}`).value = totalWeight;  

    const row3 = startRow + 2;
    sheet.getCell(`D${row3}`).value = "50%";   
    sheet.getCell(`G${row3}`).value = totalWeight * 0.5;  

    // --- СТРОКА 3: 70% ---
    const row4 = startRow + 3;
    sheet.getCell(`D${row4}`).value = "70%";
    sheet.getCell(`G${row4}`).value = totalWeight * 0.7;

    // --- СТРОКА 4: 80% ---
    const row5 = startRow + 4;
    sheet.getCell(`D${row5}`).value = "80%";
    sheet.getCell(`G${row5}`).value = totalWeight * 0.8;

    // --- СТРОКА 5: Итого ---
    const row6 = startRow + 5;
    sheet.getCell(`D${row6}`).value = "Итого";

    // --- ПРИМЕНЕНИЕ СТИЛЕЙ КО ВСЕМУ БЛОКУ (D-G, 5 строк) ---
    for (let r = 0; r < 5; r++) {
      const currentRow = startRow + r;
      ['D', 'E', 'F', 'G'].forEach(col => {
        const cell = sheet.getCell(`${col}${currentRow}`);
        
        cell.font = baseStyle.font;
        cell.border = baseStyle.border;

        if (col === 'D') {
          cell.alignment = baseStyle.alignmentLeft;
        } else {
          cell.alignment = baseStyle.alignmentCenter;
        }

        if (col === 'E' && r >= 1) {
             cell.numFmt = '0'; 
        }
        if (col === 'G' && r >= 1) {
             cell.numFmt = '0.0'; 
        }
      });
    }
  }

  _addCertificationBlock(items, sheet, startRow) {
    if (!items || !Array.isArray(items)) return;

    const allowedStatuses = ['REVIEWED', 'VERIFIED', 'DOUBTFUL'];
    const uniqueCC = new Set(); // Сертификаты
    const uniqueDC = new Set(); // Декларации

    // 1. Сбор уникальных значений из проверенных позиций
    items.forEach(item => {
      if (item.status && allowedStatuses.includes(item.status)) {
        if (item.ccNumber) {
          uniqueCC.add(String(item.ccNumber).trim());
        }
        if (item.dcNumber) {
          uniqueDC.add(String(item.dcNumber).trim());
        }
      }
    });

    if (uniqueCC.size === 0 && uniqueDC.size === 0) return;

    // 2. Установка заголовков (отступаем 2 строки вниз от конца таблицы)
    const headerRow = startRow + 2;

    if (uniqueCC.size > 0) {
      const headerS = sheet.getCell(headerRow, 19);
      headerS.value = "Сертификаты (СС):";
      headerS.font = { bold: true, size: 11 };
    }

    if (uniqueDC.size > 0) {
      const headerV = sheet.getCell(headerRow, 22);
      headerV.value = "Декларации (ДС):";
      headerV.font = { bold: true, size: 11 };
    }

    // 3. Вывод ссылок ccNumber в столбец S (19)
    let currentRowS = headerRow + 1;
    uniqueCC.forEach(docNumber => {
      const cell = sheet.getCell(currentRowS++, 19);
      const encodedSearch = encodeURIComponent(docNumber);
      
      cell.value = {
        text: docNumber,
        hyperlink: `https://262.kz/certs?search=${encodedSearch}`
      };
      cell.font = { color: { argb: 'FF0563C1' }, underline: true, size: 11 };
    });

    // 4. Вывод ссылок dcNumber в столбец V (22)
    let currentRowV = headerRow + 1;
    uniqueDC.forEach(docNumber => {
      const cell = sheet.getCell(currentRowV++, 22);
      const encodedSearch = encodeURIComponent(docNumber);
      
      cell.value = {
        text: docNumber,
        hyperlink: `https://262.kz/certs?search=${encodedSearch}`
      };
      cell.font = { color: { argb: 'FF0563C1' }, underline: true, size: 11 };
    });
  }

  _getPaths() {
    return { 
        uploadDir: path.join(process.cwd(), 'uploads', 'requests', 'images'),
        urlPrefix: '/uploads/requests/images'
    };
  }

  _getCell(row, colIndex) {
    if (colIndex === undefined || colIndex === null || colIndex === "") return null;
    const idx = parseInt(colIndex);
    if (isNaN(idx) || idx < 0) return null;
    return row.cells[idx];
  }

  _parseNumber(val) {
    if (!val) return null;
    // Удаляем пробелы (1 000 -> 1000), меняем запятую на точку
    let str = String(val).replace(/\s/g, '').replace(',', '.');
    const num = parseFloat(str);
    return isFinite(num) ? num : null;
  }

  _generateSignature(headers) {
    if (!headers || headers.length === 0) return null;
    // Склеиваем заголовки для уникального ключа
    const str = headers.map(h => String(h).trim().toLowerCase()).join('|');
    return crypto.createHash('md5').update(str).digest('hex');
  }

  _findHeaderRow(rows) {
    let bestIndex = 0;
    let maxMatches = 0;
    const limit = Math.min(rows.length, 20);

    for (let i = 0; i < limit; i++) {
        const rowCells = rows[i].cells.map(c => String(c || '').toLowerCase());
        let matches = 0;
        
        for (const aliases of Object.values(COLUMN_ALIASES)) {
            if (aliases.some(alias => rowCells.some(cell => cell.includes(alias)))) {
                matches++;
            }
        }

        if (matches > maxMatches) {
            maxMatches = matches;
            bestIndex = i;
        }
    }

    return { 
        headerRowIndex: bestIndex,
        headers: rows[bestIndex] ? rows[bestIndex].cells : [] 
    };
  }

  _detectColumns(headers) {
    const mapping = {};
    if (!headers) return mapping;

    for (const [key, aliases] of Object.entries(COLUMN_ALIASES)) {
      const index = headers.findIndex(header => {
        // 🔥 ПУЛЕНЕПРОБИВАЕМАЯ ПРОВЕРКА: 
        // Если ячейка пустая (undefined/null), сразу пропускаем её
        if (!header) return false;
        
        // Приводим к строке безопасно и переводим в нижний регистр
        const cleanHeader = String(header).toLowerCase();
        
        // Ищем совпадения со словарем
        return aliases.some(alias => cleanHeader.includes(alias));
      });

      if (index !== -1) {
        mapping[key] = index;
      }
    }

    return mapping;
  }
}

module.exports = new ExcelService();
