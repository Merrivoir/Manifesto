// src/modules/requests/api.requests.js
import api from '../api/axios';
const REQUESTS_URL = '/requests';
const ITEMS_URL = '/items';
const AI_URL = '/ai';

export const requestsApi = {

  // ==========================================
  // 1. УПРАВЛЕНИЕ ЗАЯВКОЙ (Контейнер)
  // ==========================================

  // Список заявок (Dashboard)
  // params: { page, status, clientId, workerId }
  getAll: async (params) => {
    const { data } = await api.get(REQUESTS_URL, { params });
    return data; 
  },

  // Детали одной заявки (включает items для просмотра)
  getById: async (id) => {
    const { data } = await api.get(`${REQUESTS_URL}/${id}`);
    return data;
  },

  // Создание заявки + Загрузка файла
  createEmpty: async (payload) => {
    // payload: { fileName: "Имя файла", status: "NEW", clientId: ... }
    const { data } = await api.post(REQUESTS_URL, payload);
    return data;
  },

  // ==========================================
  // 2. ЗАГРУЗКА ФАЙЛОВ И ОБНОВЛЕНИЕ ЗАЯВКИ
  // ==========================================

  uploadFileToRequest: async (requestId, file, onProgress) => {
    const formData = new FormData();
    formData.append('file', file); 
    

    const { data } = await api.post(`${REQUESTS_URL}/${requestId}/upload`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (progressEvent) => {
        if (onProgress && progressEvent.total) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(percent);
        }
      },
      timeout: 0
    });
    return data;
  },

  // Обновление данных заявки (Статус, Менеджер, Комментарий)
  update: async (id, data) => {
    const { data: response } = await api.put(`${REQUESTS_URL}/${id}`, data);
    return response;
  },

  // Удаление заявки (вместе с файлом и позициями)
  delete: async (id) => {
    return api.delete(`${REQUESTS_URL}/${id}`);
  },

  // Жесткое удаление заявки (вместе с файлом и позициями)
  hardDelete: async (id) => {
    return api.delete(`${REQUESTS_URL}/${id}/hard`);
  },

  // 🔥 Удаление заявки (вместе с файлом и позициями)
  reset: async () => {
    return api.delete(`${REQUESTS_URL}/reset`);
  },


  // ==========================================
  // 2. ИМПОРТ И EXCEL ЛОГИКА
  // ==========================================

  // Анализ файла: возвращает { headers, mapping, previewData, templateName }
  analyze: async (requestId) => {
    const { data } = await api.get(`${REQUESTS_URL}/${requestId}/analyze`);
    return data; 
  },

  // Финальный парсинг: применяет маппинг и создает товары в БД
  parse: async (requestId, payload) => {
    const { data } = await api.post(`${REQUESTS_URL}/${requestId}/parse`, payload);
    return data;
  },

  // Сверка инвойса: принимает новый файл, сравнивает с существующим и возвращает результат для фронта
  reconcile: async (requestId, payload) => {
    const { data } = await api.post(`${REQUESTS_URL}/${requestId}/reconcile`, payload);
    return data;
  },

  // Скачивание результата (обработанный Excel)
  download: async (requestId, fileName = 'download.xlsx') => {
    const response = await api.get(`${REQUESTS_URL}/${requestId}/download`, {
      responseType: 'blob',
      timeout: 0,
    });
    
    // 1. Пытаемся достать имя из заголовков
    const disposition = response.headers['content-disposition'];
    let serverFileName = null;

    if (disposition) {
      // Ищем имя в формате RFC 5987 (filename*=UTF-8''...) - это приоритет для кириллицы/иероглифов
      const utf8Match = /filename\*=UTF-8''([^;]*)/i.exec(disposition);
      
      if (utf8Match && utf8Match[1]) {
        serverFileName = decodeURIComponent(utf8Match[1]);
      } else {
        const filenameMatch = /filename="?([^"]+)"?/i.exec(disposition);
        if (filenameMatch && filenameMatch[1]) {
          serverFileName = filenameMatch[1];
        }
      }
    }

    // 2. Определяем итоговое имя: 
    // Если сервер прислал имя - берем его. Если нет - берем дефолтное из аргументов.
    const finalName = serverFileName || fileName;

    // 3. Создаем ссылку и качаем
    const url = window.URL.createObjectURL(new Blob([response.data]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', finalName); // <--- Используем вычисленное имя
    document.body.appendChild(link);
    link.click();
    
    // Чистим за собой
    link.remove();
    window.URL.revokeObjectURL(url);
  },


  // ==========================================
  // 3. РАБОТА С ТОВАРАМИ (В контексте заявки)
  // ==========================================

 // Получить список задач для исполнителя
  getMyTasks: async ({ viewMode }) => { // Добавили фигурные скобки здесь
    const { data } = await api.get(`${ITEMS_URL}/my`, {
      params: { viewMode } 
    });
    return data; 
  },

  // Получить список товаров (если нужно обновить таблицу отдельно от заявки)
  getItems: async (requestId) => {
    const { data } = await api.get(`${REQUESTS_URL}/${requestId}/items`);
    return data; 
  },

  // Массовое сохранение (для кнопки "Сохранить изменения" в таблице)
  // items: массив объектов с rowNumber, invoiceName, weight...
  saveAllItems: async (requestId, items) => {
    const { data } = await api.post(`${REQUESTS_URL}/${requestId}/items`, { items });
    return data;
  },


  // ==========================================
  // 4.АТОМАРНЫЕ ОПЕРАЦИИ (Конкретная строка)
  // Используем ITEMS_URL ('/items')
  // ==========================================

  // Сплиттинг: разделить строку на несколько
  // newItems: [{ quantity: 5, weight: 10 }, { quantity: 5, weight: 10 }]
  splitItem: async (itemId, newItems) => {
    const { data } = await api.post(`${ITEMS_URL}/${itemId}/split`, newItems);
    return data;
  },

  aiSplitItem: async (itemId) => {
    const { data } = await api.post(`${ITEMS_URL}/${itemId}/ai-split`);
    return data;
  },

  // Слияние позиций
  mergeItems: async (ids) => {
    const { data } = await api.post(`${ITEMS_URL}/merge`, { ids });
    return data;
  },

  // Исправить опечатку в конкретной позиции (PATCH)
  updateItem: async (itemId, fields) => {
    const { data } = await api.patch(`${ITEMS_URL}/${itemId}`, fields);
    return data;
  },

  addComment: async (itemId, text) => {
    const { data } = await api.post(`${ITEMS_URL}/${itemId}/comment`,  { text });
    return data;
  },

  // Удалить конкретную строку (мусор)
  deleteItem: async (itemId) => {
    return api.delete(`${ITEMS_URL}/${itemId}`);
  },

  // Загрузить фото к товару
  uploadItemPhoto: async (itemId, file) => {
    const formData = new FormData();
    formData.append('photo', file); // Имя поля должно совпадать с multer на бэке
    return api.post(`${ITEMS_URL}/${itemId}/photos`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
  },

  // Удалить фото товара (предполагаем, что передаем URL или ID)
  deleteItemPhoto: async (itemId, photoUrlOrId) => {
    return api.post(`${ITEMS_URL}/${itemId}/photos/delete`, { photoUrl: photoUrlOrId });
  },

  // Обработка ИИ для конкретного товара
  classifyItem: async (itemId) => {
    return api.post(`${AI_URL}/items/${itemId}/classify`);
  },

  // Обработка ИИ для всей заявки
  classifyRequest: async (id, options = {}) => {
    // Передаем { useMock: true/false } в теле запроса
    return api.post(`${AI_URL}/requests/${id}/classify`, { 
      useMock: options.useMock 
    });
  },

  analyzeMeasures: async (payload) => {
    return api.post(`${AI_URL}/items/${payload.itemId}/gen31`, payload);
  }
};
