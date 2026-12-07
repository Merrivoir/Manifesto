## Модуль `backend/src/modules/ai`

ИИ-модуль для обработки позиций заявки: **Vision + Embeddings + RAG + запись в БД + прогресс по WebSocket**.

Док охватывает текущее состояние кода (Express + Prisma + socket.io, поддержка Gemini/OpenAI-compatible/Anthropic, MinIO/локальные файлы).

---

## Оглавление

- [Коротко: что делает модуль](#коротко-что-делает-модуль)
- [Точки входа (HTTP API)](#точки-входа-http-api)
- [WebSocket события](#websocket-события)
- [Пайплайны обработки](#пайплайны-обработки)
- [Провайдеры и промпты](#провайдеры-и-промпты)
- [Конфигурация (env + userSettings)](#конфигурация-env--usersettings)
- [Хранение изображений (MinIO vs local)](#хранение-изображений-minio-vs-local)
- [База данных (что ожидается)](#база-данных-что-ожидается)
- [Примеры запросов (curl)](#примеры-запросов-curl)
- [Типовые сценарии](#типовые-сценарии)
- [Нюансы и известные риски](#нюансы-и-известные-риски)
- [Как расширять модуль](#как-расширять-модуль)

---

## Коротко: что делает модуль

Модуль обрабатывает `RequestItem` (позиции в заявке) и помогает:

- **подобрать код ТН ВЭД** и сформировать данные для Гр.31;
- **найти/привязать** эталонный товар из `ProductReference` (если есть уверенное совпадение);
- **ускорять повторные обработки** за счёт кэша изображений (`ai_caches`) и векторов;
- **показывать прогресс** на фронте через socket.io.

Ключевые режимы:

- **Batch**: обработка всех `NEW` позиций в заявке.
- **Single smart pipeline**: “умная” обработка одной позиции (Vision → кэш/вектора → RAG → транзакция), умеет **делить “сборные” позиции** на несколько.

---

## Точки входа (HTTP API)

Маршруты задаются в `ai.routes.js` (префикс `/api/ai`):

- `POST /api/ai/requests/:requestId/classify` — пакетно обработать все `NEW` позиции в заявке.
- `POST /api/ai/items/:itemId/classify` — обработать одну позицию “умным” пайплайном в фоне.
- `GET  /api/ai/itemai/:itemId` — отладочный запуск классификации одной позиции.

Все эндпоинты защищены `authMiddleware` и требуют `Authorization: Bearer <token>`.

### `POST /api/ai/requests/:requestId/classify`

**Назначение**

- ищет `requestItem` по `requestId` со статусом `NEW` и `isCombined=false`;
- ставит заявке `request.status = AI_PROCESSING`;
- публикует WebSocket-события старта/прогресса/завершения;
- запускает фоновую обработку через `RequestProcessor.processBatch(...)`.

**Body**

- `useMock?: boolean` — если `true`, использует мок-результаты (для теста прогресса/интерфейса).

**Response**

- `200 { success: true, message: string }` (ответ быстрый, обработка идёт в фоне).

### `POST /api/ai/items/:itemId/classify`

**Назначение**

Запускает “Smart Pipeline” в фоне:

- `UNIFIED_VISION_SPLIT` (Vision) → выделение 1..N товаров;
- кэш/векторизация (через `CacheService` + `vectorService`);
- RAG-поиск кандидатов в `tnved_embeddings`;
- классификация (текстовая модель) и запись в БД в транзакции;
- WebSocket-обновления (`item:updated` или `item:split`).

**Response**

- `200 { success: true, message: string }` (процесс в фоне).

### `GET /api/ai/itemai/:itemId`

**Назначение**

Отладочный вызов; возвращает `{ success: true }` после постановки обработки.

---

## WebSocket события

События уходят через `getIO()` (socket.io). По коду встречаются:

### Обработка заявки (batch)

- `ai:process_start`
  - в комнату детальной страницы: `request-<requestId>`
  - в комнату списка: `request-list`
  - payload для детальной: `{ total, inWork }`
  - payload для списка: `{ requestId, total, status: 'AI_PROCESSING' }`

- `ai:progress`
  - в `request-list`
  - payload: `{ requestId, current, total }`

- `ai:process_complete`
  - в `request-<requestId>` и `request-list`
  - payload (для списка): `{ requestId, status: 'AI_PROCESSED' }`

- `ai:error`
  - payload: `{ requestId, message }` (или без requestId для частных кейсов)

### Обновления позиций

- `item_updated`
  - в `request-<requestId>`
  - payload: `{ itemId, updatedFields, newHistoryEntry?, progress? }`

### Smart pipeline: одиночная позиция

- `item:updated`
  - в `workspace` и `request-<requestId>`
  - payload: обновлённый `requestItem`

- `item:split`
  - в `workspace` и `request-<requestId>`
  - payload: `{ parentId, updatedParent, newChildren }`

---

## Пайплайны обработки

### 1) Batch pipeline (`ai.request.processor.js`)

Цель: быстро и устойчиво прогнать пачку позиций с ограничением параллелизма.

1. Ставит позицию в `AI_PROCESSING` (если ещё не стоит) и пушит `item_updated`.
2. Получает результат:
   - мок: `_generateMockResult(item)`
   - реальный: `_generateRealAiResult(item, userId)` → `AiService.analyzeItem(item, userId)`
3. В транзакции:
   - (если есть `productId`) проверяет `ProductReference`;
   - пишет `requestItemHistory` с ключевыми полями (confidence, reasoning, missing_info и т.д.);
   - обновляет `requestItem`:
     - `status = AI_LINKED` если `productId` найден и подтверждён,
     - иначе `status = AI_PROCESSED`,
     - сохраняет “снапшот” полей (tnvedCode, productName, description31, manufacturer, …).
4. Считает прогресс по заявке и шлёт `ai:progress` в `request-list`.

### 2) RAG pipeline (`ai.service.js`)

Цель: собрать контекст (текст+фото), извлечь вектора, найти кандидатов и выбрать код ТН ВЭД.

1. **Подготовка контекста**: текст инвойса + пути фото.
2. **Vision для изображений** (через `CacheService.ensureImageRecord`):
   - если в кэше уже есть `visualDescription + embedding(1536)` — повторный вызов API не нужен;
   - иначе: Vision → `visual_description` → embeddings → запись в `ai_caches`.
3. **Выбор векторов для поиска**:
   - если есть вектора фото → поиск только по ним,
   - иначе → строится embedding по тексту инвойса.
4. **Поиск кандидатов**:
   - `tnved_embeddings` (OFFICIAL/HISTORY),
   - `ai_caches` с `productId IS NOT NULL` (VISUAL_MATCH).
5. **LLM выбирает код**: `provider.selectBestCode(prompt, context, images, candidates)`.

### 3) Smart unified split pipeline (`ai.controller.js::_processSingleItemPipeline`)

Цель: улучшить качество для “сборных” позиций и ускорить повторные случаи.

1. Vision `UNIFIED_VISION_SPLIT` возвращает `{ items: [...] }` с выделением 1..N под-товаров.
2. Для каждого под-товара:
   - проверка `ai_caches`: если фото уже связано с `productId`, под-товар “разрешён” сразу (RAG пропускается);
   - иначе embeddings берутся из кэша или генерируются, затем сохраняются в `ai_caches`.
3. Для нерешённых под-товаров: RAG поиск + LLM классификация.
4. Транзакция:
   - 1 элемент → обновление исходной позиции;
   - >1 элементов → обновление родителя + создание детей (распределение веса).
5. WebSocket: `item:updated` или `item:split`.

---

## Провайдеры и промпты

### Провайдеры

Единый провайдер `UniversalAiProvider` поддерживает:

- `gemini` (Google AI Studio via `@google/generative-ai`)
- `anthropic` (Claude via `@anthropic-ai/sdk`)
- `openai` и OpenAI-compatible (`deepseek`, `qwen`, `mistral`) через `openai` SDK и `baseURL`.

Методы (важные):

- `generateText(systemPrompt, userQuery, requireJson)`
- `analyzeImage(systemPrompt, textContext, imagePaths)`
- `selectBestCode(systemPrompt, textContext, imagePaths, candidates)`
- `getEmbedding(text)` (используется системным embedder’ом)
- `splitConsolidatedItem(systemPrompt, rawText)` (используется для текстового split, если потребуется)

### Промпты

Промпты лежат в `providers/default.prompts.js`.

Ключевые:

- `VISION` → `{ "visual_description": string }`
- `CLASSIFICATION` → `{ selection, analysis, attributes }`
- `UNIFIED_VISION_SPLIT` → `{ "items": [ { productName, originalName, photos, visual_description } ] }`
- `NORMALIZATION` / `HUMANIZATION` — пакетная обработка справочников/истории.

---

## Конфигурация (env + userSettings)

### Переменные окружения

Минимально нужные:

- `DEFAULT_AI_MODEL` — модель по умолчанию (если у пользователя не задано в настройках)
- `AI_GATEWAY_URL` — опциональный шлюз/прокси для AI (включая Cloudflare AI Gateway)
- `OPENAI_API_KEY` — **обязателен для embeddings** (векторизация всегда должна быть консистентной)

Для провайдеров (fallback, если у пользователя нет ключей):

- `GEMINI_API_KEY`
- `OPENAI_API_KEY`
- `ANTHROPIC_API_KEY`
- `DEEPSEEK_API_KEY`
- `QWEN_API_KEY`
- `MISTRAL_API_KEY`

Для хранилища:

- `STORAGE_PROVIDER` = `minio` (если используете MinIO)
- `MINIO_BUCKET_NAME` (по умолчанию `czh-uploads`)

### Пользовательские настройки (`userSettings`)

`getAiConfig(userId, step)` подбирает:

- модель: `modelVision`, `modelNormalization`, `modelClassification`, …
- промпт: `promptVision`, `promptNormalization`, `promptClassification`, `promptUnifiedVision`, `promptHumanizer`
- ключи: `apiKeys` (объект вида `{ openai, gemini, anthropic, ... }`)
- `gatewayURL` (если задан, перекрывает env `AI_GATEWAY_URL`)

---

## Хранение изображений (MinIO vs local)

Изображения читаются двумя местами:

- `CacheService` (для pHash)
- `UniversalAiProvider` (для отправки в Vision API)

Правило выбора:

- если `STORAGE_PROVIDER=minio` и путь содержит `/<MINIO_BUCKET_NAME>/...` → читаем из MinIO
- иначе → читаем с диска (и пробуем fallback в `uploads/<basename>`)

---

## База данных (что ожидается)

По коду используются:

- `ai_caches` (Prisma `AiCache` + raw SQL)
  - `imageHash` (pHash) — уникальный ключ
  - `visualDescription` — текст из Vision
  - `embedding` — `vector(1536)`
  - `productId` — связь с `ProductReference` (если картинка подтверждена человеком)
  - `sourceItemId` — откуда впервые встретили
  - `metadata` — статус/провайдер/сырой ответ и т.п.

- `tnved_embeddings`
  - `embedding` — `vector(1536)`
  - `code`, `description`, `source` (`OFFICIAL`, `HISTORY`, ...)
  - `productReferenceId` (если есть связь с эталонным товаром)

- `ProductReference` — эталонные товары (используется для `AI_LINKED` и снапшотов)
- `requestItem`, `requestItemHistory`, `request` — основная бизнес-логика заявок/позиций

---

## Примеры запросов (curl)

Ниже `BASE_URL` — ваш backend (например, `http://localhost:5000`).

### 1) Batch: обработать всю заявку

```bash
curl -X POST "$BASE_URL/api/ai/requests/123/classify" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"useMock\": false}"
```

### 2) Batch (mock): прогон без реальных запросов к AI

```bash
curl -X POST "$BASE_URL/api/ai/requests/123/classify" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"useMock\": true}"
```

### 3) Одна позиция “умным” пайплайном

```bash
curl -X POST "$BASE_URL/api/ai/items/456/classify" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{}"
```

### 4) Отладочный запуск одной позиции

```bash
curl "$BASE_URL/api/ai/itemai/456" \
  -H "Authorization: Bearer $TOKEN"
```

---

## Типовые сценарии

### Сценарий A: фото уже встречалось и подтверждено

Если картинка ранее была привязана к `ProductReference` (в `ai_caches.productId`), smart pipeline:

- мгновенно “узнаёт” товар,
- подставляет снапшот полей (tnvedCode/productName/description31),
- пропускает RAG для этого под-товара.

### Сценарий B: фото новое

- Vision возвращает `visual_description` (строго по шаблону),
- текст векторизуется (embeddings 1536),
- вектор сохраняется в `ai_caches`,
- дальше работает RAG и выбор кода.

### Сценарий C: позиция “сборная”

Vision `UNIFIED_VISION_SPLIT` возвращает несколько товаров → в БД создаются дочерние позиции (дети), а родитель обновляется, фронт получает `item:split`.

---

## Нюансы и известные риски

1) **Сигнатура batch обработки**

В `ai.request.processor.js` сигнатура:

- `processBatch(items, userId, useMock = false)`

Убедитесь, что вызов передаёт `userId` вторым аргументом, а `useMock` — третьим (иначе `useMock` случайно станет `userId`).

2) **Embeddings всегда системные**

`VectorService` использует `AiFactory.createSystemEmbedding()` и требует `OPENAI_API_KEY`. Это сделано специально: база векторов должна быть консистентна (одна модель embeddings).

3) **Reasoning-модели и изображения**

В `UniversalAiProvider` для OpenAI-совместимых “reasoning” моделей (o1/o3/o4/...) картинки могут не прикладываться (в коде есть ветка `if (!isReasoningModel && imagePaths.length)`).

---

## Как расширять модуль

Правило простое:

- **Provider (`BaseAiProvider`/`UniversalAiProvider`)** — чистые навыки “текст→текст”, “фото→json”, “список→выбор”. Никакой Prisma/БД.
- **Service/Controller/Processor** — оркестрация, подготовка данных, транзакции, статусы, история, websocket.

Шаги при добавлении новой задачи:

1. Добавить/расширить метод в `BaseAiProvider` (контракт).
2. Реализовать метод в `UniversalAiProvider` (промпт + вызов API + JSON-парсинг при необходимости).
3. Использовать в `AiService` (достать из БД → вызвать провайдер → сохранить результат).
