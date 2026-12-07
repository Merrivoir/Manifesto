const axios = require('axios');
const fs = require('fs');
const path = require('path');

// Базовые настройки
const API_URL = 'https://api.tnved.info/api/Tree/GetChildNodes';
const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'application/json'
};

// Задержка, чтобы не забанили (300 мс)
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Глобальное хранилище результатов
const allLeafNodes = [];

/**
 * Рекурсивная функция обхода дерева
 * @param {number} parentId - ID узла, который разворачиваем
 * @param {string} parentName - Накопленное описание от родителей
 */
async function processNode(parentId, parentName = '') {
    try {
        // Делаем запрос (если parentId есть, добавляем его в параметры)
        const params = parentId ? { parentId } : {}; 
        const response = await axios.get(API_URL, { params, headers: HEADERS });
        
        const children = response.data.children || response.data.entries;

        if (!children || children.length === 0) return;

        for (const item of children) {
            // Очищаем имя от лишних пробелов
            const currentName = item.treeName.trim();
            
            // Формируем полное описание: "Родитель, Ребенок"
            // (Пропускаем склейку, если это корневой раздел I, II..., чтобы не мусорить римскими цифрами)
            let fullName = parentName;
            if (item.code.match(/^[IVX]+$/)) {
                // Если это Раздел I, II... то просто берем его имя как базу, но не пишем код раздела
                // Хотя лучше вообще описание разделов не тащить в товар, а начинать с 2 знаков.
                // Но для надежности оставим пока так.
                fullName = ""; 
            } else {
                fullName = parentName ? `${parentName}, ${currentName}` : currentName;
            }

            // Логика: Если это конечный код (обычно 10 знаков или флаг is10)
            if (item.is10 === true || item.code.length === 10) {
                
                const record = {
                    code: item.code,
                    fullDescription: fullName, // Склеенное "Лошади живые, Прочие, Убойные"
                    cleanName: currentName,    // Просто "Убойные"
                    parentId: item.parent
                };

                allLeafNodes.push(record);
                
                // Визуальный лог раз в 100 записей
                if (allLeafNodes.length % 100 === 0) {
                    console.log(`✅ Найдено товаров: ${allLeafNodes.length} (Последний: ${item.code})`);
                }

            } else {
                // Если это папка - ныряем глубже
                // await sleep(100); // Маленькая пауза перед запросом
                await processNode(item.id, fullName);
            }
        }

    } catch (e) {
        console.error(`❌ Ошибка при запросе ID ${parentId}:`, e.message);
        // Можно добавить ретрай (повтор), если нужно
    }
}

async function main() {
    console.log('🕷 Запускаем паука по API ТН ВЭД...');
    console.time('Scraping');

    // 1. Сначала запрашиваем корень (без parentId или с parentId=0)
    // В твоем JSON выше корневые элементы имели parent: 0.
    // Если API при пустом запросе отдает корень - отлично.
    // Если нет - придется вставить массив "entries" из твоего сообщения вручную.
    
    // Попробуем запросить корень (обычно это работает)
    await processNode(null); 

    console.timeEnd('Scraping');
    console.log(`🏁 Готово! Всего собрано: ${allLeafNodes.length} записей.`);

    // Сохраняем результат
    const outputPath = path.resolve(__dirname, 'tnved_full_dump.json');
    fs.writeFileSync(outputPath, JSON.stringify(allLeafNodes, null, 2));
    console.log(`💾 Файл сохранен: ${outputPath}`);
}

main();