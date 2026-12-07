export const getAvatarUrl = (url) => {
  if (!url) return null;

  // Если это внешняя ссылка (Google) или base64 — не трогаем
  if (url.startsWith('http') || url.startsWith('data:')) return url;

  // Логика замены:
  // 1. Убираем "_orig.jpg" или просто расширение ".jpg"
  let cleanPath = url.replace(/_orig\.[^.]+$/, ''); 
  cleanPath = cleanPath.replace(/\.[^.]+$/, ''); 

  // 2. Добавляем суффикс миниатюры
  return `${cleanPath}_thumb.webp`;
};