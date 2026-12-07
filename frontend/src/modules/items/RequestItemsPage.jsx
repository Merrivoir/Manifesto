// frontend/src/modules/requests/RequestItemsPage.jsx
import { useEffect, useMemo, useState, useCallback } from 'react';
import { useOutletContext } from 'react-router-dom';

import {
  Badge,
  Box,
  CloseButton,
  Group, LoadingOverlay,
  Button,
  ScrollArea, SegmentedControl,
  Stack,
  Switch,
  Tabs,
  Text,
  TextInput,
  Tooltip,
  Divider
} from '@mantine/core';

import {
  IconAlertCircle, IconBan, IconCheck, IconEye, IconFileText,
  IconLayersIntersect2, IconListNumbers, IconLock, IconSearch, IconChartPie
} from '@tabler/icons-react'; // Добавил иконку замка

import { useLocalStorage } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';

import { useAuth } from '../../components/AuthContext';
import { useHeader } from '../../components/HeaderContext';
import { requestsApi } from '../requests/api.requests';

import { ImagePreviewModal } from '../../components/ImagePreviewModal';
import { ProductSelectorModal } from '../../components/ProductSelectorModal';
import { useSocketRoom } from '../../utils/useSocketRoom';
import { CertificateSelectorModal } from './CertificateSelectorModal';
import { RequestItemWorkspace } from './RequestItemWorkspace';
import { WorkplaceSidebarItem } from './WorkplaceSidebarItem';
import { ExcelColumnFilter } from '../../components/ExcelFilter';
import { DraggableWindow } from '../../components/DraggableWindow';
import { useTitle } from '../../utils/useTitle';

export function RequestItemsPage() {
  const { updateHeader } = useHeader();
  const { user } = useAuth();
  const { socket } = useOutletContext();
  useTitle('Обработка позиций');
  
  // 1. Входим в комнату 'workspace' (сервер сразу пришлет текущие блокировки)
  useSocketRoom(socket, 'workspace');
  
  const userRole = user?.role;

  // --- State ---
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeItemId, setActiveItemId] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [locks, setLocks] = useState({});
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('todo'); // По умолчанию открываем "В работе"
  const [validationErrors, setValidationErrors] = useState({});
  const [ConfirmedWarnings, setConfirmedWarnings] = useState(false);
  
  // --- Modals State ---
  const [previewState, setPreviewState] = useState({ opened: false, images: [], startIndex: 0 });
  const [dbModalOpen, setDbModalOpen] = useState(false);
  const [dbInitialFilters, setDbInitialFilters] = useState({});
  const [importedProductData, setImportedProductData] = useState(null);
  const [highlightId, setHighlightId] = useState(null);
  const [activeModalType, setActiveModalType] = useState(null);
  const [selectedSearchNumber, setSelectedSearchNumber] = useState('');
  const [linkedCert, setLinkedCert] = useState(null);
  const [linkedCC, setLinkedCC] = useState(null); // Для сертификатов
  const [linkedDC, setLinkedDC] = useState(null); // Для деклараций

  const [autoNextItem, setAutoNextItem] = useLocalStorage({
    key: 'czh-auto-next-item', // Уникальный ключ для хранилища
    defaultValue: false,
  });

  const [viewMode, setViewMode] = useLocalStorage({
    key: 'czh-view-mode',
    defaultValue: 'all',
  });

  const [columnFilters, setColumnFilters] = useLocalStorage({
    key: 'my-tasks-table-filters', // Уникальный ключ для этой конкретной страницы
    defaultValue: {},
  });

  const [isStatsOpen, setIsStatsOpen] = useState(false);

  // 2. Функция-обработчик, которая обновляет этот стейт 
  // (именно её мы передаем в onFilter={handleColumnFilter} внутри ExcelColumnFilter)
  const handleColumnFilter = useCallback((fieldName, values) => {
    setColumnFilters(prev => {
      // Если фильтр сброшен (values === null), удаляем ключ из объекта
      if (!values) {
        const newState = { ...prev };
        delete newState[fieldName];
        return newState;
      }
      // Иначе обновляем массив выбранных значений для колонки
      return { ...prev, [fieldName]: values };
    });
  }, [setColumnFilters]);

  // ===========================================================================
  // 🔥 SOCKET: ПОДКЛЮЧЕНИЕ К КОМНАТАМ И СЛУШАТЕЛИ
  // ===========================================================================
  useEffect(() => {
    if (!socket) return;

    // A. Синхронизация блокировок
    const handleSyncLocks = (currentLocks) => {
       console.log('🔒 Locks synced:', currentLocks);
       setLocks(currentLocks);
    };

    // B. Блокировка / Разблокировка
    const handleTaskLocked = (data) => setLocks(prev => ({ ...prev, [data.itemId]: data }));
    const handleTaskUnlocked = ({ itemId }) => {
      setLocks(prev => {
        const next = { ...prev };
        delete next[itemId];
        return next;
      });
    };

    // C. Обновление данных
    const handleItemUpdated = ({ itemId, updatedFields, historyEntries = [] }) => {
      setItems(prevItems => prevItems.map(item => {
        if (item.id === itemId) {
          const currentHistory = item.historyLog || [];
          const updatedHistory = historyEntries.length > 0
            ? [...historyEntries].reverse().concat(currentHistory)
            : currentHistory;

          return { 
            ...item, 
            ...updatedFields, 
            historyLog: updatedHistory 
          };
        }
        return item;
      }));

      if (historyEntries.length > 0) {
        setHighlightId(historyEntries[0]?.id);
        setTimeout(() => setHighlightId(null), 5000);
      }
    };

    // D. Комментарии
    const handleCommentAdded = ({ itemId, comment }) => {
      setItems(prevItems => prevItems.map(item => {
          if (item.id === itemId) {
            const newHistory = [comment, ...(item.historyLog || [])];
            return { ...item, historyLog: newHistory };
          }
          return item;
      }));
      setHighlightId(comment.id);
      setTimeout(() => setHighlightId(null), 5000);
    };

    // E. Разделение позиции (Вынесли в константу для правильной отписки!)
    const handleItemSplit = (payload) => {
      const { parentId, updatedParent, newChildren } = payload;
      setItems(prevItems => {
        const filteredItems = prevItems.map(item => item.id === parentId ? updatedParent : item);
        const newItemsList = [...filteredItems, ...newChildren];
        
        return newItemsList.sort((a, b) => {
           if (a.requestId === b.requestId) return a.sortOrder - b.sortOrder;
           return 0; 
        });
      });
      
      notifications.show({
        title: 'Список обновлен', message: 'Кто-то из коллег разделил позицию', color: 'blue'
      });
    };

    // F. 🔥 НОВОЕ: Слияние позиций (Удаляем слитые, обновляем выжившую)
    const handleItemMerged = ({ targetId, updatedTarget, deletedIds }) => {
      setItems(prevItems => {
        // Выкидываем удаленные
        const withoutDeleted = prevItems.filter(item => !deletedIds.includes(item.id));
        // Обновляем выжившую (целевую)
        return withoutDeleted.map(item => item.id === targetId ? updatedTarget : item);
      });
      
      notifications.show({
        title: 'Список обновлен', message: 'Позиции были объединены', color: 'grape'
      });
    };

    // 2. Подписываемся на события
    socket.on('workspace:sync_locks', handleSyncLocks);
    socket.on('task:locked', handleTaskLocked);
    socket.on('task:unlocked', handleTaskUnlocked);
    socket.on('item:updated', handleItemUpdated);
    socket.on('item:comment_added', handleCommentAdded);
    socket.on('item:split', handleItemSplit);
    socket.on('item:merged', handleItemMerged); // Слушаем слияние

    // 3. Отписываемся при размонтировании
    return () => {
      socket.off('workspace:sync_locks', handleSyncLocks);
      socket.off('task:locked', handleTaskLocked);
      socket.off('task:unlocked', handleTaskUnlocked);
      socket.off('item:updated', handleItemUpdated);
      socket.off('item:comment_added', handleCommentAdded);
      socket.off('item:split', handleItemSplit); // Теперь отписка работает корректно
      socket.off('item:merged', handleItemMerged);
    };
  }, [socket]);

  // ===========================================================================
  // 🔥 AUTO-LOCK: БЛОКИРУЕМ ЗАДАЧУ ПРИ ВЫБОРЕ
  // ===========================================================================
  useEffect(() => {
     // Если нет сокета или ID, либо если мы выбрали позицию, но у нас нет данных юзера
     if (!socket || !activeItemId || !user?.firstName) return;

     socket.emit('task:lock', { 
        itemId: activeItemId,
        userInfo: { name: user.firstName }
     });

     return () => {
        socket.emit('task:unlock', { itemId: activeItemId });
     };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- user намеренно не в deps: смена аватарки не должна дёргать лок
  }, [activeItemId, socket]);

  // --- Load ---
  useEffect(() => {
    fetchMyTasks();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchMyTasks пересоздаётся каждый рендер; иначе эффект зациклится
  }, [viewMode]);

  // Получение позиций для обработки
  const fetchMyTasks = async () => {
    setLoading(true);
    try {
      const data = await requestsApi.getMyTasks({ 
        viewMode: viewMode
      }); 
      setItems(data);
    } catch (e) {
      notifications.show({ title: `Ошибка ${e.message}`, message: 'Не удалось загрузить задачи', color: 'red' });
    } finally {
      setLoading(false);
    }
  };
  
  // 🔥 Клик по элементу в списке
  const handleItemClick = (item) => {
     // Если это МОЙ активный элемент — ничего не делаем
     if (activeItemId === item.id) return;

     // Проверяем блокировку
     const lock = locks[item.id];
     if (lock && lock.userId !== user.id) {
        notifications.show({
          title: 'Занято',
          message: `Эту задачу редактирует ${lock.userInfo?.name || 'коллега'}`,
          color: 'orange',
          icon: <IconLock size={16} />
        });
        return;
     }

     setActiveItemId(item.id);
  };

  // Поля, которые форматируем в ВЕРХНИЙ РЕГИСТР
  const UPPERCASE_FIELDS = [
    'article', 
    'model', 
    'trademark', 
    'marking', 
    'manufacturer', 
    'ccNumber', 
    'dcNumber',
    'tnvedCode',
    'description31'
  ];

  // Поля, в которых должны остаться ТОЛЬКО ЦИФРЫ (без пробелов, букв и знаков)
  const ONLY_NUMBERS_FIELDS = [
    'tnvedCode'
  ];

  // 🔥 Действительно умный handleChange
  const handleChange = (fieldOrObject, value) => {
    if (!activeItem) return;
    const currentId = activeItem.id;

    // 1. Собираем сырые обновления в единый объект
    const rawUpdates = typeof fieldOrObject === 'object' ? fieldOrObject : { [fieldOrObject]: value };

    // 2. Последовательно обрабатываем каждое поле
    const updates = Object.keys(rawUpdates).reduce((acc, key) => {
      let val = rawUpdates[key];

      // Если значение не строка, нам нечего форматировать регэксами и методами строк
      if (typeof val !== 'string') {
        acc[key] = val;
        return acc;
      }

      // Шаг А: Если нужно оставить только цифры
      if (ONLY_NUMBERS_FIELDS.includes(key)) {
        val = val.replace(/\D/g, ''); // Удаляет всё, кроме 0-9
      }

      // Шаг Б: Если нужен верхний регистр
      /* if (UPPERCASE_FIELDS.includes(key)) {
        val = val.toUpperCase();
      } */

      // Записываем финальный результат в аккумулятор
      acc[key] = val;
      return acc;
    }, {});

    // 3. Сохраняем в черновики уже отформатированные данные
    setDrafts(prev => {
      const currentDraft = prev[currentId] || {};
      return {
        ...prev,
        [currentId]: { ...currentDraft, ...updates }
      };
    });

    // 4. Логика сброса ошибок (остается без изменений, работает с ключами из updates)
    setValidationErrors(prev => {
      const newErrors = { ...prev };
      const keysToCheck = Object.keys(updates);
      
      keysToCheck.forEach(k => delete newErrors[k]);

      if (keysToCheck.includes('additionalCode') || keysToCheck.includes('tnvedCode')) {
        setConfirmedWarnings(prevConf => ({ ...prevConf, [currentId]: false }));
      }

      return newErrors;
    });
  };

  // 🔥 1. ВЫЧИСЛЯЕМ АКТИВНУЮ ПОЗИЦИЮ (Слияние БД и Черновика)
  const rawItem = items.find(i => i.id === activeItemId);
  
  const activeItem = rawItem ? {
    ...rawItem,
    ...(drafts[activeItemId] || {}), // Накатываем черновик, если он есть
    isDirty: !!drafts[activeItemId]  // Флаг грязной формы вычисляем на лету!
  } : null;

  // ВАЖНО: Очищаем состояния при переключении между товарами
  useEffect(() => {
    setLinkedCert(null);
    setLinkedCC(null);
    setLinkedDC(null);
    setValidationErrors({});
    setConfirmedWarnings(false);
  }, [activeItem?.id]);


  // 🔥 2. ФУНКЦИЯ СБРОСА ЧЕРНОВИКА
  const handleResetDraft = () => {
    setDrafts(prev => {
      const newDrafts = { ...prev };
      delete newDrafts[activeItemId];
      return newDrafts;
    });
    
    // Очищаем ошибки при сбросе, чтобы красные рамки тоже пропали
    setValidationErrors({});
    
    notifications.show({ message: 'Изменения сброшены', color: 'gray' });
  };

  // Сохранение данных позиции
  const handleSaveItem = async (targetStatus, productData) => {
    const currentId = activeItem?.id;
    
    if (['REVIEWED', 'VERIFIED'].includes(targetStatus)) {
      const criticalErrors = {}; 
      const missingFields = [];

      // Проверяем ТН ВЭД
      if (!productData.tnvedCode || productData.tnvedCode.replace(/\s/g, '').length < 10) {
        criticalErrors.tnvedCode = 'Укажите 10 цифр';
        missingFields.push('Код ТН ВЭД');
      } else if (validationErrors.tnvedCode && validationErrors.tnvedCode.includes('базе')) {
        criticalErrors.tnvedCode = validationErrors.tnvedCode;
        missingFields.push(`Корректный код ТН ВЭД`);
      }
      
      // Проверяем Наименование
      if (!productData.productName?.trim()) {
        criticalErrors.productName = 'Обязательное поле';
        missingFields.push('Наименование (RU)');
      }

      // Проверяем Описание
      if (!productData.description31 || !productData.description31.trim()) {
        criticalErrors.description31 = 'Обязательное поле';
        missingFields.push('Описание (Гр. 31)');
      }

      // Проверяем Производителя
      if (!productData.manufacturer || !productData.manufacturer.trim()) {
        criticalErrors.manufacturer = 'Обязательное поле';
        missingFields.push('Производитель');
      }

      // 🔥 УЛУЧШЕНИЕ 1: Исправлен баг с дробным весом!
      // Если пользователь введет "1,5", обычный parseFloat вернет "1". 
      // Нужно обязательно менять запятую на точку перед парсингом.
      const rawWeight = String(productData.netWeightPerPiece || '');
      const weight = parseFloat(rawWeight.replace(',', '.'));
      
      if (isNaN(weight) || weight <= 0) {
        criticalErrors.netWeightPerPiece = 'Укажите вес > 0';
        missingFields.push('Вес 1 шт (Нетто)');
      }

      // Если есть ошибки — блокируем сохранение!
      if (Object.keys(criticalErrors).length > 0) {
        setValidationErrors(criticalErrors); 
        
        notifications.show({
          title: 'Остановка сохранения 🛑',
          message: `Для перевода в статус "${targetStatus}" заполните:\n• ${missingFields.join('\n• ')}`,
          color: 'red',
          autoClose: 7000,
        });
        
        return; 
      }

      // --- [Б] МЯГКАЯ ВАЛИДАЦИЯ ---
      /* const isFieldEmpty = !productData.additionalCode || productData.additionalCode.trim() === '';
      const isAlreadyConfirmed = ConfirmedWarnings[currentId];

      if (isFieldEmpty && !isAlreadyConfirmed) {
        setValidationErrors({ additionalCode: 'Рекомендуется выбрать код или подтвердить отсутствие' });
        setConfirmedWarnings(prev => ({ ...prev, [currentId]: true }));

        notifications.show({
          title: 'Доп. код не заполнен ⚠️',
          message: 'Поле "Доп. код (РБ)" осталось пустым. Если для этой позиции код не требуется — нажмите "Сохранить" еще раз.',
          color: 'yellow',
          autoClose: 6000,
        });

        return;
      } */
    }

    try {
      // 1. Формируем ID исполнителя
      const userIdPayload = userRole === 'WORKER' ? { workerId: user.id } : { managerId: user.id };

      // 2. 🔥 ОЧИСТКА ДАННЫХ (Sanitization)
      const sanitizedData = { ...productData };

      // А. Чистим числа (с поддержкой запятых)
      if ('netWeightPerPiece' in sanitizedData) {
        const strVal = String(sanitizedData.netWeightPerPiece || '').replace(',', '.');
        sanitizedData.netWeightPerPiece = strVal ? parseFloat(strVal) : null;
      }
      if ('productId' in sanitizedData) {
        sanitizedData.productId = sanitizedData.productId ? parseInt(sanitizedData.productId, 10) : null;
      }

      // Б. Чистим даты
      const dateFields = ['ccDateFrom', 'ccDateTo', 'dcDateFrom', 'dcDateTo'];
      dateFields.forEach(field => {
        if (!sanitizedData[field] || sanitizedData[field] === '') {
          sanitizedData[field] = null; 
        } else if (sanitizedData[field] instanceof Date) {
          sanitizedData[field] = sanitizedData[field].toISOString(); 
        }
      });

      // 🔥 УЛУЧШЕНИЕ 2: Применяем UPPERCASE перед отправкой
      UPPERCASE_FIELDS.forEach(field => {
        if (typeof sanitizedData[field] === 'string') {
          sanitizedData[field] = sanitizedData[field].toUpperCase();
        }
      });

      // 3. Собираем финальный payload
      const payload = {
        ...sanitizedData, 
        ...userIdPayload,
        status: targetStatus
      };

      // 4. Отправляем на сервер
      await requestsApi.updateItem(activeItem.id, payload);
      
      // === ЕСЛИ УСПЕШНО ===
      
      // Сбрасываем варнинги только после успешного сохранения
      setValidationErrors({});
      setConfirmedWarnings(prev => ({ ...prev, [currentId]: false }));

      // 🔥 УЛУЧШЕНИЕ 3: Безопасное удаление из объекта React State.
      // Использование оператора `delete` мутирует объект и иногда приводит к багам с рендером.
      // Деструктуризация (rest-оператор) — это React-way.
      setDrafts(prev => {
        // eslint-disable-next-line no-unused-vars -- ключ намеренно вырезаем из объекта через деструктуризацию
        const { [activeItem.id]: _, ...newDrafts } = prev;
        return newDrafts;
      });

      notifications.show({ message: `Статус: ${targetStatus}`, color: 'green' });

      // 🔥 ЛОГИКА ПЕРЕХОДА:
      if (targetStatus !== activeItem.status) {
        
        if (autoNextItem) {
          const needsWorkStatuses = ['NEW', 'AI_PROCESSED', 'AI_LINKED', 'REVIEWED', 'DOUBTFUL'];
          const currentIndex = items.findIndex(i => i.id === activeItem.id);
          
          let next = items.slice(currentIndex + 1).find(i => needsWorkStatuses.includes(i.status));
          
          if (!next) {
            next = items.slice(0, currentIndex).find(i => needsWorkStatuses.includes(i.status));
          }

          if (next) {
            setActiveItemId(next.id);
          } else {
            setActiveItemId(null);
            notifications.show({ 
              title: 'Блестяще! 🏆', 
              message: 'Больше нет позиций, требующих вашего внимания в этой заявке.', 
              color: 'teal',
              icon: <IconCheck size={18} />
            });
          }
        } else {
          setActiveItemId(null);
        }
      }
      
    } catch (error) {
      console.error("🔥 Ошибка сохранения:", error.response?.data || error.message);
      
      notifications.show({ 
        title: 'Ошибка сохранения', 
        message: error.response?.data?.error || error.response?.data?.message || 'Проверьте консоль сервера', 
        color: 'red' 
      });
      
      throw error; 
    }
  };

  // Добавление комментария
  const handleAddComment = async (text) => {
    if (!activeItem) return;
    try {
      await requestsApi.addComment(activeItem.id, text);
    } catch (e) {
      notifications.show({ title: `Ошибка ${e.message}`, message: 'Не удалось отправить', color: 'red' });
    }
  };

  // Модалки
  const handleOpenPreview = (index) => setPreviewState({ opened: true, images: activeItem?.photos || [], startIndex: index });
  const handleProductSelected = (product) => { setImportedProductData(product); setDbModalOpen(false); };
  const handleOpenDbModal = (filters) => { setDbInitialFilters(filters); setDbModalOpen(true); };

  const handleOpenCertModal = (type, number) => {

    console.log('Тип и номер документа: ', type, number);
    
    setActiveModalType(type);          // Ловим первый параметр ('CERTIFICATE')
    setSelectedSearchNumber(number);    // Ловим второй параметр (formData.dcNumber)
  };

  const handleLinkCertificate = (cert) => {
    const isDeclaration = cert.type === 'DECLARATION' || (cert.number && cert.number.includes('Д-'));

    // Раскидываем полные объекты по правильным стейтам
    if (isDeclaration) {
      setLinkedDC(cert);
    } else {
      setLinkedCC(cert);
    }
    
    let rawManufacturer = cert.manufacturer || cert.manufacterName || '';
    let cleanManufacturer = rawManufacturer.replace(/^["'«»]+|["'«»]+$/g, '').trim();

    const updates = {
      manufacturer: cleanManufacturer,
      certProductId: null, 
      
      trademark: '',
      marking: '',
      article: '',
      model: ''
    };

    if (isDeclaration) {
      updates.dcNumber = cert.number;
      updates.dcDateFrom = cert.regDate;
      updates.dcDateTo = cert.expiryDate;
    } else {
      updates.ccNumber = cert.number;
      updates.ccDateFrom = cert.regDate;
      updates.ccDateTo = cert.expiryDate;
    }

    handleChange(updates); 
    setActiveModalType(null);
  };

  // Собираем уникальные имена заявок из всех позиций
  const requestNamesData = useMemo(() => {
    const names = new Set();
    items.forEach(item => {
      if (item.request?.fileName) {
        names.add(`#${item.request.id} - ${item.request.fileName}`);
      }
    });
    return Array.from(names).sort();
  }, [items]);

  // Фильтрация позиций (Заявки + Поиск)
  const filteredItems = useMemo(() => {
    return items.filter(item => {
      
      // 1. Эксель-фильтр по заявкам
      if (columnFilters.requestName && columnFilters.requestName.length > 0) {
        // Собираем строку точно в таком же формате, как в requestNamesData
        const formattedName = item.request?.fileName 
          ? `#${item.request.id} - ${item.request.fileName}` 
          : null;

        if (!formattedName || !columnFilters.requestName.includes(formattedName)) {
          return false; // Отсекаем, если позиция не принадлежит выбранным заявкам
        }
      }

      // 2. Текстовый поиск
      if (searchQuery.trim() !== '') {
        const query = searchQuery.toLowerCase().trim();
        const nameMatch = item.invoiceName?.toLowerCase().includes(query) || false;
        const originalNameMatch = item.invoiceOriginalName?.toLowerCase().includes(query) || false;
        const tnvedMatch = item.tnvedCode?.toLowerCase().includes(query) || false;
        
        if (!nameMatch && !originalNameMatch && !tnvedMatch) {
          return false; // Отсекаем, если нигде не нашли текст
        }
      }

      return true; 
    });
  }, [items, searchQuery, columnFilters.requestName]);

  // 2. Группировка остается без изменений, она просто работает с чистым списком
  const groupedItems = useMemo(() => {
    return {
      // 1. Критичные
      urgent: filteredItems.filter(i => ['AI_ERROR', 'DOUBTFUL'].includes(i.status)),
      
      // 2. Основная работа
      todo: filteredItems.filter(i => ['AI_PROCESSED', 'AI_LINKED', 'NEW'].includes(i.status) && !i.isCombined),
      
      // 3. На проверке
      review: filteredItems.filter(i => i.status === 'REVIEWED'),
      
      // 4. Готово
      done: filteredItems.filter(i => ['VERIFIED', 'READY'].includes(i.status)),
      
      // 5. Исключено
      rejected: filteredItems.filter(i => ['PROBLEM', 'INACTIVE'].includes(i.status)),

      // 6. Консолидированные
      combined: filteredItems.filter(i => i.isCombined === true),
    };
  }, [filteredItems]); // 🔥 Тут тоже убрали locks и user.id, так как они здесь не используются

  // === СТАТИСТИКА ПО ФАЙЛАМ ===
  const statsByFile = useMemo(() => {
    const stats = {};

    filteredItems.forEach(item => {
      // Защита: если заявки нет, кладем в "Неизвестно"
      const fileName = item.request?.fileName || 'Неизвестный файл';

      if (!stats[fileName]) {
        stats[fileName] = {
          id: item.requestId, // Можно использовать ID заявки для уникальности
          totalWeight: 0,
          reviewedWeight: 0, 
          verifiedWeight: 0, 
          work_count: 0,
          total_count: 0 
        };
      }

      stats[fileName].total_count += 1;

      // Безопасный парсинг веса (запятую меняем на точку)
      const weight = parseFloat(String(item.weight).replace(',', '.')) || 0;
      
      // 2-0. Суммируем вес
      if (item.weight) {
        stats[fileName].totalWeight += weight;
      }

      // 2-1. Суммируем вес для VERIFIED
      if (item.status === 'VERIFIED') {
        stats[fileName].verifiedWeight += weight;
      }

      // 2-2. Суммируем вес для REVIEWED
      if (item.status === 'REVIEWED') {
        stats[fileName].reviewedWeight += weight;
      }

      // 2-32 Суммируем позиции в работе
      if (item.status !== 'INACTIVE') {
        stats[fileName].work_count += 1;
      }
    });

    // Превращаем объект обратно в массив для рендера
    return Object.entries(stats).map(([fileName, data]) => ({
      fileName,
      ...data
    }));
  }, [filteredItems]);

  // === HEADER ===
  useEffect(() => {
    updateHeader({
      title: 'Поток задач',
      subtitle: 'Сортировка и фильтрация',
      
      icon: <IconFileText size={24} color="var(--mantine-color-indigo-6)" />,

      // === СЛОТ СТАТИСТИКИ ===
      stats: (
        <Button
          variant={isStatsOpen ? "light" : "default"}
          color={isStatsOpen ? "indigo" : "gray"}
          size="sm"
          radius="md"
          leftSection={<IconChartPie size={16} />}
          onClick={() => setIsStatsOpen(!isStatsOpen)}
        >
          Статистика
        </Button>
      ),

      // === СЛОТ ПОИСКА ===
      search: (
        <Group gap="sm" wrap="nowrap">
          {/* 1. Текстовый поиск */}
          <TextInput 
            placeholder="Поиск..."
            size="sm"
            radius="md"
            variant="filled"
            leftSection={<IconSearch size={16} stroke={1.5} color="gray" />}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.currentTarget.value)}
            styles={{
              input: {
                backgroundColor: 'rgb(248, 249, 250)',
                border: '1px solid rgb(76, 110, 245)',
                transition: 'all 0.2s ease',
                '&:focus': { backgroundColor: '#fff', boxShadow: '0 0 0 2px rgba(51, 154, 240, 0.2)' }
              }
            }}
            rightSection={searchQuery ? <CloseButton size="sm" radius="xl" variant="transparent" onClick={() => setSearchQuery('')} /> : null}
          />

          {/* 2. Эксель-фильтр по заявкам в виде аккуратной кнопки */}
          <Box
            style={{
              height: 36, // Высота точно как у TextInput size="sm"
              display: 'flex',
              alignItems: 'center',
              padding: '0 12px',
              borderRadius: 'var(--mantine-radius-md)',
              transition: 'all 0.2s ease',
              // Меняем цвета, если фильтр применен
              border: columnFilters.requestName && columnFilters.requestName.length > 0 
                ? '1px solid rgb(76, 110, 245)' 
                : '1px solid #ced4da',
              backgroundColor: columnFilters.requestName && columnFilters.requestName.length > 0 
                ? 'rgba(76, 110, 245, 0.05)' 
                : '#fff',
            }}
          >
            <ExcelColumnFilter
              data={requestNamesData}
              fieldName="requestName"
              currentFilter={columnFilters.requestName}
              onFilter={handleColumnFilter}
              inTable={false}
            >
              Заявки
            </ExcelColumnFilter>
          </Box>
        </Group>
      ),

      // === СЛОТ ИНСТРУМЕНТОВ (Справа перед профилем) ===
      actions: (
        <Group gap={{ base: 'xs', sm: 'lg' }} wrap="nowrap">
          {/* 1. Автоматический переход */}
          <Tooltip label="Авто-переход к следующей задаче" position="bottom" withArrow>
            <Group gap="xs" wrap="nowrap" style={{ 
              backgroundColor: 'rgba(0, 0, 0, 0.03)', 
              padding: '6px 12px', 
              borderRadius: '100px',
              border: '1px solid rgba(255, 255, 255, 0.6)'
            }}>
              <Text size="sm" fw={500} c={autoNextItem ? 'dark' : 'dimmed'} visibleFrom="sm">Авто-переход</Text>
              <Switch 
                size="sm" color="blue" checked={autoNextItem}
                onChange={(event) => setAutoNextItem(event.currentTarget.checked)}
                styles={{ track: { cursor: 'pointer' } }}
              />
            </Group>
          </Tooltip>

          {/* 2. Переключатель "Все / Мои" */}
          <SegmentedControl 
            size="sm"
            radius="md"
            data={[
              { label: 'Мои', value: 'mine' },             // Только автор
              { label: 'Совместные', value: 'workspace' },  // Автор + Гость
              { label: 'Все', value: 'all' },               // Вся база
            ]}
            value={viewMode}
            onChange={setViewMode}
            styles={{
              root: { backgroundColor: 'rgba(224, 224, 224, 0.64)', padding: '2px' },
              indicator: { boxShadow: '0 2px 4px rgba(0,0,0,0.05)', borderRadius: '32px' },
              label: { fontWeight: 500, paddingLeft: '12px', paddingRight: '12px' }
            }}
          />
        </Group>
      )
    });

    return () => updateHeader(null);
    
  }, [
    searchQuery, viewMode, updateHeader, autoNextItem,
    setAutoNextItem, setViewMode, isStatsOpen, handleColumnFilter,
    setIsStatsOpen, requestNamesData, columnFilters
  ]);

  // Хелпер для рендера списка, чтобы передать проп lockedBy
  const renderList = (list) => list.map(item => {
    // Проверяем, заблокирован ли этот элемент кем-то ДРУГИМ
    const lock = locks[item.id];
    const isLockedByOther = lock && lock.userId !== user.id;

    return (
      <WorkplaceSidebarItem 
        key={item.id} 
        item={item} 
        active={item.id === activeItemId} 
        onClick={() => handleItemClick(item)} 
        lockedBy={isLockedByOther ? lock.userInfo?.name : null}
      />
    );
  });
  
  return (
    <div style={{ height: 'calc(100vh - 60px)', display: 'flex', width: '100%', overflow: 'hidden' }}>
      
      {/* SIDEBAR */}
      <div style={{ width: '360px', borderRight: '1px solid #dee2e6', display: 'flex', flexDirection: 'column', backgroundColor: '#fff', zIndex: 2 }}>
        <div style={{ flex: 1, overflow: 'hidden', position: 'relative', display: 'flex', flexDirection: 'column' }}>
          <LoadingOverlay visible={loading} />
          
          <Tabs 
            value={activeTab} 
            onChange={setActiveTab} 
            variant="outline" // Можно попробовать "default" или "pills"
            style={{ display: 'flex', flexDirection: 'column', height: '100%' }}
          >
           
            {/* ШАПКА ВКЛАДОК */}
            {/* overflow-x: auto позволяет скроллить табы горизонтально, если их много */}
            <Tabs.List style={{ flexWrap: 'nowrap', overflowX: 'auto', overflowY: 'hidden' }}>
                
              {/* 1. КРИТИЧНЫЕ (Только если есть) */}
              {(groupedItems.urgent.length > 0 && (userRole === 'MANAGER' || userRole === 'ADMIN')) && (
                <Tooltip label="Требует внимания менеджера">
                  <Tabs.Tab 
                    value="urgent" 
                    leftSection={<IconAlertCircle size={20} color="var(--mantine-color-red-6)" />}
                    rightSection={groupedItems.urgent.length}
                  />
                </Tooltip>
              )}

              {/* 2. ОСНОВНАЯ РАБОТА */}
              {groupedItems.todo.length > 0 && (
                <Tooltip label="Позиции в работе">
                  <Tabs.Tab 
                    value="todo" 
                    leftSection={<IconListNumbers size={20} color="var(--mantine-color-blue-6)" />}
                    rightSection={groupedItems.todo.length}
                  />
                </Tooltip>
              )}

              {/* 3. НА ПРОВЕРКЕ */}
              {groupedItems.review.length > 0 && (
                <Tooltip label={(userRole === 'MANAGER' || userRole === 'ADMIN') ? 'Проверить' : 'На проверке'}>
                  <Tabs.Tab 
                    value="review" 
                    leftSection={<IconEye size={20} color="var(--mantine-color-orange-6)" />}
                    rightSection={groupedItems.review.length}
                  />
                </Tooltip>
              )}

              {/* 4. ГОТОВО */}
              {groupedItems.done.length > 0 && (
                <Tooltip label="Готовые позиции">
                  <Tabs.Tab 
                    value="done" 
                    leftSection={<IconCheck size={20} color="var(--mantine-color-green-6)" />}
                    rightSection={groupedItems.done.length}
                  />
                </Tooltip>
              )}

              {/* 5. ИСКЛЮЧЕНО */}
              {groupedItems.rejected.length > 0 && (
                <Tooltip label="Исключенные позиции">
                  <Tabs.Tab 
                    value="rejected" 
                    leftSection={<IconBan size={20} color="var(--mantine-color-gray-6)" />}
                    rightSection={groupedItems.rejected.length}
                  />
                </Tooltip>
              )}

              {/* 5. ИСКЛЮЧЕНО */}
              {groupedItems.combined.length > 0 && (
                <Tooltip label="Консолидированные позиции">
                  <Tabs.Tab 
                    value="combined" 
                    leftSection={<IconLayersIntersect2 size={20} color="var(--mantine-color-violet-6)" />}
                    rightSection={groupedItems.combined.length}
                  />
                </Tooltip>
              )}
            </Tabs.List>

            {/* СОДЕРЖИМОЕ ВКЛАДОК (Скроллируемая область) */}
            <ScrollArea style={{ flex: 1 }} type="auto" offsetScrollbars>
                
              <Tabs.Panel value="urgent" pt="xs">
                {groupedItems.urgent.length === 0 ? (
                  <Text size="sm" c="dimmed" ta="center" mt="xl">Нет критичных позиций</Text>
                ) : (
                  renderList(groupedItems.urgent)
                )}
              </Tabs.Panel>

              <Tabs.Panel value="todo" pt="xs">
                {groupedItems.todo.length === 0 ? (
                  <Text size="sm" c="dimmed" ta="center" mt="xl">Все обработано!</Text>
                ) : (
                  renderList(groupedItems.todo)
                )}
              </Tabs.Panel>

              <Tabs.Panel value="review" pt="xs">
                {groupedItems.review.length === 0 ? (
                  <Text size="sm" c="dimmed" ta="center" mt="xl">Очередь проверки пуста</Text>
                ) : (
                  renderList(groupedItems.review)
                )}
              </Tabs.Panel>

              <Tabs.Panel value="done" pt="xs">
                {groupedItems.done.length === 0 ? (
                  <Text size="sm" c="dimmed" ta="center" mt="xl">Нет готовых позиций</Text>
                ) : (
                  renderList(groupedItems.done)
                )}
              </Tabs.Panel>

              <Tabs.Panel value="rejected" pt="xs">
                {renderList(groupedItems.rejected)}
              </Tabs.Panel>

              <Tabs.Panel value="combined" pt="xs">
                {renderList(groupedItems.combined)}
              </Tabs.Panel>
            
            </ScrollArea>
          </Tabs>
        </div>
      </div>

      {/* WORKSPACE */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: 'var(--mantine-color-gray-0)', overflow: 'hidden', minWidth: 0 }}>
        {/* Если ничего не выбрано - показываем заглушку */}
        {!activeItem ? (
           <Box h="100%" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Text c="dimmed">Выберите задачу из списка слева</Text>
           </Box>
        ) : (
           <RequestItemWorkspace 
              key={activeItem.id} 
              activeItem={activeItem} 
              formData={activeItem}
              userRole={userRole}
              handleChange={handleChange}
              onSave={handleSaveItem}
              onAddComment={handleAddComment}
              highlightId = {highlightId} 
              onOpenPreview={handleOpenPreview}
              onOpenDbModal={handleOpenDbModal}
              externalData={importedProductData}
              onDataConsumed={() => setImportedProductData(null)}
              onResetDraft={handleResetDraft}
              errors={validationErrors}
              setErrors={setValidationErrors}
              isWarningMode={ConfirmedWarnings[activeItem?.id]}
              onOpenCertModal={handleOpenCertModal}
              
              linkedCert={linkedCert}
              onUnlinkCert={() => {
                setLinkedCert(null);
                handleChange({ certProductId: null });
              }}

              linkedCC={linkedCC}
              linkedDC={linkedDC}
              onUnlinkCC={() => {
                setLinkedCC(null);
                
                // 1. Обязательно удаляем данные самого сертификата
                const updates = { 
                  ccNumber: '', 
                  ccDateFrom: null, 
                  ccDateTo: null 
                };

                if (!linkedDC) {
                  // 2. Если Декларации нет, значит документов не осталось вообще. Чистим всё.
                  Object.assign(updates, {
                    certProductId: null,
                    article: '', model: '', marking: '', trademark: '', manufacturer: ''
                  });
                } else {
                  // 3. Декларация осталась! Проверяем, принадлежит ли ей выбранная группа продукции
                  const dcProducts = linkedDC.productGroups || linkedDC.products || [];
                  const isProductInDC = dcProducts.some((p, idx) => 
                    String(p.id || `group-${idx}`) === String(activeItem?.certProductId)
                  );

                  if (!isProductInDC) {
                    // Группа была из удаленного СС. Придется сбросить выбор и характеристики.
                    Object.assign(updates, {
                      certProductId: null,
                      article: '', model: '', marking: '', trademark: ''
                    });
                  }

                  // Подстраховываемся: обновляем производителя данными из оставшейся ДС
                  let rawManuf = linkedDC.manufacturer || linkedDC.manufacterName || '';
                  updates.manufacturer = rawManuf.replace(/^["'«»]+|["'«»]+$/g, '').trim();
                }

                handleChange(updates);
              }}

              onUnlinkDC={() => {
                setLinkedDC(null);
                
                // 1. Обязательно удаляем данные самой декларации
                const updates = { 
                  dcNumber: '', 
                  dcDateFrom: null, 
                  dcDateTo: null 
                };

                if (!linkedCC) {
                  // 2. Если Сертификата нет, значит документов не осталось вообще. Чистим всё.
                  Object.assign(updates, {
                    certProductId: null,
                    article: '', model: '', marking: '', trademark: '', manufacturer: ''
                  });
                } else {
                  // 3. Сертификат остался! Проверяем, принадлежит ли ему выбранная группа продукции
                  const ccProducts = linkedCC.productGroups || linkedCC.products || [];
                  const isProductInCC = ccProducts.some((p, idx) => 
                    String(p.id || `group-${idx}`) === String(activeItem?.certProductId)
                  );

                  if (!isProductInCC) {
                    // Группа была из удаленной ДС. Придется сбросить выбор и характеристики.
                    Object.assign(updates, {
                      certProductId: null,
                      article: '', model: '', marking: '', trademark: ''
                    });
                  }

                  // Подстраховываемся: обновляем производителя данными из оставшегося СС
                  let rawManuf = linkedCC.manufacturer || linkedCC.manufacterName || '';
                  updates.manufacturer = rawManuf.replace(/^["'«»]+|["'«»]+$/g, '').trim();
                }

                handleChange(updates);
              }}
            />
        )}
      </div>

      {/* MODALS */}
      <ProductSelectorModal 
        key={dbModalOpen ? 'opened' : 'closed'}
        opened={dbModalOpen} 
        onClose={() => setDbModalOpen(false)}
        onSelect={handleProductSelected}
        initialFilters={dbInitialFilters}
      />

      <CertificateSelectorModal 
        opened={!!activeModalType} 
        docType={activeModalType}
        onSelect={handleLinkCertificate}
        searchNumber={selectedSearchNumber}
        onClose={() => {
          setActiveModalType(null);
          setSelectedSearchNumber('');
        }}
      />
      
      <ImagePreviewModal 
         opened={previewState.opened} 
         images={previewState.images}
         startIndex={previewState.startIndex} 
         onClose={() => setPreviewState(prev => ({ ...prev, opened: false }))}
         zIndex={400}
      />

      <DraggableWindow
        opened={isStatsOpen}
        onClose={() => setIsStatsOpen(false)}
        title="Сводка по заявкам"
        icon={<IconChartPie size={16} color="var(--mantine-color-gray-5)" />}
        width={300}
        // Ставим окно справа вверху с небольшим отступом
        defaultPosition={{ x: window.innerWidth - 320, y: 80 }} 
      >
        {statsByFile.length === 0 ? (
          <Text size="sm" c="dimmed" ta="center">Нет данных</Text>
        ) : (
          <Stack gap="md">
            {statsByFile.map((stat) => (
              <Box key={stat.id || stat.fileName}>
                <Badge size="lg" variant="light" color="indigo" mb="xs" fullWidth style={{ textTransform: 'none' }}>
                  Заявка #{stat.id}
                </Badge>
                <Text size="sm" fw={600} mb="xs" lineClamp={2} title={stat.fileName}>
                  {stat.fileName}
                </Text>
                <Stack gap={4}>
                  <Group justify="space-between">
                    <Text size="xs" c="dimmed">Позиций:</Text>
                    <Group justify="center" gap="sm">
                      <Text size="xs" fw={600} title="Позиций для кодирования">{stat.work_count}</Text>
                      <Text size="xs" fw={600}>/</Text>
                      <Text size="xs" fw={600} title="Позиций всего">{stat.total_count}</Text>
                    </Group>
                  </Group>
                  <Group justify="space-between">
                    <Text size="xs" c="dimmed">Общий вес:</Text>
                    <Text size="xs" fw={600} c="orange">{stat.totalWeight?.toFixed(2) || '0.00'} кг</Text>
                  </Group>
                  <Group justify="space-between">
                    <Text size="xs" c="dimmed">Прокодировано:</Text>
                    <Text size="xs" fw={600} c="blue">{stat.reviewedWeight.toFixed(2)} кг</Text>
                  </Group>
                  <Group justify="space-between">
                    <Text size="xs" c="dimmed">Проверено:</Text>
                    <Text size="xs" fw={600} c="green">{stat.verifiedWeight.toFixed(2)} кг</Text>
                  </Group>
                </Stack>
                <Divider mt="md" variant="dotted" />
              </Box>
            ))}
          </Stack>
        )}
      </DraggableWindow>
    </div>
  );
}
