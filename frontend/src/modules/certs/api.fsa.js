import api from '../api/axios';

const FSA_URL = '/fsa';
const CERTS_URL = '/certificates';

export const fsaApi = {

  // --- Функции для работы с ФСА (через прокси) ---
  // Поиск
  searchFsa: async (searchNumber) => {
    const { data } = await api.post(`${FSA_URL}/search`, 
      { searchNumber }, 
      { toMoscow: true }
    );
    return data;
  },

  searchByNumber: async (cleanNumber) => {
    const { data } = await api.get(`${CERTS_URL}/search`, { 
      params: { number: cleanNumber },
    });
    return data;
  },

  // Обработка
  processFsa: async (id, isDeclaration) => {
    const { data } = await api.get(`${FSA_URL}/process/${id}`, {
      params: { isDeclaration },
      toMoscow: true
    });
    return data;
  },
  
  // Скачивание
  downloadDoc: async (id, isDeclaration, number) => {
    try {
      const response = await api.get(`${FSA_URL}/download/${id}`, {
        params: { isDeclaration },
        toMoscow: true,
        responseType: 'blob' // Говорим браузеру: "Жди бинарные данные"
      });

      // Конвертируем полученный Blob в URL
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const fileUrl = window.URL.createObjectURL(blob);
      
      const link = document.createElement('a');
      link.href = fileUrl;
      link.setAttribute('download', `${number.replace(/\//g, '_')}.pdf`);
      
      document.body.appendChild(link);
      link.click();
      
      // Очистка памяти
      link.remove();
      window.URL.revokeObjectURL(fileUrl);
    } catch (e) {
      console.error('Ошибка при сохранении PDF:', e);
    }
  },

  // Скачивание всех документов в заявке
  downloadAllDocs: async (id, applicationName) => {
    try {
      const response = await api.post(`${CERTS_URL}/download`, 
        { id }, 
        {
          //toMoscow: true, // Перенесено в config (если это флаг для вашего интерсептора)
          responseType: 'blob', // Говорим браузеру ждать бинарные данные (архив)
          timeout: 300000 // Увеличиваем таймаут до 5 минут для тяжелых выгрузок
        }
      );

      // 2. Очищаем название заявки от запрещенных для файловой системы символов
      const safeName = applicationName 
        ? applicationName.replace(/[/\\?%*:|"<>]/g, '_') 
        : `Заявка_${id}`;
      
      const fileName = `Документы_${safeName}.zip`;

      // 3. Создаем ссылку и инициируем скачивание
      const blob = new Blob([response.data], { type: 'application/zip' });
      const fileUrl = window.URL.createObjectURL(blob);
      
      const link = document.createElement('a');
      link.href = fileUrl;
      link.setAttribute('download', fileName);
      
      document.body.appendChild(link);
      link.click();
      
      // 4. Очищаем память
      link.remove();
      window.URL.revokeObjectURL(fileUrl);

      return true; // Возвращаем флаг успеха
    } catch (e) {
      console.error('Ошибка при скачивании всех документов:', e);
      throw e; // Прокидываем ошибку дальше, чтобы показать тост/уведомление в интерфейсе
    }
  },
  // --------------------------------------------------

  // Функция для отправки текста на анализ и получения структурированных данных
  analyzeGroup: async (payload) => {
    const response = await api.post('/ai/certs', payload);
    return response.data;
  },


  // --- Функции для работы с нашей БД сертификатов ---
  // Список сохраненных сертификатов
  fetchList: async (params) => {
    // params: { search, page, limit }
    const response = await api.get(`${CERTS_URL}`, { params });
    return response.data;
  },

  // Получить один из БД
  getOne: async (id) => {
    const response = await api.get(`${CERTS_URL}/${id}`);
    return response.data;
  },

  // Сохранить результат парсинга ФСА в локальную БД
  saveToDb: async (certData) => {
    const response = await api.post(`${CERTS_URL}/save`, certData);
    return response.data;
  },

  // Удалить из БД
  deleteFromDb: async (id) => {
    const response = await api.delete(`${CERTS_URL}/${id}`);
    return response.data;
  },

  // Массовое сохранение (если нужно сохранить пачку сразу)
  bulkSave: async (certificates) => {
    const response = await api.post(`${CERTS_URL}/bulk-save`, { certificates });
    return response.data;
  },

  // Поиск на Роспатенте
  searchRospatent: async (query) => {
    const response = await api.post(`${CERTS_URL}/rospatent/search`, { query });
    return response.data;
  },

  // Валидация на Роспатенте
  validateRospatent: async ({ trademarks, applicants }) => {
    const response = await api.post(`${CERTS_URL}/rospatent/validate`, { trademarks, applicants });
    return response.data;
  },

};
