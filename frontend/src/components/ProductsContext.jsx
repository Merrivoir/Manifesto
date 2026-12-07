// frontend/src/modules/products/ProductsContext.jsx
/* eslint-disable react-refresh/only-export-components -- контекст-модуль: провайдер и хуки в одном файле */

import { createContext, useContext, useState, useEffect } from 'react';
import { notifications } from '@mantine/notifications';
import { productApi } from '../modules/database/api'; // Ваш API файл

const ProductsContext = createContext(null);

export const ProductsProvider = ({ children }) => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false); // Флаг, чтобы не грузить дважды

  // 1. Функция загрузки
  const loadProducts = async (force = false) => {
    // Если уже загружено и мы не требуем принудительного обновления - выходим
    if (isLoaded && !force) return;

    setLoading(true);
    try {
      const data = await productApi.getAll(); 
      
      setItems(data);
      setIsLoaded(true);
    } catch (e) {
      console.error("Failed to load products", e);
      notifications.show({ title: 'Ошибка', message: 'Не удалось загрузить базу товаров', color: 'red' });
    } finally {
      setLoading(false);
    }
  };

  // 2. Автозагрузка при монтировании (один раз на сессию)
  useEffect(() => {
    loadProducts();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- loadProducts пересоздаётся каждый рендер; иначе эффект зациклится
  }, []);

  // 3. Оптимистичное обновление (добавить/изменить товар без перезагрузки)
  const updateLocalProduct = (product) => {
    setItems(prev => {
      const index = prev.findIndex(p => p.id === product.id);
      if (index >= 0) {
        const newArr = [...prev];
        newArr[index] = product;
        return newArr;
      }
      return [product, ...prev];
    });
  };

  return (
    <ProductsContext.Provider value={{ items, loading, loadProducts, updateLocalProduct }}>
      {children}
    </ProductsContext.Provider>
  );
};

export const useProducts = () => useContext(ProductsContext);