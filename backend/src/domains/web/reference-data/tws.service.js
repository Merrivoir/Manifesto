const axios = require('axios');
const cheerio = require('cheerio');
const prisma = require('../../../platform/database/prisma');
const fs = require('fs');
const path = require('path');

class BelarusService {
  constructor() {
    this.baseUrl = 'https://www.tws.by';
    this.searchUrl = `${this.baseUrl}/tws/tnved/search`;
    
    this.client = axios.create({
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
        'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
        'Sec-Ch-Ua': '"Not A(Brand";v="99", "Google Chrome";v="121", "Chromium";v="121"',
        'Sec-Ch-Ua-Platform': '"Windows"',
      },
      timeout: 30000,
      withCredentials: true
    });

    this.debugDir = path.resolve(process.cwd(), 'debug_html');
    if (!fs.existsSync(this.debugDir)) fs.mkdirSync(this.debugDir);
  }

  // --- ГЛАВНЫЙ МЕТОД ---
  async syncWithDiagnostics(targetCodes = null) {
    const isManual = !!(targetCodes && targetCodes.length > 0);
    console.log(`🕵️ СТАРТ синхронизации (Режим: ${isManual ? 'ТОЧЕЧНЫЙ' : 'ПОЛНЫЙ'})...`);
    
    let allCodes = [];
    if (isManual) {
      allCodes = targetCodes.map(c => ({ code: c }));
      console.log(`🎯 Обработка кодов: ${targetCodes.join(', ')}`);
    } else {
      allCodes = await prisma.tnvedRaw.findMany({
        select: { code: true },
        where: { code: { gte: '0000000000' } },
      });
    }

    const errorLogPath = path.resolve(process.cwd(), 'failed_codes.json');
    if (!isManual) fs.writeFileSync(errorLogPath, '[]'); 

    const CONCURRENCY = isManual ? 1 : 3;
    let processedCount = 0;

    for (let i = 0; i < allCodes.length; i += CONCURRENCY) {
      const batch = allCodes.slice(i, i + CONCURRENCY);
      // Передаем флаг ручного запуска для сохранения дампов
      await Promise.all(batch.map(item => this._processSafe(item.code, errorLogPath, isManual)));
      
      processedCount += batch.length;
      if (processedCount % 10 === 0 || isManual) {
        console.log(`Прогресс: ${processedCount}/${allCodes.length}`);
      }
      
      await new Promise(r => setTimeout(r, isManual ? 500 : 2000));
    }
    
    console.log('✅ Обработка завершена');
  }

  // --- РЕЖИМ ОТЛАДКИ ---
  async getRawHtmlForDebug(tnvedCode) {
    const params = new URLSearchParams();
    params.append('q', tnvedCode);

    const searchRes = await this.client.post(this.searchUrl, params);
    const $search = cheerio.load(searchRes.data);
    let detailLink = null;

    $search('a').each((i, el) => {
      const href = $search(el).attr('href');
      if (href && href.includes('/tws/tnved/code/')) {
        detailLink = href;
        return false;
      }
    });

    if (!detailLink) return `<h1>Link not found for ${tnvedCode}</h1><pre>${searchRes.data}</pre>`;

    const detailRes = await this.client.get(`${this.baseUrl}${detailLink}`);
    // Возвращаем HTML, чтобы ты мог открыть его в браузере через Postman
    return detailRes.data; 
  }

  // --- ГЛАВНЫЙ МЕТОД ПРЕДПРОСМОТРА ---
  async previewCodes(tnvedCode) {
    // Вызываем нашу основную логику парсинга
    const results = await this._scrapeLogic(tnvedCode, { saveToDb: false });
    return results;
  }

  // --- ПРОВЕРКА СУЩЕСТВОВАНИЯ КОДА В БАЗЕ ---
  async validateCodeExists(code) {
    const exists = await prisma.tnvedRaw.findUnique({
        where: { code: code },
        select: { code: true } // Выбираем только само поле, чтобы не тянуть лишние данные
    });
    return !!exists; // Возвращает true, если код найден в вашей таблице tnved_raw
  }

  // --- ПОПЫТКИ С ОБРАБОТКОЙ С КОДОМ ---
  async _processSafe(code, errorLogPath, isManual) {
    const RETRIES = isManual ? 1 : 3; // Для ручного запуска не ждем долго
    let attempt = 0;

    while (attempt < RETRIES) {
      try {
        await this._scrapeLogic(code, isManual);
        return; 
      } catch (e) {
        attempt++;
        console.warn(`⚠️ [${code}] Ошибка (попытка ${attempt}/${RETRIES}): ${e.message}`);
        
        if (attempt === RETRIES) {
          this._logError(errorLogPath, { code, error: e.message, time: new Date().toISOString() });
        } else {
          await new Promise(r => setTimeout(r, 3000));
        }
      }
    }
  }

  // --- ПАРСИНГ И СОХРАНЕНИЕ ДОП КОДОВ В БАЗУ ДАННЫХ ---
  async _scrapeLogic(tnvedCode, options = { saveToDb: true }) {
    const params = new URLSearchParams();
    params.append('q', tnvedCode);

    const searchRes = await this.client.post(this.searchUrl, params);
    const $search = cheerio.load(searchRes.data);
    let detailLink = null;

    $search('a').each((i, el) => {
      const href = $search(el).attr('href');
      if (href && href.includes('/tws/tnved/code/')) {
        detailLink = href;
        return false; 
      }
    });

    if (!detailLink) {
      this._saveSnapshot(tnvedCode, 'search_fail', searchRes.data);
      throw new Error('Link not found in search results');
    }

    await new Promise(r => setTimeout(r, 1000));
    const detailRes = await this.client.get(`${this.baseUrl}${detailLink}`);
    const $ = cheerio.load(detailRes.data); // 🔥 Страница уже загружена и распарсена в память

    // 1. Вызываем парсинг нетарифных мер, передавая готовый объект $
    const noTarifMeasures = await this._noTarif(tnvedCode, $, { saveToDb: options.saveToDb });

    const results = [];
    const targetTitle = "Классификатор дополнительной таможенной информации";

    // 1. Ищем заголовок, который является именно узлом с текстом, а не огромным контейнером
    let headerElement = null;
    
    // Ищем элементы, которые содержат текст, но их ДЕТИ его уже не содержат (самый глубокий уровень)
    $(':contains("' + targetTitle + '")').each((i, el) => {
      const $el = $(el);
      const text = $el.text().trim();
      
      // Проверяем: это актуальный заголовок?
      if (text.includes(targetTitle) && !text.includes("утратившие силу")) {
        // Проверка на "раздутость": если внутри есть еще элементы с тем же текстом, пропускаем этот (он родитель)
        if ($el.find(':contains("' + targetTitle + '")').length === 0) {
          headerElement = $el;
          return false; 
        }
      }
    });

    // Если "самый глубокий" не найден, берем обычный (как фоллбек)
    if (!headerElement) {
       headerElement = $('.panel-title, .panel-heading').filter(function() {
         return $(this).text().includes(targetTitle) && !$(this).text().includes("утратившие силу");
       }).first();
    }

    //console.log(`[${tnvedCode}] ✅ Точный заголовок найден: ${headerElement.text().substring(0, 50)}...`);

    // 2. Ищем контент (теперь от точного элемента)
    let contentContainer = null;
    
    // Сначала смотрим на ссылку (Bootstrap collapse)
    const contentId = headerElement.attr('href') || headerElement.attr('aria-controls') || headerElement.closest('a').attr('href');
    
    if (contentId) {
      contentContainer = $(contentId.startsWith('#') ? contentId : `#${contentId}`);
    }

    // Если по ID не вышло, ищем ближайшую панель и в ней список
    if (!contentContainer || contentContainer.length === 0) {
      contentContainer = headerElement.closest('.panel, .card');
    }

    // 3. Ищем строки (пробуем два варианта селекторов)
    let listItems = contentContainer.find('li.list-group-item');
    if (listItems.length === 0) {
        listItems = contentContainer.find('.list-group-item');
    }

    console.log(`[${tnvedCode}] 📊 Найдено строк в блоке: ${listItems.length}`);

    listItems.each((i, el) => {
      const $li = $(el);
      const codeSpan = $li.find('.fw-bold').first();
      const addCode = codeSpan.text().trim();

      if (addCode && /^\d{4}$/.test(addCode)) {
        const $clone = $li.clone();
        // Вычищаем всё лишнее
        $clone.find('.fw-bold, .small-muted, .mx-1, script, style').remove();
            
        let desc = $clone.text().trim()
          .replace(/\s+/g, ' ')
          .replace(/^–\s*/, '')
          .replace(/^- \s*/, '');
 
        results.push({
          tnvedCode: tnvedCode,
          additionalCode: addCode,
          description: desc
        });
      }
    });

    // 3. Сохранение
    if (options.saveToDb && results.length > 0) {
      await prisma.belarusAdditionalCode.deleteMany({ where: { tnvedCode } });
      await prisma.belarusAdditionalCode.createMany({ data: results });
      console.log(`[${tnvedCode}] ✅ Сохранено: ${results.length}`);
    } else {
      await this._handleNoCodes(tnvedCode);
    }

    // 🔥 2. Возвращаем комбинированный объект
    return {
      additionalCodes: results,
      nonTariffMeasures: noTarifMeasures
    };
  }

  // --- ПАРСИНГ НЕТАРИФНЫХ МЕР И РАЗРЕШИТЕЛЬНЫХ ДОКУМЕНТОВ ---
  async _noTarif(tnvedCode, $, options = { saveToDb: false }) {
    const results = [];
    const targetTitle = "Меры нетарифного регулирования";

    // 1. Ищем актуальный заголовок (не "утратившие силу")
    let headerElement = null;
    $(':contains("' + targetTitle + '")').each((i, el) => {
      const $el = $(el);
      const text = $el.text().trim();
      
      if (text.includes(targetTitle) && !text.includes("утратившие силу")) {
        if ($el.find(':contains("' + targetTitle + '")').length === 0) {
          headerElement = $el;
          return false; 
        }
      }
    });

    if (!headerElement) {
       headerElement = $('.panel-title, .panel-heading').filter(function() {
         return $(this).text().includes(targetTitle) && !$(this).text().includes("утратившие силу");
       }).first();
    }

    if (!headerElement || headerElement.length === 0) {
      console.log(`[${tnvedCode}] ℹ️ Нетарифные меры не найдены.`);
      return results; // Возвращаем пустой массив, если мер нет
    }

    // 2. Ищем контейнер с контентом
    let contentContainer = null;
    const contentId = headerElement.attr('href') || headerElement.attr('aria-controls') || headerElement.closest('a').attr('href');
    
    if (contentId) {
      contentContainer = $(contentId.startsWith('#') ? contentId : `#${contentId}`);
    }

    if (!contentContainer || contentContainer.length === 0) {
      contentContainer = headerElement.closest('.panel, .card');
    }

    // 3. Парсим блоки правил (каждое правило лежит в div.mb-3)
    const ruleBlocks = contentContainer.find('.mb-3');
    console.log(`[${tnvedCode}] 📊 Найдено блоков нетарифных мер: ${ruleBlocks.length}`);

    ruleBlocks.each((i, el) => {
      const $block = $(el);

      // А) Тип меры
      const measureType = $block.find('div > span.fw-bold').first().text().trim();

      // Б) Описание продукции
      const $descBlock = $block.find('div.text-muted').filter(function() {
        return $(this).find('p').length > 0;
      }).first();

      let productDesc = '';
      if ($descBlock.length > 0) {
        const $clone = $descBlock.clone();
        $clone.find('li').prepend(' - ');
        productDesc = $clone.text().trim().replace(/\s+/g, ' '); 
      }

      // В) Требуемый документ
      let requiredDoc = '';
      const $docLabel = $block.find('span.fw-bold:contains("Требуется документ")');
      if ($docLabel.length > 0) {
        requiredDoc = $docLabel.next('span').text().trim();
      }

      if (measureType && productDesc) {
        results.push({
          tnvedCode: tnvedCode,
          measureType: measureType,
          productDescription: productDesc,
          requiredDocument: requiredDoc || null
        });
      }
    });

    // 4. Сохранение
    if (options.saveToDb && results.length > 0) {
      // Пример раскомментирования для сохранения
      // await prisma.nonTariffMeasure.deleteMany({ where: { tnvedCode } });
      // await prisma.nonTariffMeasure.createMany({ data: results });
      console.log(`[${tnvedCode}] ✅ Сохранено нетарифных мер: ${results.length}`);
    }

    return results;
  }

  async _handleNoCodes(tnvedCode) {
    await prisma.belarusAdditionalCode.deleteMany({ where: { tnvedCode } });
    await prisma.belarusAdditionalCode.create({
      data: {
        tnvedCode: tnvedCode,
        additionalCode: "-",
        fullCode: tnvedCode,
        description: "-"
      }
    });
  }

  _saveSnapshot(code, reason, html) {
    const filename = `${code}_${reason}.html`;
    const fullPath = path.join(this.debugDir, filename);
    fs.writeFileSync(fullPath, html);
    console.log(`📸 Дамп сохранен: ${filename}`);
  }

  _logError(filePath, errorObj) {
    try {
      const currentContent = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '[]';
      const json = JSON.parse(currentContent);
      json.push(errorObj);
      fs.writeFileSync(filePath, JSON.stringify(json, null, 2));
    } catch (e) {
      console.error('Ошибка записи лога:', e.message);
    }
  }
}

module.exports = new BelarusService();