import api from '../api/axios';

const BASE_URL = '/users'; 
const SETTINGS_URL = '/settings';

export const usersApi = {

  // === УПРАВЛЕНИЕ ПОЛЬЗОВАТЕЛЯМИ ДЛЯ АДМИНА ==
  // 1. Получить список всех пользователей (с пагинацией или фильтрами, если нужно)
  getAll: async (params = {}) => {
    // params может содержать { page: 1, limit: 10, search: 'Ivan' }
    const { data } = await api.get(BASE_URL, { params });
    return data;
  },

  // 2. Получить одного пользователя по ID
  getOne: async (userId) => {
    const { data } = await api.get(`${BASE_URL}/${userId}`);
    return data;
  },

  // 3. Создать нового пользователя (регистрация админом)
  create: async (userData) => {
    const { data } = await api.post(BASE_URL, userData);
    return data;
  },

  // 4. Обновить данные пользователя (Имя, Роль, Email и т.д.)
  update: async (userId, userData) => {
    const { data } = await api.patch(`${BASE_URL}/${userId}`, userData);
    return data;
  },

  // 5. Удалить пользователя
  delete: async (userId) => {
    return api.delete(`${BASE_URL}/${userId}`);
  },

  // === ОБНОВЛЕНИЕ ПРОФИЛЯ ДЛЯ ПОЛЬЗОВАТЕЛЯ ===
  updateProfile: async (data, avatarFile) => {
    const formData = new FormData();

    // 1. Добавляем текстовые поля (Имя, Фамилия, Green API конфиги)
    Object.keys(data).forEach(key => {
      // Добавляем только если значение существует (не null и не undefined)
      if (data[key] !== null && data[key] !== undefined) {
        formData.append(key, data[key]);
      }
    });

    // 2. Добавляем аватар, если он был передан
    if (avatarFile) {
      formData.append('avatar', avatarFile);
    }

    // 3. Отправляем (путь /users/profile)
    const response = await api.put(`${BASE_URL}/profile`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    
    return response.data; // Возвращаем чистые данные (обновленного юзера)
  },

  // === АУТЕНТИФИКАЦИЯ ПО ТЕЛЕФОНУ ===
  // Отправка кода на телефон
  sendAuthCode: async (phone) => {
    // Используем '/auth/send-code', игнорируя BASE_URL
    const { data } = await api.post('/auth/send-code', { phone });
    return data;
  },

  // Проверка кода
  verifyAuthCode: async (phone, code) => {
    const { data } = await api.post('/auth/verify-code', { phone, code });
    return data;
  },

  // Проверка текущей сессии (получение данных о себе по токену)
  getMe: async () => {
    // Если токен есть в заголовках axios, сервер вернет юзера
    const { data } = await api.get('/auth/me');
    return data;
  },

  getSettings: async () => {
    const { data } = await api.get(`${SETTINGS_URL}`);
    return data;
  },

  // 2. Сохранить или обновить настройки
  saveSettings: async (settingsData) => {
    const { data } = await api.post(`${SETTINGS_URL}`, settingsData);
    return data;
  },

  // 3. Быстрая проверка валидности API ключей (Пинг)
  verifyKeys: async (keys) => {
    // Ожидает объект вида { openaiApiKey: '...', geminiApiKey: '...' }
    const { data } = await api.post(`${SETTINGS_URL}/aicheck`, keys);
    return data;
  }
};