import api from '../api/axios';

const BASE_URL = '/reference-data';

export const productApi = {
  // Получить всё (для справочника)
  getAll: async () => {
    const { data } = await api.get(`${BASE_URL}?limit=0`);
    return Array.isArray(data) ? data : (data.items || []);
  },

  // Импорт (для справочника)
  importExcel: async (file) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post(`${BASE_URL}/import`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
  },

  importVectors: async (file) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post(`${BASE_URL}/tnved`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 600000 // 5 минут (или настройте на бэке)
    });
  },

  // Создать/Обновить (для справочника)
  save: async (data, id = null) => {
    if (id) {
      return api.put(`${BASE_URL}/${id}`, data);
    }
    return api.post(BASE_URL, data);
  },

  // Удалить
  delete: async (id) => {
    return api.delete(`${BASE_URL}/${id}`);
  },
  
  // 🔥 ПОИСК (Это пригодится при создании Заявки!)
  search: async (query) => {
    return api.post(`${BASE_URL}/search`, { query });
  },

  getAddCodes: async (tnvedCode) => {
    const { data } = await api.get(`${BASE_URL}/belarus/${tnvedCode}`);
    return data;
  },

  // Внутри объекта API
  getDatabaseStats: async () => {
    const { data } = await api.get(`${BASE_URL}/stats`); // Укажи свой путь
    return data.data; // Возвращаем сам объект data
  },

  normalizeHistory: async () => {
    const { data } = await api.post(`${BASE_URL}/cleanup`);
    return data;
  },

  vectorizeHistory: async () => {
    const { data } = await api.post(`${BASE_URL}/tnved/history`);
    return data;
  }
};
