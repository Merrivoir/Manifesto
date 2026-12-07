import axios from 'axios';

// Базовые адреса серверов
const ALMATY_URL = '/api/v1';
const MOSCOW_URL = 'https://swg.262.kz/api'; // Укажи реальный адрес

const api = axios.create({
  baseURL: ALMATY_URL, 
  timeout: 300000, 
});

// --- ИНТЕРЦЕПТОР ЗАПРОСА ---
api.interceptors.request.use((config) => {
  // 1. Сначала проверяем, нужно ли сменить адрес на Москву
  if (config.toMoscow) {
    config.baseURL = MOSCOW_URL;
    
    // 2. ФИНТ УШАМИ: Удаляем авторизацию для этого запроса
    // Чтобы Московский бэк не пытался расшифровать Алматинский токен
    delete config.headers.Authorization; 
  } else {
    // Для обычных запросов в Алмату подставляем токен как обычно
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  
  return config;
});

// 2. ИНТЕРЦЕПТОР ОТВЕТА (без изменений)
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

export default api;
