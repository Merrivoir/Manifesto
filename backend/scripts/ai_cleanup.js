const { PrismaClient } = require('@prisma/client');
const OpenAI = require('openai');
const path = require('path');
// Подключаем .env. __dirname помогает найти путь относительно папки scripts
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });


  const POSTGRES_USER = process.env.POSTGRES_USER;
  const POSTGRES_PASSWORD = process.env.POSTGRES_PASSWORD;
  const POSTGRES_DB = process.env.POSTGRES_DB
  const DATABASE_URL=`postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}`
  // 👇 ИЗМЕНИТЕ ИНИЦИАЛИЗАЦИЮ PRISMA ВОТ ТАК:
  const prisma = new PrismaClient({
    datasources: {
      db: {
        url: DATABASE_URL,
      },
    },
  });

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const BATCH_SIZE = 15;

const SYSTEM_PROMPT = `
Ты профессиональный редактор данных для векторного поиска.
Твоя задача: Вычленить СУТЬ товара из грязного описания.

ВХОД: Смесь наименования и технического описания (гр. 31).
ВЫХОД: Чистое название товара + ключевые характеристики (материал, назначение).

ПРАВИЛА:
1. ИГНОРИРУЙ: Артикулы, модели, даты, названия заводов/брендов, номера контрактов.
2. ИГНОРИРУЙ: Слова "бывший в употреблении", "гражданского назначения", "не военный".
3. СТРУКТУРА: Существительное (что это?) + Характеристики (какой? для чего?).
4. Пример: "Части оборудования: стальной вал для насоса" (а не "Вал 123-А ОАО Завод").
5. Регистр: Первая буква заглавная, остальные строчные.
6. Если суть неясна — верни "SKIP".

ФОРМАТ ОТВЕТА:
ID <номер>: <текст>
`;

async function main() {
  console.log('🧹 Начинаем AI-чистку (Только Name + Gr.31)...');

  const total = await prisma.productReference.count({
    where: { cleanName: null, name: { not: null } }
  });
  console.log(`🎯 Цель: ${total} записей`);

  let processedCount = 0;

  while (true) {
    // 1. Берем пачку (ТОЛЬКО НУЖНЫЕ ПОЛЯ)
    const items = await prisma.productReference.findMany({
      where: { cleanName: null, name: { not: null } },
      take: BATCH_SIZE,
      select: { 
          id: true, 
          name: true, 
          description31: true 
      }
    });

    if (items.length === 0) break;

    // 2. Формируем промпт
    const promptLines = items.map(item => {
      // Склеиваем только Имя и Описание
      const rawText = `${item.name || ''} ${item.description31 || ''}`;
      // Берем побольше контекста (800 символов), чтобы не обрезать суть в 31 графе
      return `ID ${item.id}: ${rawText.slice(0, 800).replace(/\s+/g, ' ')}`;
    });

    try {
      // 3. Запрос к AI
      const response = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: promptLines.join('\n') }
        ],
        temperature: 0.1, // Строгость
      });

      const aiText = response.choices[0].message.content;
      
      // 4. Разбор ответа
      const responseMap = new Map();
      const lines = aiText.split('\n');
      
      for (const line of lines) {
          const match = line.match(/ID\s+(\d+):\s*(.*)/);
          if (match) {
              const id = parseInt(match[1]);
              let text = match[2].trim();
              if (text === 'SKIP') text = '';
              responseMap.set(id, text);
          }
      }

      // 5. Сохранение (с защитой от вечного цикла)
      const updates = [];
      for (const item of items) {
          let newVal = responseMap.get(item.id);
          
          // Fallback: Если ИИ ничего не вернул, берем начало Name, чтобы закрыть задачу
          if (newVal === undefined || newVal === null) {
              newVal = (item.name || '').substring(0, 50); 
          }

          updates.push(prisma.productReference.update({
              where: { id: item.id },
              data: { cleanName: newVal }
          }));
      }

      await prisma.$transaction(updates);
      
      processedCount += items.length;
      process.stdout.write(`\r✅ Обработано: ${processedCount} / ${total}`);

    } catch (e) {
      console.error(`\n❌ Ошибка: ${e.message}`);
      await new Promise(r => setTimeout(r, 2000));
    }
  }

  console.log('\n✨ Готово! История очищена.');
}

main()
  .catch(e => console.error(e))
  .finally(() => prisma.$disconnect());