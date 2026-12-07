/* eslint-disable react-refresh/only-export-components -- контекст-модуль: провайдер и хук useAuth в одном файле */
import { createContext, useContext, useState, useEffect } from 'react';
import { usersApi } from '../modules/auth/api.users';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const initAuth = async () => {
      const token = localStorage.getItem('token');
      
      // Если токена нет — мы точно гость
      if (!token) {
        setLoading(false);
        return;
      }

      // Если токен есть, пробуем восстановить юзера
      try {
        // 1. Оптимистичное восстановление из localStorage (чтобы интерфейс не мигал)
        const savedUser = localStorage.getItem('user');
        if (savedUser && savedUser !== 'undefined') {
           setUser(JSON.parse(savedUser));
        }

        // 2. ВАЖНО: Запрос на сервер для проверки актуальности токена
        const userData = await usersApi.getMe();
        
        // Если все ок — обновляем стейт и хранилище свежими данными
        setUser(userData);
        localStorage.setItem('user', JSON.stringify(userData));

      } catch (e) {
        console.error("Сессия истекла или невалидна:", e);
        logout();
      } finally {
        setLoading(false);
      }
    };

    initAuth();
  }, []);

  const login = (token, userData) => {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(userData));
    setUser(userData);
  };

  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
    // Опционально: перезагрузить страницу или сделать редирект
    // window.location.href = '/login'; 
  };

  const updateUser = (newUserData) => {
      // Аккуратно мержим старые данные с новыми
      const mergedUser = { ...user, ...newUserData };
      setUser(mergedUser);
      localStorage.setItem('user', JSON.stringify(mergedUser));
  };

  return (
    <AuthContext.Provider value={{ user, login, logout, updateUser, loading }}>
      {!loading && children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);