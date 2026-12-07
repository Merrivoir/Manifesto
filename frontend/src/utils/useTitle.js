import { useEffect } from 'react';

/**
 * Кастомный хук для динамической смены заголовка вкладки браузера
 * @param {string} title - Новый заголовок для страницы
 */
export function useTitle(title) {
  useEffect(() => {
    // Сохраняем текущий заголовок, который был до перехода на эту страницу
    const prevTitle = document.title;
    
    // Устанавливаем новый заголовок
    document.title = title;
    
    // Функция очистки (вызовется, когда пользователь уйдет со страницы).
    // Она вернет старый заголовок назад.
    return () => {
      document.title = prevTitle;
    };
  }, [title]); // Хук сработает заново, если текст title изменится
}