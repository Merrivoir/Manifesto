1. Таблица статусов позиции

Статус (DB), Русское название, Описание, Цвет (Mantine)
NEW, Новая,"Только что загружена, еще ничего не делали", gray
INACTIVE, Исключена, "Помечена как "не кодировать"", dimmed (серый текст)
AI_PROCESSING, В процессе обработки ИИ, "ИИ взял позицию в работу", light-blue (бледно-голубой)
AI_PROCESSED, Обработано ИИ, "ИИ предложил код, но человек еще не смотрел",cyan (голубой)
AI_LINKED, Обработано ИИ, "Привязано к известному товару", magenta
REVIEWED, Проверено,"Декларант посмотрел и считает, что код верный.", blue (синий)
DOUBTFUL, Сомнительно, "Декларант не уверен, требуется помощь менеджера.", orange (оранжевый)
VERIFIED, Готово, Менеджер утвердил позицию. Финальный статус, green (зеленый)
PROBLEM, Проблема, "Невозможно классифицировать (нет фото, непонятно что это, запрещено)", red (красный)


2. Схема рабочего процесса (Workflow)

  Загрузка: Позиция создается -> NEW.

  Предобработка: Человек отсеивает мусор -> INACTIVE.

  ИИ (Кнопка "Запустить анализ"):

    Берет NEW (и, возможно, REVIEWED если пересчитываем).
    Назначает коды.
    Меняет статус на AI_PROCESSED.

  Декларант (Работает со списком):

    Видит AI_PROCESSED (или NEW).
    Если согласен с кодом -> ставит REVIEWED.
    Если не знает код -> ставит DOUBTFUL (и, возможно, пишет коммент).

  Менеджер (Контроль):

    Фильтрует список по REVIEWED -> бегло просматривает, жмет "Утвердить" -> VERIFIED.
    Фильтрует по DOUBTFUL -> разбирается детально, правит код -> VERIFIED.
    Если товар непонятен -> PROBLEM.


3. Права доступа (Кто что может менять)

Роль: Декларант (WORKER)

  Видит: Позиции заявкок, которые ему назначили

  Может переводить В:

    INACTIVE (если видит мусор).
    REVIEWED (считает, что код ок).
    DOUBTFUL (нужна помощь).

  ЗАПРЕЩЕНО:

    Ставить статус VERIFIED (это ответственность менеджера).
    Ставить статус PROBLEM (это решение менеджера, что с этим делать).

Роль: Менеджер (MANAGER / ADMIN)

  Видит: Все позиции.
  
  Может переводить В:

    Любой статус (полный контроль).

    Главная задача: переводить REVIEWED и DOUBTFUL в VERIFIED.


Стандарт событий (Event Taxonomy)

Каждая запись в истории имеет type. От типа зависит, какие иконки и цвета мы покажем, и что будет лежать в payload.
1. AI_ANALYSIS (Работа ИИ)

    Когда: ИИ закончил анализ (успешно или с ошибкой).

    Actor: 'AI'

    Title: "Классификация завершена" / "Товар найден в базе"

    Payload:
    code JSON

    {
      "tnvedCode": "8481805990",
      "confidence": 0.95,
      "reasoning": "Латунный корпус...",
      "missingInfo": "Нет вольтажа",
      "regulatoryDocs": "ДС ТР ТС 010"
    }

2. STATUS_CHANGE (Смена статуса)

    Когда: Декларант нажал "Готово" / "Сомнение", Менеджер нажал "Подтвердить".

    Actor: 'WORKER' / 'MANAGER' / 'ADMIN'

    Title: "Статус изменен"

    Content: (Опционально) "Позиция передана на проверку"

    Payload:
    code JSON

    {
      "oldStatus": "NEW",
      "newStatus": "REVIEWED",
      "action": "confirm" // или 'reject', 'doubt'
    }

3. DATA_UPDATE (Ручное редактирование)

    Когда: Пользователь изменил поля (вес, код, описание) и нажал "Сохранить" (без смены статуса).

    Actor: 'WORKER' / 'MANAGER'

    Title: "Внесены изменения"

    Payload: (Список измененных полей для аудита)
    code JSON

    {
      "changes": {
        "weightPerPiece": { "old": 0.5, "new": 0.65 },
        "tnvedCode": { "old": "0000", "new": "8481" }
      }
    }

4. COMMENT (Комментарий)

    Когда: Пользователь написал текст в чат.

    Title: "Комментарий"

    Content: Текст комментария.

    Payload: null

5. LINK_CHANGE (Связь с базой)

    Когда: Привязан/Отвязан товар вручную (кнопка "Взять из базы").

    Title: "Связь с товаром обновлена"

    Payload:
    code JSON

    {
      "productId": 123,
      "productName": "Кран шаровой"
    }

    
  ## Описание событий
  const getEventConfig = (entry) => {
    const type = entry.type || 'UNKNOWN';
    
    switch (type) {
      case 'AI_ANALYSIS':
        return { color: 'violet', icon: <IconSparkles size={16} />, title: entry.title || 'Анализ ИИ' };
      
      case 'STATUS_CHANGE':
        const isPositive = ['READY', 'VERIFIED', 'REVIEWED'].includes(entry.payload?.newStatus);
        const isNegative = ['PROBLEM', 'DOUBTFUL'].includes(entry.payload?.newStatus);
        const color = isPositive ? 'green' : (isNegative ? 'red' : 'blue');
        return { color, icon: <IconGitCommit size={16} />, title: 'Смена статуса' };

      case 'DATA_UPDATE':
        return { color: 'blue', icon: <IconEdit size={16} />, title: 'Редактирование' };

      case 'COMMENT':
        return { color: 'gray', icon: <IconMessageCircle size={16} />, title: 'Комментарий' };

      default:
        return { color: 'gray', icon: <IconInfoCircle size={16} />, title: 'Событие' };
    }
  };