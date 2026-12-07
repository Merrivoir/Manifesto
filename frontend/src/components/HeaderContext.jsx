/* eslint-disable react-refresh/only-export-components -- контекст-модуль: провайдер и хук useHeader в одном файле */
import { createContext, useState, useContext, useCallback, isValidElement } from 'react';

const HeaderContext = createContext();

export const HeaderProvider = ({ children }) => {
  // Храним все слоты в одном объекте стейта
  const [headerState, setHeaderState] = useState({
    title: '',
    subtitle: null,
    icon: null,
    stats: null,
    search: null,
    tools: null,
    actions: null, 
  });

  // Умная функция обновления: понимает и старый, и новый синтаксис
  const updateHeader = useCallback((payload, oldActions) => {
    setHeaderState((prev) => {
      // 1. СТАРЫЙ ФОРМАТ
      if (isValidElement(payload) || typeof payload === 'string' || oldActions !== undefined) {
        return {
          ...prev,
          title: payload,
          actions: oldActions || null,
          subtitle: null, icon: null, stats: null, search: null, tools: null 
        };
      } 
      
      // 2. НОВЫЙ ФОРМАТ
      if (payload && typeof payload === 'object') {
        return {
          title: payload.title || '',
          subtitle: payload.subtitle || null,
          icon: payload.icon || null,
          stats: payload.stats || null,
          search: payload.search || null,
          tools: payload.tools || null,
          actions: payload.actions || null,
        };
      }

      // 3. ОЧИСТКА
      return { title: '', subtitle: null, icon: null, stats: null, search: null, tools: null, actions: null };
    });
  }, []);

  return (
    // Передаем весь объект headerState вниз
    <HeaderContext.Provider value={{ headerState, updateHeader }}>
      {children}
    </HeaderContext.Provider>
  );
};

export const useHeader = () => useContext(HeaderContext);