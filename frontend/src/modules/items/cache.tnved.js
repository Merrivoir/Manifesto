// src/utils/tnvedCache.js

const STORAGE_KEY = 'tnved_codes_db_v1';

/**
 * Получить данные из кэша по коду
 */
export const getCachedTnved = (tnvedCode) => {
  try {
    const db = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    // Можно добавить проверку времени (если нужно хранить только сутки), 
    // но пока храним вечно.
    return db[tnvedCode] || null;
  } catch (e) {
    console.error('Error reading TNVED cache', e);
    return null;
  }
};

/**
 * Сохранить данные в кэш
 */
export const saveCachedTnved = (tnvedCode, data) => {
  try {
    const db = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    
    // Сохраняем новые данные
    db[tnvedCode] = data;
    
    // Пишем обратно
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch (e) {
    // Такое бывает, если LocalStorage переполнен (обычно лимит 5MB)
    console.error('Error saving to TNVED cache (Storage full?)', e);
  }
};