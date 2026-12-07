import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import dayjs from 'dayjs';
import { notifications } from '@mantine/notifications';
import { modals } from '@mantine/modals';
import { Dropzone, MIME_TYPES } from '@mantine/dropzone';

import { 
  Paper, Group, Button, Table, Modal, Stack, ActionIcon, Divider,
  Popover, Anchor, Badge, Text, rem, Box, Progress, 
  Checkbox, Tooltip, SegmentedControl, Avatar
} from '@mantine/core';

import { 
  IconUpload, IconFileSpreadsheet, IconX, IconCalculator,
  IconListDetails, IconCheck, IconFileTypeXls,
  IconEdit, IconBan, IconTrash, IconLoader, IconSparkles,
  IconUserCheck, IconRobot, IconCircleCheck, IconArchive
} from '@tabler/icons-react';

import { useLocalStorage } from '@mantine/hooks';
import { ItemStatsCell } from './ItemsStatsCell';
import { useHeader } from '../../components/HeaderContext';
import { ExcelColumnFilter } from '../../components/ExcelFilter';
import { requestsApi } from './api.requests';
import { useAuth } from '../../components/AuthContext';
import { useTitle } from '../../utils/useTitle';

// --- КОМПОНЕНТ СТАТУСА ---
const RequestStatusBadge = ({ status, progress }) => {
  const iconStyle = { width: 12, height: 12 };

  // Если есть активный прогресс и статус "в работе"
  if (status === 'AI_PROCESSING' && progress) {
    const percent = Math.round((progress.current / progress.total) * 100) || 0;
    
    return (
      <Box w={140}>
        <Group justify="space-between" mb={2} gap={0}>
          <Text size="xs" c="blue" fw={700} style={{ fontSize: 9 }}>AI ОБРАБОТКА</Text>
          <Text size="xs" fw={700} style={{ fontSize: 9 }}>{percent}%</Text>
        </Group>
        <Progress 
          value={percent} 
          size="sm" 
          radius="xl" 
          animated 
          striped 
          color="blue" 
        />
        <Text c="dimmed" size="xs" ta="center" mt={2} style={{ fontSize: 9 }}>
          {progress.current} / {progress.total}
        </Text>
      </Box>
    );
  }

  switch (status) {
    case 'NEW': 
      return <Badge color="orange" variant="light" leftSection={<IconSparkles style={iconStyle}/>}>Новая</Badge>;
    case 'ASSIGNED': 
      return <Badge color="yellow" variant="light" leftSection={<IconUserCheck style={iconStyle}/>}>Назначен</Badge>;
    case 'AI_PROCESSING': 
      return <Badge color="blue" variant="light" leftSection={<IconLoader style={iconStyle} className="mantine-rotate"/>}>ИИ Очередь</Badge>;
    case 'AI_PROCESSED': 
      return <Badge color="indigo" variant="light" leftSection={<IconRobot style={iconStyle}/>}>Обработано ИИ</Badge>;
    case 'READY': 
      return <Badge color="green" variant="light" leftSection={<IconCircleCheck style={iconStyle}/>}>Готово</Badge>;
    case 'DONE': 
      return <Badge color="violet" variant="light" leftSection={<IconArchive style={iconStyle}/>}>Архив</Badge>;
    default: 
      return <Badge color="gray">N/A</Badge>;
  }
};

// --- КОМПОНЕНТ ПРИОРИТЕТА ---
const getPriorityBadge = (priority) => {
  switch (priority) {
    case 'ORDER': return <Badge color="gray" variant="light">Заказ</Badge>;
    case 'HIGH': return <Badge color="orange" variant="light">Высокий</Badge>;
    case 'EXTRA': return <Badge color="red" variant="light">Экстренный</Badge>;
    default: return <Badge color="gray">N/A</Badge>;
  }
};

// --- КОМПОНЕНТ ПОДТВЕРЖДЕНИЯ УДАЛЕНИЯ ЗАЯВКИ ---
export const DeleteConfirmButton = ({ id, fileName, onDelete, loading }) => {
  const [opened, setOpened] = useState(false);

  // Обработчики для разных типов удаления
  const handleSoftDelete = () => { 
    setOpened(false); 
    onDelete(id, 'soft'); 
  };
  
  const handleHardDelete = () => { 
    setOpened(false); 
    onDelete(id, 'hard'); 
  };

  return (
    <Popover 
      opened={opened} 
      onChange={setOpened} 
      width={260} // Увеличили ширину, чтобы влезли 3 кнопки
      position="bottom-end" 
      withArrow 
      shadow="md" 
      trapFocus
    >
      <Popover.Target>
        <ActionIcon variant="subtle" color="red" onClick={() => setOpened((o) => !o)} loading={loading}>
          <IconTrash size={18} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown>
        <Text size="xs" fw={500} mb="xs" ta="center">Удалить заявку №{fileName}?</Text>
        <Group grow gap="xs">
          <Button size="xs" variant="default" onClick={() => setOpened(false)}>
            Нет
          </Button>
          <Button size="xs" color="orange" variant="light" onClick={handleSoftDelete}>
            Да
          </Button>
          <Button size="xs" color="red" onClick={handleHardDelete}>
            Полностью
          </Button>
        </Group>
      </Popover.Dropdown>
    </Popover>
  );
};

// --- КОМПОНЕНТ ПОДТВЕРЖДЕНИЯ МАССОВЫХ ДЕЙСТВИЙ ---
export const BulkActionConfirmButton = ({ 
  count, 
  onConfirm, 
  loading, 
  actionType = 'delete'
}) => {
  const [opened, setOpened] = useState(false);
  
  const handleConfirm = () => { 
    setOpened(false); 
    onConfirm(); 
  };

  const isDelete = actionType === 'delete';
  const color = isDelete ? 'red' : 'orange';
  const icon = isDelete ? <IconTrash size={16} /> : <IconArchive size={16} />;
  const label = isDelete ? 'Удалить' : 'В архив';

  if (count === 0) return null;

  return (
    <Popover opened={opened} onChange={setOpened} width={240} position="bottom" withArrow shadow="md" trapFocus>
      <Popover.Target>
        {/* Кнопка открытия Поповера */}
        <Button 
          variant="light" 
          color={color} 
          onClick={() => setOpened((o) => !o)} 
          loading={loading}
          leftSection={icon}
          px={{ base: 'xs', sm: 'md' }}
        >
          {/* Полный текст на десктопе */}
          <Text span visibleFrom="sm">{label} ({count})</Text>
          {/* Только количество на мобилках для экономии места */}
          <Text span hiddenFrom="sm">{count}</Text>
        </Button>
      </Popover.Target>
      
      <Popover.Dropdown>
        <Text size="xs" fw={500} mb="xs" ta="center">
          {isDelete ? `Удалить навсегда ${count} заявок?` : `Переместить в архив ${count} заявок?`}
        </Text>
        <Group grow gap="xs">
          <Button size="xs" variant="default" onClick={() => setOpened(false)}>Отмена</Button>
          <Button size="xs" color={color} onClick={handleConfirm}>Да</Button>
        </Group>
      </Popover.Dropdown>
    </Popover>
  );
};

// === ОСНОВНОЙ КОМПОНЕНТ ===
export function RequestListPage() {
  const { updateHeader } = useHeader();
  const { user } = useAuth();
  const { socket } = useOutletContext(); // Получаем сокет из контекста
  const navigate = useNavigate();
  useTitle('Список заявок');
  
  const [requests, setRequests] = useState([]);

  // Режим просмотра: 'mine' | 'workspace' | 'all'
  const [viewMode, setViewMode] = useLocalStorage({
      key: 'request-view-mode',
      defaultValue: 'all',
    });

  const [columnFilters, setColumnFilters] = useLocalStorage({
    key: 'requests-table-filters',
    defaultValue: {},
  });

  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [files, setFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isBulkLoading, setIsBulkLoading] = useState(false);
  const [selection, setSelection] = useState([]);
  const [processingState, setProcessingState] = useState({});

  // ЗАГРУЗКА СПИСКА ЗАЯВОК (С УЧЕТОМ РЕЖИМА ПРОСМОТРА)
  const fetchRequests = async () => {
    try {
      const response = await requestsApi.getAll({ viewMode }); 
      const rawData = response.data || response.items || response;
      const dataArray = Array.isArray(rawData) ? rawData : [];

      // 🔥 Подготавливаем плоские поля для Excel-фильтров
      const dataWithFlatFields = dataArray.map(req => ({
        ...req,
        workerName: req.worker ? `${req.worker.firstName} ${req.worker.lastName}`.trim() : 'Не назначен',
        authorName: req.author ? `${req.author.firstName} ${req.author.lastName}`.trim() : 'Система'
      }));

      setRequests(dataWithFlatFields);
    } catch (e) {
      console.error("Ошибка загрузки:", e);
      setRequests([]); 
    }
  };

  // --- ПЕРЕЗАГРУЗКА СПИСКА ПРИ СМЕНЕ РЕЖИМА ---
  useEffect(() => {
    fetchRequests();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchRequests пересоздаётся каждый рендер; иначе эффект зациклится
  }, [viewMode]);

  // --- SOCKET.IO ЛОГИКА ДЛЯ СПИСКА ---
  useEffect(() => {
    if (!socket) return;

    const roomId = `request-list`;

    const handleConnect = () => {
      console.log(`🔌 [List] Connected. Joining ${roomId}`);
      socket.emit('join_room', roomId);
    };

    // 1. Старт обработки
    const handleProcessStart = (data) => {
      // data: { requestId, total, status }
      console.log('🚀 AI Start:', data);
      
      // Обновляем статус заявки в списке
      setRequests(prev => prev.map(req => 
        req.id === data.requestId 
          ? { ...req, status: 'AI_PROCESSING' } 
          : req
      ));

      // Инициализируем прогресс
      setProcessingState(prev => ({
        ...prev,
        [data.requestId]: { current: 0, total: data.total || 0 }
      }));

      notifications.show({
        title: 'Запущен анализ',
        message: `Заявка #${data.requestId} отправлена в обработку`,
        color: 'blue',
        icon: <IconLoader size={16} />
      });
    };

    // 2. Прогресс (обновление счетчиков)
    const handleProcessProgress = (data) => {
      // data: { requestId, current, total }
      setProcessingState(prev => ({
        ...prev,
        [data.requestId]: { current: data.current, total: data.total }
      }));
    };

    // 3. Завершение обработки
    const handleProcessComplete = (data) => {
      // data: { requestId, status }
      console.log('✅ AI Complete:', data);

      // Обновляем статус на финальный
      setRequests(prev => prev.map(req => 
        req.id === data.requestId 
          ? { ...req, status: data.status || 'AI_PROCESSED' } 
          : req
      ));

      // Удаляем из состояния прогресса (чтобы вернуть обычный бейдж)
      // Можно оставить небольшую задержку для красоты
      setTimeout(() => {
        setProcessingState(prev => {
          const newState = { ...prev };
          delete newState[data.requestId];
          return newState;
        });
      }, 1000);

      const failedCount = Number(data.failedCount) || 0;
      notifications.show({
        title: failedCount > 0 ? 'Завершено с ошибками' : 'Готово!',
        message: failedCount > 0
          ? `Заявка #${data.requestId}: ошибок ${failedCount}. Доступен повторный запуск.`
          : `Заявка #${data.requestId} успешно обработана`,
        color: failedCount > 0 ? 'yellow' : 'green',
        icon: <IconCheck size={16} />
      });

      fetchRequests();
    };

    // 4. Ошибка
    const handleError = (data) => {
      console.error('Socket Error:', data);
      notifications.show({ title: 'Ошибка обработки', message: `ID #${data.requestId}: ${data.message}`, color: 'red' });
      
      // Сбрасываем прогресс, чтобы разблокировать UI
      setProcessingState(prev => {
         const newState = { ...prev };
         delete newState[data.requestId];
         return newState;
      });
    };

    if (socket.connected) handleConnect();

    socket.on('connect', handleConnect);
    socket.on('ai:process_start', handleProcessStart);
    socket.on('ai:progress', handleProcessProgress); // Важное событие для прогресса
    socket.on('ai:process_complete', handleProcessComplete);
    socket.on('ai:error', handleError);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('ai:process_start', handleProcessStart);
      socket.off('ai:progress', handleProcessProgress);
      socket.off('ai:process_complete', handleProcessComplete);
      socket.off('ai:error', handleError);
      socket.emit('leave_room', roomId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- обработчики socket используют актуальные замыкания
  }, [socket]); // Зависимость только от socket

  // --- ФУНКЦИИ УПРАВЛЕНИЯ (Без изменений логики) ---
  const toggleRow = (id) => {
    setSelection((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };

  // --- ЛОГИКА ВЫБОРА ВСЕХ ЗАЯВОК НА СТРАНИЦЕ (С УЧЕТОМ ФИЛЬТРОВ) ---
  const toggleAll = () => {
    setSelection((current) => current.length === filteredRequests.length ? [] : filteredRequests.map((r) => r.id));
  };

  // --- МАССОВОЕ АРХИВИРОВАНИЕ ---
  const handleBulkArchive = async () => {
    setIsBulkLoading(true);
    try {
      await Promise.all(
        selection.map((id) => requestsApi.update(id, { status: 'DONE' }))
      );
      
      notifications.show({ title: 'Успешно', message: 'Заявки архивированы', color: 'green' });
      setSelection([]); 
      
      fetchRequests()
    } catch (error) {
      console.error(error);
      notifications.show({ title: 'Ошибка', message: 'Не удалось архивировать', color: 'red' });
    } finally {
      setIsBulkLoading(false);
    }
  };

  // --- МАССОВОЕ УДАЛЕНИЕ ---
  const handleBulkDelete = async () => {
    setIsBulkLoading(true);
    try {
      await Promise.all(
        selection.map((id) => requestsApi.delete(id))
      );
      
      notifications.show({ title: 'Успешно', message: 'Заявки удалены', color: 'green' });
      setSelection([]);
      
      fetchRequests()
    } catch (error) {
      console.error(error);
      notifications.show({ title: 'Ошибка', message: 'Произошла ошибка при удалении', color: 'red' });
    } finally {
      setIsBulkLoading(false);
    }
  };
  
  const handleDelete = async (id, deleteType = 'soft') => {
    // Мгновенно убираем из UI
    setRequests(prev => prev.filter(item => item.id !== id));
    
    try {
      if (deleteType === 'hard') {
        await requestsApi.hardDelete(id); 
      } else {
        await requestsApi.delete(id);
      }
    } catch (e) {
      console.error('Ошибка при удалении:', e);
      fetchRequests();
    }
  };

  // ПОЛНАЯ ОЧИСТКА БАЗЫ (ТОЛЬКО ДЛЯ АДМИНА)
  const handleReset = async () => {
    setRequests([]);
    try {
      await requestsApi.reset();
    } catch (e) {
      console.error(e);
      fetchRequests();
    }
  };

  // ПОДТВЕРЖДЕНИЕ ПОЛНОЙ ОЧИСТКИ БАЗЫ
  const openDeleteModal = () => modals.openConfirmModal({
    title: 'Полная очистка базы',
    children: <Text size="sm">Вы уверены? Это действие необратимо.</Text>,
    labels: { confirm: 'Удалить всё', cancel: 'Отмена' },
    confirmProps: { color: 'red' },
    onConfirm: handleReset,
  });

  // есть ли активные фильтры в любом из полей
  const hasActiveFilters = Object.values(columnFilters).some(
    filter => filter && filter.length > 0
  );

  // === 1. ФИЛЬТРАЦИЯ ДЛЯ ТАБЛИЦЫ ===
  const filteredRequests = useMemo(() => {
    if (!hasActiveFilters) return requests;

    return requests.filter(item => {
      return Object.entries(columnFilters).every(([key, filterValue]) => {
        if (!filterValue || filterValue.length === 0) return true;

        // 🔥 Совмещенная колонка дат
        if (key === 'dates') {
          const cDate = dayjs(item.createdAt).format('DD.MM.YY');
          const uDate = dayjs(item.updatedAt).format('DD.MM.YY');
          return filterValue.includes(cDate) || filterValue.includes(uDate);
        }

        // 🔥 Совмещенная колонка пользователей
        if (key === 'users') {
          // Ищем совпадение либо в авторе, либо в исполнителе
          return filterValue.includes(item.authorName) || filterValue.includes(item.workerName);
        }

        // 🔥 Совмещенная колонка файлов
        if (key === 'files') {
          // Ищем совпадение либо во внутреннем имени, либо в оригинальном
          return filterValue.includes(item.fileName) || filterValue.includes(item.origFileName);
        }

        // Стандартная проверка для обычных колонок (статус, приоритет)
        const itemValue = String(item[key] || '').trim();
        return filterValue.includes(itemValue);
      });
    });
  }, [requests, columnFilters, hasActiveFilters]);

  // === 2. КАСКАДНЫЕ ДАННЫЕ ДЛЯ ВЫПАДАЮЩИХ СПИСКОВ ===
  const filterDropdownData = useMemo(() => {
    const result = {};
    
    // Объявляем ключи фильтров (включая наши виртуальные)
    const filterKeys = ['status', 'priority', 'users', 'files', 'dates'];

    filterKeys.forEach(currentCol => {
      const hasOtherFilters = Object.entries(columnFilters).some(
        ([key, val]) => key !== currentCol && val && val.length > 0
      );

      // Шаг 2.1: Просеиваем базу заявок через фильтры ДРУГИХ колонок
      let baseData = requests;
      if (hasOtherFilters) {
        baseData = requests.filter(item => {
          return Object.entries(columnFilters).every(([key, filterValue]) => {
            if (key === currentCol) return true; // Игнорируем себя
            if (!filterValue || filterValue.length === 0) return true;

            if (key === 'dates') {
              const cDate = dayjs(item.createdAt).format('DD.MM.YY');
              const uDate = dayjs(item.updatedAt).format('DD.MM.YY');
              return filterValue.includes(cDate) || filterValue.includes(uDate);
            }
            if (key === 'users') {
              return filterValue.includes(item.authorName) || filterValue.includes(item.workerName);
            }
            if (key === 'files') {
              return filterValue.includes(item.fileName) || filterValue.includes(item.origFileName);
            }

            const itemValue = String(item[key] || '').trim();
            return filterValue.includes(itemValue);
          });
        });
      }

      // Шаг 2.2: Собираем уникальные значения ИМЕННО для текущей колонки
      const uniqueSet = new Set();
      
      baseData.forEach(item => {
        if (currentCol === 'dates') {
          if (item.createdAt) uniqueSet.add(dayjs(item.createdAt).format('DD.MM.YY'));
          if (item.updatedAt) uniqueSet.add(dayjs(item.updatedAt).format('DD.MM.YY'));
        } 
        else if (currentCol === 'users') {
          if (item.authorName) uniqueSet.add(item.authorName);
          if (item.workerName) uniqueSet.add(item.workerName);
        } 
        else if (currentCol === 'files') {
          if (item.fileName) uniqueSet.add(item.fileName);
          if (item.origFileName) uniqueSet.add(item.origFileName);
        } 
        else {
          // Обычные колонки (status, priority)
          const val = item[currentCol];
          if (val) uniqueSet.add(String(val).trim());
        }
      });

      // Шаг 2.3: Сортируем (даты по убыванию, остальное по алфавиту)
      let optionsArray = Array.from(uniqueSet);
      if (currentCol === 'dates') {
        optionsArray.sort((a, b) => dayjs(b, 'DD.MM.YY').toDate() - dayjs(a, 'DD.MM.YY').toDate());
      } else {
        optionsArray.sort();
      }

      result[currentCol] = optionsArray;
    });

    return result;
  }, [requests, columnFilters]);

  // ВЫБОРКА ЗАЯВОК ДЛЯ МАССОВЫХ ДЕЙСТВИЙ
  const allSelected = filteredRequests.length > 0 && selection.length === filteredRequests.length;
  const indeterminate = selection.length > 0 && selection.length < filteredRequests.length;
  
  // Оборачиваем в useCallback, чтобы избежать лишних перерисовок компонентов-фильтров
  const handleColumnFilter = useCallback((field, value) => {
    setColumnFilters(prev => {
      if (value === null || (Array.isArray(value) && value.length === 0)) {
        const next = { ...prev };
        delete next[field];
        return next;
      }
      return { ...prev, [field]: value };
    });
  }, [setColumnFilters]);

  // ШАПКА
  useEffect(() => {
    updateHeader({
      // === ЛЕВАЯ ЧАСТЬ ===
      title: 'Список заявок',
      
      // Динамический подзаголовок: меняется, если есть выбранные заявки
      subtitle: selection.length > 0 ? `Выбрано элементов: ${selection.length}` : 'Управление входящими документами',
      icon: <IconListDetails size={24} color="var(--mantine-color-blue-6)" />,

      // === СЛОТ ИНСТРУМЕНТОВ ===
      // Бейдж идеально впишется по центру экрана (на десктопе)
      tools: selection.length > 0 ? (
        <Badge variant="light" color="blue" size="lg" radius="md">
          Выбрано: {selection.length}
        </Badge>
      ) : null,

      // === ПРАВАЯ ЧАСТЬ ===
      actions: (
        <Group gap="sm" wrap="nowrap">

          {/* Переключатель режимов просмотра */}
          <SegmentedControl 
            size="sm"
            radius="xl"
            data={[
              { label: 'Мои', value: 'mine' },             // Только автор
              { label: 'Совместные', value: 'workspace' },  // Автор + Гость
              { label: 'Все', value: 'all' },               // Вся база
            ]}
            value={viewMode}
            onChange={setViewMode}
            styles={{
              root: { backgroundColor: 'rgba(0, 0, 0, 0.04)', padding: '2px' },
              indicator: { boxShadow: '0 2px 4px rgba(0,0,0,0.05)', borderRadius: '100px' },
              label: { fontWeight: 500, paddingLeft: '12px', paddingRight: '12px' }
            }}
          />

          {/* Разделитель прячем на мобилках для экономии места */}
          <Divider orientation="vertical" visibleFrom="sm" />

          {selection.length > 0 ? (
            /* Состояние 1: Есть выбранные заявки. Выводим наши кнопки с Popover */
            <Group gap="sm">
              <BulkActionConfirmButton 
                actionType="archive"
                count={selection.length} 
                onConfirm={handleBulkArchive} 
                loading={isBulkLoading} 
              />
              <BulkActionConfirmButton 
                actionType="delete"
                count={selection.length} 
                onConfirm={handleBulkDelete} 
                loading={isBulkLoading} 
              />
            </Group>
          ) : (
            /* Состояние 2: Ничего не выбрано */
            <Group gap="sm" wrap="nowrap">
              {['ADMIN', 'MANAGER'].includes(user?.role) && (
              <Button 
                leftSection={<IconUpload size={18} />} 
                onClick={() => setUploadModalOpen(true)}
                px={{ base: 'xs', sm: 'md' }}
              >
                <Text span visibleFrom="sm">Новая заявка</Text>
              </Button>
              )}
              
              {['ADMIN'].includes(user?.role) && (
                <Tooltip label="Очистить БД">
                  <ActionIcon variant="light" color="red" size="lg" onClick={openDeleteModal}>
                    <IconBan size={20} />
                  </ActionIcon>
                </Tooltip>
              )}
            </Group>
          )}
        </Group>
      )
    });

    // Очистка при размонтировании
    return () => updateHeader(null);

    // eslint-disable-next-line react-hooks/exhaustive-deps -- массовые операции/модалки вызываются по действиям пользователя
  }, [user?.role, selection, requests, updateHeader]);

  // Загрузка файла (стандартная)
  const handleUpload = async () => {
    if (files.length === 0) return;
    setUploading(true);
    setUploadProgress(0); // Имитация
    const interval = setInterval(() => setUploadProgress(p => p < 90 ? p + 10 : p), 100);

    try {
      const newRequest = await requestsApi.createEmpty({ fileName: files[0].name, status: 'NEW' });
      clearInterval(interval);
      setUploadProgress(100);
      setUploadModalOpen(false);
      setFiles([]);
      setUploading(false);
      navigate(`/requests/${newRequest.id}`, { state: { fileToUpload: files[0], autoStartUpload: true } });
    } catch (e) {
      console.error(e);
      clearInterval(interval);
      setUploading(false);
      alert('Ошибка создания заявки');
    }
  };

  const formatSize = (bytes) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  return (
    <Box h="100%" style={{ display: 'flex', flexDirection: 'column' }}>
      <Paper shadow="xs" radius="md" style={{ flex: 1, overflow: 'auto' }}>
        <Table layout='fixed'>
          
          <colgroup>
            <col style={{ width: 40 }} /> {/* Чекбокс */}
            <col style={{ width: 40 }} /> {/* ID */}
            <col style={{ width: 100 }} /> {/* Дата (создания + обновления) */}
            <col style={{ width: 200 }} /> {/* Название */}
            <col style={{ width: 160 }} /> {/* Ответственные */}
            <col style={{ width: 200 }} /> {/* Позиции */}
            <col style={{ width: 80 }} /> {/* Приоритет */}
            <col style={{ width: 80 }} /> {/* Статус */}
            <col style={{ width: 80 }} /> {/* Действия */}
          </colgroup>
          
          <Table.Thead>
            <Table.Tr>
              <Table.Th ta="center"><Checkbox onChange={toggleAll} checked={allSelected} indeterminate={indeterminate} /></Table.Th>
              <Table.Th ta="center">ID</Table.Th>
              
              <ExcelColumnFilter
                data={filterDropdownData.dates || []} // Здесь уже лежат уникальные строки 'DD.MM.YY'
                fieldName="dates" // Этот ключ мы перехватываем в useMemo
                currentFilter={columnFilters.dates}
                onFilter={handleColumnFilter}
              >
                Дата
              </ExcelColumnFilter>

              <ExcelColumnFilter
                data={filterDropdownData.files || []} // Здесь уже лежат уникальные строки 'DD.MM.YY'
                fieldName="files" // Этот ключ мы перехватываем в useMemo
                currentFilter={columnFilters.files}
                onFilter={handleColumnFilter}
              >
                Название и оригинал
              </ExcelColumnFilter>
              
              <ExcelColumnFilter
                data={filterDropdownData.users || []}
                fieldName="users"
                currentFilter={columnFilters.users}
                onFilter={handleColumnFilter}
              >
                Ответственный
              </ExcelColumnFilter>
              
              <Table.Th ta="center">Позиций</Table.Th>
              
              <ExcelColumnFilter
                data={filterDropdownData.priority || []}
                fieldName="priority"
                currentFilter={columnFilters.priority}
                onFilter={handleColumnFilter}
              >
                Приоритет
              </ExcelColumnFilter>

              <ExcelColumnFilter
                data={filterDropdownData.status || []}
                fieldName="status"
                currentFilter={columnFilters.status}
                onFilter={handleColumnFilter}
              >
                Статус
              </ExcelColumnFilter>

              <Table.Th ta="center" w={80}>Действия</Table.Th>
            </Table.Tr>
          </Table.Thead>
          
          <Table.Tbody>
            {filteredRequests.map((req) => {
              const isSelected = selection.includes(req.id);
              // Проверяем, есть ли статус "в обработке" ИЛИ есть активный прогресс в стейте
              const isProcessing = req.status === 'AI_PROCESSING';
              const activeProgress = processingState[req.id];
              
              // Блокируем, если идет процесс
              const isLocked = isProcessing; 

              return (
                <Table.Tr key={req.id} bg={isSelected ? 'var(--mantine-color-blue-light)' : undefined}>

                  {/* ЧЕКБОКС ВЫБОРА */}
                  <Table.Td><Checkbox checked={isSelected} onChange={() => toggleRow(req.id)} /></Table.Td>

                  {/* ID */}
                  <Table.Td>#{req.id}</Table.Td>

                  {/* ДАТА СОЗДАНИЯ И ОБНОВЛЕНИЯ */}
                  <Table.Td>
                    <Stack gap={4} align="center">
                      {/* Основная дата: Создание */}
                      <Tooltip label="Дата создания" position="left" withArrow openDelay={500}>
                        <Text size="sm" fw={500} lh={1.2}>
                          {dayjs(req.createdAt).format('DD.MM.YY HH:mm')}
                        </Text>
                      </Tooltip>

                      {/* Дополнительная дата: Обновление */}
                      <Group gap={4} wrap="nowrap">
                        <Text size="10px" c="dimmed" tt="uppercase" fw={700}>Upd:</Text>
                        <Text size="10px" c="dimmed">
                          {dayjs(req.updatedAt).format('DD.MM.YY HH:mm')}
                        </Text>
                      </Group>
                    </Stack>
                  </Table.Td>
                  
                  {/* НАЗВАНИЕ И ОРИГИНАЛ ФАЙЛА */}
                  <Table.Td>
                    <Stack gap={4}>
                      {/* Верхний этаж: Название заявки (внутреннее) */}
                      <Text size="sm" fw={600} truncate maxWidth={200} title={req.fileName}>
                        {req.fileName}
                      </Text>

                      {/* Нижний этаж: Ссылка на физический файл */}
                      <Group gap={4} wrap="nowrap">
                        <IconFileTypeXls size={14} color={req.fileUrl ? "green" : "gray"} style={{ flexShrink: 0 }} />
                        
                        {req.fileUrl ? (
                          <Anchor
                            href={req.fileUrl.startsWith('http') 
                              ? req.fileUrl 
                              : `/${req.fileUrl.replace(/^\//, '')}`}
                            download={req.origFileName || req.fileName || 'document.xlsx'}
                            target="_blank"
                            rel="noopener noreferrer"
                            underline="hover"
                            size="xs"
                            c="dimmed"
                          >
                            <Text size="xs" truncate maxWidth={180} title={req.origFileName || req.fileName}>
                              {req.origFileName || req.fileName}
                            </Text>
                          </Anchor>
                        ) : (
                          <Text size="xs" truncate maxWidth={180} c="dimmed" title={req.origFileName || req.fileName || 'Файл отсутствует'}>
                            {req.origFileName || req.fileName || 'Файл отсутствует'}
                          </Text>
                        )}
                      </Group>
                    </Stack>
                  </Table.Td>
                  
                  {/* АВТОР И ИСПОЛНИТЕЛЬ */}
                  <Table.Td>
                    <Group gap="sm" wrap="nowrap">
                      {/* Визуальный индикатор (аватарка или иконка) */}
                      <Avatar 
                        size="sm" 
                        radius="xl" 
                        color={req.worker ? "blue" : "gray"}
                        variant="light"
                      >
                        {(req.author?.firstName?.[0] || 'С').toUpperCase()}
                      </Avatar>

                      <Stack gap={4}>
                        {/* Верхний этаж: Автор */}
                        <Text size="sm" fw={500} lh={1.2}>
                          {req.author 
                            ? `${req.author.firstName} ${req.author.lastName || ''}` 
                            : 'Система'}
                        </Text>

                        {/* Нижний этаж: Исполнитель */}
                        <Group gap={4} wrap="nowrap">
                          <Text size="xs" c="dimmed">Исполнитель:</Text>
                          <Text size="xs" c={req.worker ? "blue.7" : "dimmed"} fw={req.worker ? 500 : 400}>
                            {req.worker 
                              ? `${req.worker.firstName} ${req.worker.lastName || ''}` 
                              : 'не назначен'}
                          </Text>
                        </Group>
                      </Stack>
                    </Group>
                  </Table.Td>

                  {/* СТАТИСТИКА ПО ПОЗИЦИЯМ */}
                  <Table.Td>
                    <ItemStatsCell stats={req.itemStats} />
                  </Table.Td>
                  
                  {/* ПРИОРИТЕТ */}
                  <Table.Td ta="center">
                    {getPriorityBadge(req.priority)}
                  </Table.Td>
                      
                  {/* СТАТУС И ПРОГРЕСС ИИ-ОБРАБОТКИ */}
                  <Table.Td ta="center">
                    <RequestStatusBadge status={req.status} progress={activeProgress} />
                  </Table.Td>

                  {/* ДЕЙСТВИЯ */}
                  <Table.Td>
                    <Group gap={4} justify="center" wrap="nowrap">
                      <Tooltip label="Редактировать">
                        <ActionIcon 
                          variant="subtle" 
                          color="gray" 
                          disabled={isLocked}
                          onClick={() => navigate(`/requests/${req.id}`)}
                        >
                          <IconEdit size={18}/>
                        </ActionIcon>
                      </Tooltip>

                      {req.status == 'READY' && (<Tooltip label="Открыть расчет">
                        <ActionIcon 
                          variant="subtle" 
                          color="orange" 
                          onClick={() => navigate(`/requests/${req.id}/calc`)}
                        >
                          <IconCalculator size={18}/>
                        </ActionIcon>
                      </Tooltip>)}

                      {user.role === 'ADMIN' && (
                        <DeleteConfirmButton 
                          id={req.id}
                          fileName={req.fileName}
                          onDelete={handleDelete}
                          loading={isLocked} // Блокируем удаление, если идет обработка (крутилка)
                          disabled={isLocked || req.status === 'AI_PROCESSING'} // Админу тоже нельзя удалять файл в процессе ИИ
                        />
                      )}
                    </Group>
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </Paper>
      
      {/* Модалка загрузки (без изменений) */}
      <Modal 
        opened={uploadModalOpen} 
        onClose={() => !uploading && setUploadModalOpen(false)} 
        title={<Text fw={700} size="lg">Загрузка данных</Text>} 
        centered
        radius="md"
        padding="xl"
      >
        {files.length === 0 ? (
          <Dropzone
            onDrop={setFiles}
            onReject={(rejected) => {
              console.log('Rejected:', rejected);
              alert('Файл не поддерживается. Используйте .xlsx или .xls');
            }}
            maxSize={1000 * 1024 ** 2} 
            accept={[
              MIME_TYPES.xls, 
              MIME_TYPES.xlsx,
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'application/vnd.ms-excel',
            ]}
            multiple={false}
            radius="md"
            styles={(theme) => ({
              root: {
                border: `2px dashed ${theme.colors.blue[2]}`,
                backgroundColor: theme.colors.gray[0],
                '&:hover': { backgroundColor: theme.colors.blue[0] },
                transition: 'background-color 0.2s ease',
              }
            })}
          >
            <Stack align="center" gap="xs" py="xl" style={{ pointerEvents: 'none' }}>
              <Dropzone.Accept>
                <IconUpload size={50} stroke={1.5} color="var(--mantine-color-blue-6)" />
              </Dropzone.Accept>
              <Dropzone.Reject>
                <IconX size={50} stroke={1.5} color="var(--mantine-color-red-6)" />
              </Dropzone.Reject>
              <Dropzone.Idle>
                <IconFileSpreadsheet size={52} stroke={1.2} color="var(--mantine-color-blue-4)" />
              </Dropzone.Idle>

              <div style={{ textAlign: 'center' }}>
                <Text size="lg" fw={500} inline>Перетащите Excel файл</Text>
                <Text size="sm" c="dimmed" mt={7}>Максимальный размер 1000 МБ</Text>
              </div>
            </Stack>
          </Dropzone>
        ) : (
          <Stack gap="md">
            {/* Карточка выбранного файла */}
            <Paper withBorder p="md" radius="md" bg="var(--mantine-color-gray-0)">
              <Group justify="space-between" wrap="nowrap">
                <Group gap="sm">
                  <IconFileSpreadsheet size={28} color="var(--mantine-color-blue-6)" />
                  <div style={{ maxWidth: rem(200) }}>
                    <Text size="sm" fw={600} truncate title={files[0].name}>
                      {files[0].name}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {formatSize(files[0].size)}
                    </Text>
                  </div>
                </Group>
                
                {/* Кнопка отмены (удаления файла) */}
                {!uploading && (
                  <ActionIcon 
                    variant="subtle" 
                    color="gray" 
                    onClick={() => setFiles([])}
                    title="Выбрать другой файл"
                  >
                    <IconX size={18} />
                  </ActionIcon>
                )}
              </Group>
            </Paper>

            {uploading && (
              <Stack gap={4}>
                <Progress value={uploadProgress} animated striped color="blue" />
                <Text size="xs" textAlign="center" c="dimmed">Загрузка: {uploadProgress}%</Text>
              </Stack>
            )}

            <Group grow gap="sm">
              {!uploading && (
                <Button variant="light" color="gray" onClick={() => setFiles([])}>
                  Сбросить
                </Button>
              )}
              <Button 
                onClick={handleUpload} 
                loading={uploading}
                leftSection={!uploading && <IconUpload size={18} />}
              >
                {uploading ? 'Загружаем...' : 'Начать загрузку'}
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Box>
  );
}
