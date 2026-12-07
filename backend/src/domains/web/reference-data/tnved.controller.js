// backend/src/controllers/tnved.controller.js
const prisma = require('../../../platform/database/prisma');
const AiFactory = require('../../../platform/ai/ai.factory')
const axios = require('axios');
const { getAiConfig } = require('../classification/user-ai-config.service');
const vectorService = require('../classification/vector.service'); // Наш сервис из предыдущих шагов
const { getIO } = require('../../../platform/http/realtime-gateway');


module.exports = {

  // Скачивание кодов ТНВЭД с tnved.info
  async syncOfficialRaw(req, res) {
    try {
      res.json({ message: '📥 Скачивание дерева ТН ВЭД запущено в фоне...' });

      (async () => {
        const start = Date.now();
        console.log('📡 [Sync] Начинаем скачивание дерева...');
        
        const API_URL = 'https://api.tnved.info/api/Tree/GetChildNodes';
        const HEADERS = {
          'User-Agent': 'Mozilla/5.0 (Script; Node.js) AppleWebKit/537.36',
          'Accept': 'application/json'
        };

        const allLeafNodes = [];
        const sleep = (ms) => new Promise(r => setTimeout(r, ms));

        // --- ЭТАП 1: РЕКУРСИВНЫЙ ОБХОД (СБОР ДАННЫХ) ---
        const processNode = async (parentId, parentName = '') => {
          try {
            const params = parentId ? { parentId } : {}; 
            const response = await axios.get(API_URL, { params, headers: HEADERS });
            const children = response.data.children || response.data.entries;

            if (!children || children.length === 0) return;

            for (const item of children) {
              const currentName = item.treeName.trim();
              let fullName = parentName;

              // Логика формирования имени (пропускаем Разделы I, II...)
              if (item.code.match(/^[IVX]+$/)) {
                fullName = ""; 
              } else {
                // Улучшенная склейка: если родитель пустой, не ставим запятую
                fullName = parentName ? `${parentName}, ${currentName}` : currentName;
              }

              // Если это конечный код (10 знаков)
              if (item.is10 === true || item.code.length === 10) {
                allLeafNodes.push({
                  code: item.code,
                  fullDescription: fullName,
                  cleanName: currentName
                });
                        
                if (allLeafNodes.length % 500 === 0) {
                  console.log(`🕷️ Найдено: ${allLeafNodes.length} (Код: ${item.code})`);
                }
              } else {
                // Ныряем глубже
                await processNode(item.id, fullName);
              }
            }
          } catch (e) {
            console.error(`❌ Ошибка API TNVED (ID ${parentId}):`, e.message);
            await sleep(1000); // Пауза и надеемся, что это было временно
          }
        };

        await processNode(null); 
        console.log(`✅ [Sync] Дерево скачано в память. Листов: ${allLeafNodes.length}`);

        // --- СОХРАНЕНИЕ В TnvedRaw ---
        console.log('💾 [Sync] Перезапись таблицы TnvedRaw...');
        
        // Транзакция: Удаляем старое -> Пишем новое
        await prisma.$transaction([
            prisma.tnvedRaw.deleteMany(), // Чистим буфер
            prisma.tnvedRaw.createMany({  // Вставляем пачкой
                data: allLeafNodes.map(node => ({
                    code: node.code,
                    fullDescription: node.fullDescription
                })),
                skipDuplicates: true
            })
        ]);

        const duration = ((Date.now() - start) / 1000).toFixed(1);
        console.log(`🎉 [Sync] Готово! Сырые данные сохранены за ${duration} сек.`);

      })().catch(e => console.error("❌ Sync Error:", e));

    } catch (e) {
        console.error(e);
    }
  },

  //Векторизация официального описания кодов ТНВЭД
  // GET /api/vectorize?force=true
  async vectorizeOfficial(req, res) {
    try {
      const forceUpdate = req.query.force === 'true';
      const userId = req.user.id;

      if (!userId) return res.status(401).json({ error: 'Необходима авторизация' });

      res.json({
        success: true,
        message: forceUpdate 
          ? '🔥 ВНИМАНИЕ: Запущен режим ПОЛНОЙ перегенерации базы. Старые векторы будут удалены.'
          : '🧠 Запущен режим синхронизации. Добавляем только недостающие векторы. Процесс остановится при первой ошибке.'
      });

      // =========================================================
      // ФОНОВЫЙ ПРОЦЕСС
      // =========================================================
      (async () => {
        console.log(`\n🏁 [Vectorize] СТАРТ ПРОЦЕССА. Режим: ${forceUpdate ? 'FORCE (Полная перезапись)' : 'SYNC (Доливка)'}`);
        
        try {
          // --- ИНИЦИАЛИЗАЦИЯ ИИ ---
          console.log(`⚙️ [Vectorize] Загрузка конфигурации ИИ для пользователя ID: ${userId}...`);
          const humanizeConfig = await getAiConfig(userId, 'HUMANIZATION');
          const rewriterAI = AiFactory.createFromConfig(humanizeConfig);
          const vectorAI = AiFactory.createSystemEmbedding(humanizeConfig.gatewayUrl);
          
          console.log(`✅ [Vectorize] Гуманизация: ${humanizeConfig.provider} (${humanizeConfig.model})`);
          console.log(`✅ [Vectorize] Векторизация: Системный OpenAI`);

          // --- ЛОГИКА ВЫБОРКИ ДАННЫХ ---
          let itemsToProcess = [];
          let totalCount = 0;

          if (forceUpdate) {
              console.log('🧹 [Vectorize] FORCE-режим: Очищаем старые векторы (OFFICIAL)...');
              await prisma.$executeRaw`DELETE FROM "tnved_embeddings" WHERE source = 'OFFICIAL'`;
              
              console.log('🔍 [Vectorize] Загружаем все записи из эталонного справочника...');
              itemsToProcess = await prisma.$queryRaw`SELECT * FROM "tnved_raw" ORDER BY code ASC`;
              totalCount = itemsToProcess.length;
          } else {
              console.log('🔍 [Vectorize] SYNC-режим: Вычисляем дельту (новые записи)...');
              const rawCount = await prisma.$queryRaw`SELECT code FROM "tnved_raw"`;
              const vectorCount = await prisma.$queryRaw`SELECT code FROM "tnved_embeddings" WHERE source = 'OFFICIAL'`;
              
              if (rawCount.length <= vectorCount.length) {
                console.log(`✅ [Vectorize] База актуальна. Обновление не требуется (Сырых: ${rawCount.length}, Векторов: ${vectorCount.length})`);
                return;
              }

              itemsToProcess = await prisma.$queryRaw`
                SELECT * FROM "tnved_raw"
                WHERE code NOT IN (SELECT code FROM "tnved_embeddings" WHERE source = 'OFFICIAL')
                ORDER BY code ASC
              `;
              totalCount = itemsToProcess.length;
          }

          if (totalCount === 0) {
            console.log(`✅ [Vectorize] Нет данных для обработки.`);
            return;
          }

          console.log(`🚀 [Vectorize] Найдено ${totalCount} записей для обработки.`);

          // --- ПАКЕТНАЯ ОБРАБОТКА ---
          const BATCH_SIZE = 20;
          let savedCount = 0;

          for (let i = 0; i < totalCount; i += BATCH_SIZE) {
            const batchNum = Math.floor(i / BATCH_SIZE) + 1;
            const totalBatches = Math.ceil(totalCount / BATCH_SIZE);
            const batch = itemsToProcess.slice(i, i + BATCH_SIZE);
            
            console.log(`\n📦 [Батч ${batchNum}/${totalBatches}] Обработка позиций ${i + 1} - ${i + batch.length}...`);

            // 1. Гуманизация текста (ОЧЕЛОВЕЧИВАНИЕ)
            console.log(`   🧠 [Humanize] Отправляем ${batch.length} записей в ИИ...`);
            let humanizedMap;
            try {
              humanizedMap = await rewriterAI.humanizeOfficialBatch(humanizeConfig.prompt, batch);
              console.log(`   ✅ [Humanize] Успех! Получено ${humanizedMap.size} переписанных описаний.`);
            } catch (e) { 
              console.error(`   ❌ [Humanize] ФАТАЛЬНАЯ ОШИБКА ИИ: ${e.message}`);
              throw e; // 🔥 ЖЕСТКИЙ СТОП: Прерываем весь процесс
            }

            // 2. Векторизация и сохранение
            console.log(`🧮 [Vectorize] Генерируем векторы и сохраняем в БД...`);
            
            // Используем Promise.all. Если хотя бы один промис упадет, Promise.all сразу выбросит ошибку!
            await Promise.all(batch.map(async (item) => {
              try {
                let cleanText = humanizedMap.get(item.code);
                
                // Фолбэк, если ИИ пропустил код
                if (!cleanText && item.fullDescription) {
                  cleanText = item.fullDescription.replace(/[-–—]+\s*прочие/gi, '').trim();
                }
                if (!cleanText) return;

                const combinedDescription = `${item.fullDescription} | ${cleanText}`;

                // Получаем вектор через наш сервис
                const vector = await vectorService.getEmbedding(cleanText, vectorAI);
                
                if (!vector) {
                  throw new Error(`VectorService вернул null для текста: ${cleanText.substring(0, 30)}...`);
                }

                // Пишем в БД
                await prisma.$executeRaw`
                  INSERT INTO "tnved_embeddings" ("code", "description", "source", "embedding")
                  VALUES (${item.code}, ${combinedDescription}, 'OFFICIAL', ${vector}::vector)
                `;
                
                console.log(`📍 Сохранен вектор для ТН ВЭД: ${item.code}`);
                savedCount++;

              } catch (itemError) {
                console.error(`❌ [Vector/DB] Ошибка на коде ${item.code}:`, itemError.message);
                throw itemError; // 🔥 ЖЕСТКИЙ СТОП: Летит наверх и прерывает Promise.all
              }
            }));

            // Прогресс и защита от Rate Limits
            const percent = Math.round((savedCount / totalCount) * 100);
            console.log(`   📊 Прогресс: ${percent}% (Сохранено ${savedCount}/${totalCount} векторов)`);
            
            // Небольшая пауза между батчами
            await new Promise(r => setTimeout(r, 500));
          }

          console.log(`\n🎉 [Vectorize] ГОТОВО! Успешно обработано и сохранено ${savedCount} записей.`);

        } catch (bgError) {
          // Сюда прилетит любая ошибка из throw e
          console.error(`\n🚨 [Vectorize] ПРОЦЕСС АВАРИЙНО ОСТАНОВЛЕН!`);
          console.error(`🚨 Причина:`, bgError.message);
          console.error(`💡 Подсказка: Устраните ошибку и запустите метод без флага ?force=true, чтобы продолжить с места падения.`);
        }

      })(); // Конец фонового процесса

    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  },


  // Векторизация описаний из истории (ProductReference)
  async vectorizeHistory(req, res) {
    try {
      // 1. Сначала считаем, сколько нужно векторизовать
      const products = await prisma.$queryRaw`
        SELECT p.id, p."tnvedCode", p."cleanName"
        FROM "ProductReference" p
        WHERE p."tnvedCode" IS NOT NULL 
          AND p."cleanName" IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 
            FROM "tnved_embeddings" e 
            WHERE e."productReferenceId" = p.id
          )
      `;

      if (products.length === 0) {
        return res.json({ 
          success: true, 
          message: 'Все нормализованные товары уже векторизованы!' 
        });
      }

      res.json({ 
        success: true, 
        message: `🚀 Векторизация запущена для ${products.length} товаров...`,
        total: products.length
      });

      // --- ФОНОВЫЙ ПРОЦЕСС ---
      (async () => {
        const io = getIO();
        console.log(`🏁 [ProductVector] Старт процесса... Всего задач: ${products.length}`);
        
        // Оповещаем фронт о старте
        io.to('settings').emit('db_vectorization:start', { total: products.length });

        const BATCH_SIZE = 10; 
        const sleep = (ms) => new Promise(r => setTimeout(r, ms));

        let processedCount = 0; // Для прогресс-бара (и успехи, и ошибки)
        let savedCount = 0;     // Только реальные успехи

        // Главный цикл обработки
        for (let i = 0; i < products.length; i += BATCH_SIZE) {
          const batch = products.slice(i, i + BATCH_SIZE);

          await Promise.all(batch.map(async (p) => {
            try {
              if (!p.cleanName || p.cleanName.length < 2) return;
              
              // 🔥 Используем наш системный сервис вместо прямого вызова openai
              const vector = await vectorService.getEmbedding(p.cleanName);

              if (vector && vector.length === 1536) {
                // Сохраняем с привязкой к ID
                await prisma.$executeRaw`
                  INSERT INTO "tnved_embeddings" (
                    "code", 
                    "description", 
                    "source", 
                    "embedding", 
                    "productReferenceId"
                  )
                  VALUES (
                    ${p.tnvedCode}, 
                    ${p.cleanName}, 
                    'HISTORY', 
                    ${vector}::vector, 
                    ${p.id}
                  )
                `;
                savedCount++;
              }
            } catch (e) {
              console.error(`❌ Ошибка ID ${p.id}:`, e.message);
            } finally {
              // В любом случае увеличиваем счетчик обработанных для прогресс-бара
              processedCount++; 
            }
          }));
            
          // 🔥 Отправляем прогресс на фронтенд
          io.to('settings').emit('db_vectorization:progress', { 
            current: processedCount, 
            total: products.length 
          });

          // Пауза между пачками для лимитов API
          await sleep(200); 
        }

        console.log(`🎉 [ProductVector] Готово! Векторизовано: ${savedCount} из ${products.length}`);
        // Оповещаем фронт о завершении
        io.to('settings').emit('db_vectorization:done', { total: savedCount });

      })().catch(e => {
        console.error('BG Error:', e);
        const io = getIO();
        io.to('settings').emit('db_vectorization:error', { message: 'Критическая ошибка векторизации' });
      });

    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  },

  // Подбор кода ТНВЭД
  async search(req, res) {
    const reqId = Date.now(); 

    try {
      const { query } = req.body;
      if (!query) return res.status(400).json({ error: 'Пустой запрос' });

      console.log(`[${reqId}] 🔍 Оригинал: "${query}"`);

      // --- ШАГ 0: AI-расширение запроса (Магия) ---
      // Мы просим GPT перевести сленг в термины ТН ВЭД
      let optimizedQuery = query;
      
      // Включаем "улучшайзер" только если запрос короткий (меньше 5 слов), 
      // так как длинные описания обычно уже содержат нужные слова.
      // 2. AI-Расширение (Тюнингованная версия)
      if (query.split(' ').length < 6) {
        console.time(`[${reqId}] AI-Expand`);
        try {
          const aiExpandResponse = await openai.chat.completions.create({
            model: "gpt-4o-mini",
            messages: [
              { 
                role: "system", 
                content: `Ты — эксперт по таможенной классификации (ТН ВЭД).
Твоя задача — превратить бытовой запрос в термины товарной номенклатуры.

ПРАВИЛА:
1. Определи РОДОВОЕ ПОНЯТИЕ (Что это? Ящик? Часть? Механизм?).
2. Определи МАТЕРИАЛ (Пластмасса? Металл? Текстиль?).
3. Если это УПАКОВКА/ЧЕХОЛ для предмета X — добавь слова: "футляр", "емкость", "тара", "корпус".
4. Если это АВТОАКСЕССУАР — добавь: "части и принадлежности моторных транспортных средств", "изделия из пластмасс", "принадлежности кузова".

ПРИМЕР:
"очечник в авто" -> "футляр для очков изделия из пластмасс 3926 принадлежности кузова 8708 емкость для хранения 4202"
"тормозные колодки" -> "части тормозной системы фрикционные материалы 8708"
Ответ: только список терминов.` 
              },
              { role: "user", content: query }
            ],
            temperature: 0.3, // Чуть больше креатива, чтобы накидал вариантов
            max_tokens: 100
          });
              
          const expansion = aiExpandResponse.choices[0].message.content;
              
          // ВАЖНО: Мы ставим expansion ПЕРЕД оригиналом, или смешиваем. 
          // Если expansion очень хороший, он должен "тянуть" вектор.
          processingQuery = `${query} ${expansion}`; 
              
          debugInfo.expansion = expansion;
        } catch (e) {
          console.error('Ошибка расширения:', e.message);
        }
        console.timeEnd(`[${reqId}] AI-Expand`);
      }

      // --- ШАГ 1: Векторизация (уже расширенного запроса) ---
      console.time(`[${reqId}] Embedding`);
      const response = await openai.embeddings.create({
        model: "text-embedding-3-small",
        input: optimizedQuery, // <--- Отправляем улучшенный текст
      });
      console.timeEnd(`[${reqId}] Embedding`);

      const queryVector = response.data[0].embedding;

      // --- ШАГ 2: Поиск в БД (без изменений) ---
      console.time(`[${reqId}] Database`);

      const historyPromise = prisma.$queryRaw`
        SELECT id, code, description, source,
            (1 - (embedding <=> ${queryVector}::vector)) as similarity
        FROM "tnved_embeddings"
        WHERE source = 'HISTORY'
        ORDER BY embedding <=> ${queryVector}::vector ASC
        LIMIT 10;
      `;

      const officialPromise = prisma.$queryRaw`
        SELECT id, code, description, source,
            (1 - (embedding <=> ${queryVector}::vector)) as similarity
        FROM "tnved_embeddings"
        WHERE source = 'OFFICIAL'
        ORDER BY embedding <=> ${queryVector}::vector ASC
        LIMIT 10;
      `;

      const [historyRaw, officialRaw] = await Promise.all([historyPromise, officialPromise]);
      console.timeEnd(`[${reqId}] Database`);

      // Очистка BigInt
      const cleanData = (data) => JSON.parse(JSON.stringify(data, (key, value) =>
        typeof value === 'bigint' ? value.toString() : value
      ));

      res.json({
          debug: { original: query, expanded: optimizedQuery }, // Полезно для отладки на фронте
          history: cleanData(historyRaw),
          official: cleanData(officialRaw)
      });

    } catch (e) {
      console.error(`[${reqId}] ❌ Ошибка:`, e);
      res.status(500).json({ error: e.message });
    }
  },

  // "Битва" моделей в классификации
  async battle(req, res) {
    const reqId = Date.now();
    
    // Тестовые фразы по умолчанию, если не прислали в body
    const queries = req.body.queries || [
        "автомобильный очечник",
        "пресс-форма для литья",
        "умная колонка с алисой",
        "тормозные колодки",
        "айфон 15 про макс"
    ];

    // Промпт - единый для всех, чтобы бой был честным
    const SYSTEM_PROMPT = `
      Ты эксперт ТН ВЭД. Твоя задача — перевести запрос пользователя на язык таможенного классификатора.
      
      ПРАВИЛА:
      1. Напиши РОДОВОЕ ПОНЯТИЕ (что это? устройство? часть? механизм?).
      2. Укажи МАТЕРИАЛ (пластмасса, металл, керамика).
      3. Укажи ФУНКЦИЮ (для передачи данных, для защиты, для упаковки).
      4. Если это сленг ("мобила", "очечник") — замени на официальный термин ("телефонный аппарат", "футляр").
      
      ВЕРНИ ТОЛЬКО СПИСОК ТЕРМИНОВ. Без вступлений.
    `;

    // 🥊 СПИСОК ГЛАДИАТОРОВ
    const GLADIATORS = [
        {
            id: 'gpt-4o-mini',
            name: '🟢 OpenAI (4o-mini)',
            provider: 'openai',
            model: 'gpt-4o-mini'
        },
        {
            id: 'gemini-flash',
            name: '🔵 Google (Gemini 1.5 Flash)',
            provider: 'google',
            model: 'gemini-1.5-flash'
        },
        {
            id: 'deepseek-v3',
            name: '🟣 DeepSeek (V3)',
            provider: 'deepseek',
            model: 'deepseek-chat'
        },
        {
            id: 'qwen-turbo',
            name: '🟠 Qwen (Turbo)',
            provider: 'openrouter',
            model: 'qwen/qwen-2.5-72b-instruct' // Одна из лучших открытых моделей
        },
        {
            id: 'mistral-nemo',
            name: '🟡 Mistral (Nemo)',
            provider: 'openrouter',
            model: 'mistralai/mistral-nemo' // Очень быстрая и умная "малышка"
        }
    ];

    try {
        res.write(`[START] Начало битвы моделей. Запросов: ${queries.length}\n`);

        const REPORT = {};

        for (const query of queries) {
            console.log(`\n⚔️ Битва за запрос: "${query}"`);
            REPORT[query] = [];

            for (const gladiator of GLADIATORS) {
                const start = Date.now();
                let expandedQuery = "";
                let error = null;

                try {
                    // --- ЛОГИКА ВЫЗОВА РАЗНЫХ API ---
                    if (gladiator.provider === 'openai') {
                        const r = await openai.chat.completions.create({
                            model: gladiator.model,
                            messages: [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: query }],
                            temperature: 0.2
                        });
                        expandedQuery = r.choices[0].message.content;

                    } else if (gladiator.provider === 'google') {
                        const model = genAI.getGenerativeModel({ model: gladiator.model });
                        // У Gemini нет системного промпта в старом API, шлем всё в user message или systemInstruction (в новом)
                        const r = await model.generateContent(`${SYSTEM_PROMPT}\n\nЗапрос: ${query}`);
                        expandedQuery = r.response.text();

                    } else if (gladiator.provider === 'deepseek') {
                        const r = await deepseek.chat.completions.create({
                            model: gladiator.model,
                            messages: [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: query }],
                            temperature: 0.2
                        });
                        expandedQuery = r.choices[0].message.content;

                    } else if (gladiator.provider === 'openrouter') {
                        const r = await openrouter.chat.completions.create({
                            model: gladiator.model,
                            messages: [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: query }],
                            // Доп заголовки для OpenRouter
                            extraHeaders: { "HTTP-Referer": "http://localhost:3000", "X-Title": "TNVED Battle" } 
                        });
                        expandedQuery = r.choices[0].message.content;
                    }

                    // Чистим ответ от кавычек и лишнего
                    expandedQuery = expandedQuery.replace(/["\n]/g, ' ').trim();

                    // --- ПРОВЕРКА БОЕМ (Поиск в БД) ---
                    // Векторизуем полученное "расширение" (всегда через OpenAI Embedding!)
                    const vectorRes = await openai.embeddings.create({
                        model: "text-embedding-3-small",
                        input: `${query} ${expandedQuery}` // Склеиваем оригинал + совет ИИ
                    });
                    const vector = vectorRes.data[0].embedding;

                    // Ищем в ОФИЦИАЛЬНОМ (самое сложное)
                    const searchRes = await prisma.$queryRaw`
                        SELECT code, description, (1 - (embedding <=> ${vector}::vector)) as similarity
                        FROM "tnved_embeddings"
                        WHERE source = 'OFFICIAL'
                        ORDER BY embedding <=> ${vector}::vector ASC
                        LIMIT 1;
                    `;

                    const time = Date.now() - start;
                    const topResult = searchRes[0] || { code: '---', description: 'Ничего', similarity: 0 };

                    const resultObj = {
                        model: gladiator.name,
                        time_ms: time,
                        expansion: expandedQuery,
                        found_code: topResult.code,
                        found_desc: topResult.description.substring(0, 60) + '...',
                        similarity: parseFloat(topResult.similarity.toFixed(4))
                    };

                    REPORT[query].push(resultObj);
                    console.log(`   ✅ ${gladiator.name}: ${resultObj.similarity} (${resultObj.found_code})`);

                } catch (e) {
                    console.error(`   ❌ ${gladiator.name} сдох:`, e.message);
                    REPORT[query].push({ model: gladiator.name, error: e.message });
                }
            }
        }

        // Финальный ответ JSON
        // Мы отправляли res.write ранее, поэтому сейчас просто завершаем
        // Но лучше для Postman вернуть чистый JSON, убрав res.write выше, 
        // или использовать res.json(REPORT) если не нужен стриминг.
        // Давай вернем JSON.
        res.json({
            success: true,
            timestamp: new Date(),
            results: REPORT
        });

    } catch (e) {
        console.error(e);
        res.status(500).json({ error: e.message });
    }
  },

  // Метод контроллера:
  async cleanupHistory(req, res) {
    const userId = req.user.id; // Берем ID админа/менеджера, который нажал кнопку

    try {
      // 1. Считаем, сколько вообще записей нуждаются в чистке
      const totalItems = await prisma.productReference.count({
        where: { cleanName: null, name: { not: null } }
      });

      if (totalItems === 0) {
        return res.json({ 
          success: true, 
          message: 'База уже полностью нормализована! Нет данных для обработки.' 
        });
      }

      res.json({ 
        success: true, 
        message: '🧼 AI-чистка запущена в фоновом режиме.',
        total: totalItems
      });

      // --- ФОНОВЫЙ ПРОЦЕСС ---
      (async () => {
        const io = getIO();
        console.log(`🏁 [Background] Старт очистки истории... Всего записей: ${totalItems}`);
        
        try {
          // 🔥 1. ПОЛУЧАЕМ ПЕРСОНАЛЬНЫЙ КОНФИГ И ПРОВАЙДЕРА ДЛЯ ЭТАПА NORMALIZATION
          const normConfig = await getAiConfig(userId, 'NORMALIZATION');
          const provider = AiFactory.createFromConfig(normConfig); 

          const BATCH_SIZE = 15;
          let processedCount = 0;

          // Сообщаем всем админам, что процесс пошел
          io.to('settings').emit('db_normalization:start', { total: totalItems });

          while (true) {
            // Ищем пачку
            const items = await prisma.productReference.findMany({
              where: { cleanName: null, name: { not: null } },
              take: BATCH_SIZE,
              select: { id: true, name: true, description31: true }
            });

            if (items.length === 0) break;

            try {
              // 🔥 2. ДЕЛЕГИРУЕМ РАБОТУ (Передаем системный/кастомный промпт первым аргументом!)
              const cleanMap = await provider.normalizeDescriptions(normConfig.prompt, items);

              // 3. Сохраняем результаты
              const updates = items.map(item => {
                let newVal = cleanMap.get(item.id);

                if (!newVal) {
                  // Помечаем [SKIP], чтобы потом легко отфильтровать мусор в БД
                  newVal = "[SKIP] " + (item.name || '').substring(0, 100); 
                }

                return prisma.productReference.update({
                  where: { id: item.id },
                  data: { cleanName: newVal }
                });
              });

              await prisma.$transaction(updates);
              
              processedCount += items.length;
              console.log(`✅ [Background] Очищено: ${processedCount} / ${totalItems}`);
              
              // 4. ТРАНСЛИРУЕМ ПРОГРЕСС НА ФРОНТ
              io.to('settings').emit('db_normalization:progress', { current: processedCount, total: totalItems });

              // Небольшая пауза для обхода лимитов API
              await new Promise(r => setTimeout(r, 1000));

            } catch (err) {
              console.error('❌ Ошибка батча:', err.message);
              await new Promise(r => setTimeout(r, 5000));
            }
          }
          
          console.log('🎉 [Background] Очистка завершена!');
          io.to('settings').emit('db_normalization:done', { total: processedCount });

        } catch (configErr) {
          console.error('❌ Ошибка инициализации ИИ:', configErr);
          io.to('settings').emit('db_normalization:error', { message: 'Сбой настроек ИИ: ' + configErr.message });
        }
      })().catch(e => console.error('BG Error:', e));

    } catch (e) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  },

  /* Приватный метод для скачивания HTML с учетом кодировки */
  async _fetchHtml(url) {
    const response = await axios.get(url, {
      responseType: 'arraybuffer', // 🔥 ВАЖНО: Качаем сырые байты
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      }
    });

    const html = iconv.decode(response.data, 'win1251'); 
    return html;
  },
};
