// frontend/src/modules/requests/RequestEditForm.jsx

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate, useLocation, useOutletContext } from 'react-router-dom';

import { 
  Paper, Group, Button, TextInput, Select, LoadingOverlay, 
  Text, Badge, ActionIcon, Textarea, ScrollArea, Table, ThemeIcon, 
  Stack, Divider, Box, Tooltip, Menu, FileButton,
  Center, Progress, Loader, Alert, Drawer, CloseButton, MultiSelect
} from '@mantine/core';

import { 
  IconArchive, IconDeviceFloppy, IconArrowLeft, IconFileSpreadsheet, IconLoader2,
  IconBolt, IconPhoto, IconBrain, IconAlertCircle, IconArrowsJoin, 
  IconCheck, IconSearch, IconDownload, IconSettings, IconX, IconScale,
  IconChevronDown, IconRobot, IconCube, IconCheckbox, IconPackages,
  IconSelector, IconChevronUp, IconLayoutList, IconList, IconFileCheck
} from '@tabler/icons-react';

import { useDisclosure, useDebouncedValue } from '@mantine/hooks';
import { useForm } from '@mantine/form';
import { notifications } from '@mantine/notifications';

import { useHeader } from '../../components/HeaderContext';
import { useAuth } from '../../components/AuthContext';

import { requestsApi } from './api.requests';
import { fsaApi } from '../certs/api.fsa';
import api from '../api/axios';
import { AI_RETRYABLE_ITEM_STATUSES, ITEM_STATUS, REQUEST_STATUS } from './workflow.constants';

// --- ИМПОРТЫ ВНЕШНИХ КОМПОНЕНТОВ ---
import { ImportSteps } from '../../components/ImportSteps'; 
import { MappingModal } from './RequestMappingModal';
import { EditableRow } from './EditableRow';
import { ImagePreviewModal } from '../../components/ImagePreviewModal';
import { PhotoManagerModal } from '../../components/PhotoManagerModal';
import { RequestStats } from './utils/RequestStats'; 
import { RequestRules } from './utils/RequestRules';
import { GroupHeaderRow } from './utils/GroupHeaderRow';
import { useTitle } from '../../utils/useTitle';


// ============================================================================
// 1. КОМПОНЕНТ ОТОБРАЖЕНИЯ ПРОЦЕССА (ВСТАВЛЯЕТСЯ ВМЕСТО ТАБЛИЦЫ ПРИ ЗАГРУЗКЕ)
// ============================================================================
const FileProcessingView = ({ step, progress, error, fileName }) => {
  // step: 0=Файл, 1=Маппинг(Анализ), 2=Проверка(Сохранение), 3=Финиш
  
  return (
    <Center h="100%" bg="gray.0">
      <Paper p="xl" radius="md" shadow="sm" w={650} withBorder>
        <Stack align="center" gap="xl">
          
          {/* Заголовок */}
          <Stack gap={0} align="center">
            <Text size="lg" fw={700}>Обработка файла</Text>
            <Text c="dimmed" size="sm">{fileName}</Text>
          </Stack>

          {/* Визуализация шагов */}
          <ImportSteps active={step} />

          {/* Содержимое текущего шага */}
          <Box w="100%" px="md" mih={100} style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            
            {/* ШАГ 0: ЗАГРУЗКА */}
            {step === 0 && (
              <Stack gap="xs">
                <Group justify="space-between">
                  <Text size="sm">Загрузка на сервер...</Text>
                  <Text size="sm" fw={700}>{progress}%</Text>
                </Group>
                <Progress value={progress} animated size="lg" radius="xl" />
              </Stack>
            )}

            {/* ШАГ 1: АНАЛИЗ */}
            {step === 1 && (
              <Group justify="center">
                <Loader size="sm" type="dots" />
                <Text size="sm">Анализ структуры Excel и поиск шаблонов...</Text>
              </Group>
            )}

            {/* ШАГ 2: СОХРАНЕНИЕ (После маппинга или Авто-парсинга) */}
            {step === 2 && (
              <Group justify="center">
                <Loader size="sm" color="violet" />
                <Text size="sm">Импорт товаров в базу данных...</Text>
              </Group>
            )}

            {/* ШАГ 3: ГОТОВО */}
            {step === 3 && (
              <Stack align="center" gap="xs">
                 <ThemeIcon color="green" size={50} radius="xl" variant="light">
                    <IconCheck size={30} />
                 </ThemeIcon>
                 <Text fw={500} c="green">Успешно завершено!</Text>
              </Stack>
            )}

            {/* ОШИБКА */}
            {error && (
              <Alert color="red" title="Ошибка" icon={<IconAlertCircle />}>
                {error}
              </Alert>
            )}
          </Box>
        </Stack>
      </Paper>
    </Center>
  );
};

// ============================================================================
// 2. ГЛАВНАЯ ФОРМА
// ============================================================================
export function RequestEditForm() {
  const { id } = useParams();
  const { user } = useAuth();
  const { updateHeader } = useHeader();
  const { socket } = useOutletContext();
  useTitle(`Заявка #${id} - Редактирование`);

  const navigate = useNavigate();
  const location = useLocation();
  
  const [loading, setLoading] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [aiLoading, setAiLoading] = useState(false); // Маппинг эксель файла
  const [aiProgress, setAiProgress] = useState({ show: false, current: 0, total: 0 }); // Прогресс ИИ-обработки заявки
  const [drawerOpened, { open: openDrawer, close: closeDrawer }] = useDisclosure(false); // Выдвижная панель свойств заявки
  const [filters, setFilters] = useState({
    status: '',
    invoiceName: '',
    weight: '',
  });
  const [debouncedFilters] = useDebouncedValue(filters, 200);

  // --- STATE ДЛЯ ФОНОВОГО ПРОЦЕССА ---
  const [isProcessing, setIsProcessing] = useState(false);
  const [processStep, setProcessStep] = useState(0); 
  const [uploadProgress, setUploadProgress] = useState(0);
  const [processError, setProcessError] = useState(null);
  
  // Данные
  const [requestData, setRequestData] = useState(null);
  const [items, setItems] = useState([]);
  const [managers, setManagers] = useState([]); 
  const [clients, setClients] = useState([]);

    // Стейт группировок, правил и выделенных позиций
  const [collapsedGroups, setCollapsedGroups] = useState(new Set()); 
  const [rulesConfig, setRulesConfig] = useState({ heavyTotal: 249, heavyUnit: 10 });
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [isGrouped, setIsGrouped] = useState(true); // 1. Стейт группировки (1 столбец)
  const [sortConfig, setSortConfig] = useState({ field: null, direction: null }); // 2. Стейт сортировки (Остальные столбцы)

  const handleSort = (field) => {
    setSortConfig((current) => {
      if (current.field === field) {
        if (current.direction === 'asc') return { field, direction: 'desc' };
        if (current.direction === 'desc') return { field: null, direction: null };
      }
      return { field, direction: 'asc' };
    });
  };

  // Модалки
  const [mappingOpen, setMappingOpen] = useState(false);
  const [photoManagerOpen, setPhotoManagerOpen] = useState(false); 
  const [analysisData, setAnalysisData] = useState(null);
  const [initialGroupWeights, setInitialGroupWeights] = useState({});

  const [isReconciling, setIsReconciling] = useState(false);
  const [importMode, setImportMode] = useState('initial'); // 'initial' или 'reconcile'
  const [reconcileFilePath, setReconcileFilePath] = useState(null); // Временное хранилище пут
  
  // Хелпер для инпутов
  const handleFilterChange = (field, value) => {
    setFilters(prev => ({ ...prev, [field]: value }));    
  };

  // Стейт просмотра фото
  const [previewState, setPreviewState] = useState({ 
    opened: false, images: [], startIndex: 0, itemId: null 
  });

  // Настройки формы
  const form = useForm({
    initialValues: { fileName: '', status: 'NEW', managerId: null, clientId: null, priority: 'ORDER', comment: '' },
  });

  // === ЭФФЕКТ: АВТО-ЗАПУСК ЗАГРУЗКИ ===
  useEffect(() => {
    if (location.state?.autoStartUpload && location.state?.fileToUpload) {
      const file = location.state.fileToUpload;
      // Очищаем history, чтобы не запускалось при F5
      window.history.replaceState({}, document.title);
      // Запускаем цепочку
      handleFullImportProcess(file);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- автозапуск строго один раз при открытии страницы
  }, []);

  // === ЦЕПОЧКА ОБРАБОТКИ ФАЙЛА ===
  const handleFullImportProcess = async (file) => {
    setIsProcessing(true);
    setImportMode('initial'); // Указываем режим
    setProcessStep(0); // Шаг 0: Загрузка
    setProcessError(null);

    try {
      // 1. Загрузка файла
      await requestsApi.uploadFileToRequest(id, file, (percent) => {
        setUploadProgress(percent);
      });

      // 2. Анализ (Mapping)
      setProcessStep(1); 
      await new Promise(r => setTimeout(r, 600)); // Для плавности UI

      const result = await requestsApi.analyze(id);
          
      // --- ПРОВЕРКА НА АВТО-ПАРСИНГ ---
      if (result.status === 'PARSED') {
        // Шаблон найден, сервер все сделал сам
        setProcessStep(2); 
              
        notifications.show({ 
          title: 'Авто-импорт', 
          message: result.message, 
          color: 'green',
          icon: <IconBrain size={18} />
        });

        await fetchData(); // Грузим готовые данные
        setProcessStep(3); // Финиш
        await new Promise(r => setTimeout(r, 1500)); 
        setIsProcessing(false); 

      } else {
        // Шаблона нет, нужен ручной маппинг
        setAnalysisData(result);
        setMappingOpen(true); 
        // Процесс ждет закрытия модалки
      }
    } catch (e) {
      console.error(e);
      setProcessError(e.response?.data?.error || e.message || 'Ошибка обработки');
    }
  };

  // === ЗАВЕРШЕНИЕ МАППИНГА (РУЧНОЕ) ===
  const handleMappingDone = async (finalMapping, templateName) => {
    if (importMode === 'initial') {
      if (isProcessing) setProcessStep(2); 
      else setLoading(true);
    }

    try {
      if (importMode === 'initial') {
        // ----------------------------------------------------
        // ЛОГИКА ПЕРВИЧНОГО ПАРСИНГА
        // ----------------------------------------------------
        await requestsApi.parse(id, { 
          mapping: finalMapping, 
          headerRowIndex: analysisData.headerRowIndex, 
          templateName 
        });
        
        notifications.show({ title: 'Готово', message: 'Товары сохранены', color: 'green' });
        
        if (isProcessing) {
          setProcessStep(3); 
          await fetchData(); 
          await new Promise(r => setTimeout(r, 1000));
          setIsProcessing(false); 
        } else {
          await fetchData();
          setLoading(false);
        }

      } else if (importMode === 'reconcile') {
        // ----------------------------------------------------
        // ЛОГИКА ФИНАЛЬНОЙ СВЕРКИ
        // ----------------------------------------------------
        await requestsApi.reconcile(id, {
          filePath: reconcileFilePath, 
          mapping: JSON.stringify(finalMapping),
          headerRowIndex: analysisData.headerRowIndex,
          templateName
        });

        notifications.show({ title: 'Готово', message: 'Сверка запущена', color: 'blue' });
        setIsReconciling(false);
      }

      setMappingOpen(false); // Закрываем модалку в любом случае

    } catch (e) {
      notifications.show({ 
        title: 'Ошибка', 
        message: e.response?.data?.error || e.message || 'Сбой операции', 
        color: 'red' 
      });
      
      if (importMode === 'initial') {
        if (!isProcessing) setLoading(false);
        else setProcessError('Ошибка при сохранении товаров');
      } else {
        setIsReconciling(false);
      }
    } 
  };

  // Обработчик выбора файла финального инвойса
  const handleReconcile = async (file) => {
    if (!file) return;

    setIsReconciling(true);
    setImportMode('reconcile'); 
    
    const formData = new FormData();
    formData.append('file', file);

    setLoading(true);

    try {
      // Используем метод из requestsApi, axios сам подставит нужные заголовки для FormData
      const data = await requestsApi.reconcile(id, formData);

      if (data.status === 'RECONCILED') {
        const { added, removed, updated } = data.stats;
        console.log(`Сверка успешна: +${added}, -${removed}, ~${updated}`);
        setIsReconciling(false);
      } else if (data.status === 'NEEDS_MAPPING') {
        setAnalysisData(data);
        setReconcileFilePath(data.filePath); 
        setMappingOpen(true); 
      }
      
    } catch (error) {
      console.error(error);
      notifications.show({
        title: 'Ошибка',
        message: error.response?.data?.error || 'Не удалось выполнить сверку',
        color: 'red'
      });
      setIsReconciling(false);
    }
  };

  // --- ВЫБОР ПОЗИЦИЙ ДЛЯ СЛИЯНИЯ ---
  const toggleSelection = useCallback((itemId) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }, []);

  // --- СЛИЯНИЕ ВЫБРАННЫХ ПОЗИЦИЙ ---
  const handleMergeItems = async () => {
    if (selectedIds.size < 2) return;
    if (!window.confirm(`Вы точно хотите слить ${selectedIds.size} поз. в одну?`)) return;

    setLoading(true);
    try {
      const idsToMerge = Array.from(selectedIds);
      await requestsApi.mergeItems(idsToMerge);
      setSelectedIds(new Set());
      await fetchData();
      notifications.show({ message: 'Позиции успешно слиты', color: 'green' });
    } catch (e) {
      console.error(e);
      notifications.show({ title: 'Ошибка', message: 'Не удалось слить позиции', color: 'red' });
    } finally {
      setLoading(false);
    }
  };

  // --- ЗАПУСК AI АНАЛИЗА (аргумент useMock со значением по умолчанию false) ---
  const handleRunAi = async (useMock = false) => {
    if (!id) return;
      
    // 1. Включаем лоадер (это мгновенная реакция на клик)
    setAiLoading(true); 
      
    try {
      const response = await requestsApi.classifyRequest(id, { useMock });
      const data = response.data || response;

      if (data.success) {
        notifications.show({ 
          title: useMock ? 'Запущена СИМУЛЯЦИЯ' : 'AI Запущен', 
          message: 'Ожидайте обновления статусов...', // Сообщение нейтральное
          color: useMock ? 'orange' : 'blue',
          icon: <IconBrain size={18}/>
        });
      } else {
        // Если сервер сразу сказал "нет" (например, уже запущено)
        notifications.show({ title: 'Внимание', message: data.message, color: 'orange' });
        setAiLoading(false); // Тут выключаем, так как продолжения не будет
        }

    } catch (error) {
      const errorMsg = error.response?.data?.message || error.message;
      notifications.show({ title: 'Ошибка запуска', message: errorMsg, color: 'red' });
      setAiLoading(false); // Ошибка — выключаем
    }
  };
    
  // --- SOCKET.IO ЭФФЕКТЫ ДЛЯ ОТСЛЕЖИВАНИЯ ПРОГРЕССА ОБРАБОТКИ ---
  useEffect(() => {
    if (!socket || !id) return;

    const roomId = `request-${id}`;

    // === HANDLERS ===
    const handleConnect = () => {
      console.log(`🔌 Connected to socket. Joining ${roomId}`);
      socket.emit('join_room', roomId);
    };

    // 1. СТАРТ (Или восстановление состояния при F5)
    const handleProcessStart = (data) => {
      console.log(`🚀 AI Start/Restore:`, data);
      
      let currentProgress = 0;
      if (typeof data.processed !== 'undefined') {
        currentProgress = data.processed;
      } else if (typeof data.inWork !== 'undefined') {
        currentProgress = (data.total || 0) - data.inWork;
      }

      setAiProgress({ 
        active: true, 
        total: data.total || 0,
        current: currentProgress
      });
      
      setAiLoading(true); // Блокируем кнопку визуально
      
      // Если это именно старт, а не восстановление - покажем уведомление
      if (data.inWork > 0) {
        notifications.show({ 
          title: 'Анализ начат', 
          message: `В очереди ${data.inWork} позиций`, 
          color: 'blue',
          icon: <IconBrain size={18}/>
        });
      }
    };

    // 2. ОБНОВЛЕНИЕ ОДНОЙ ПОЗИЦИИ
    const handleItemUpdated = (data) => {
      // 1. Обновляем массив items (чтобы крутились спиннеры в строках и менялись статусы)
      setItems(prevItems => prevItems.map(item => {
        if (item.id === data.itemId) {
          // Если пришла история, добавляем её (опционально, если ты хранишь историю в items)
          const updatedHistory = data.historyEntries?.length
            ? [...data.historyEntries].reverse().concat(item.historyLog || [])
            : item.historyLog;

          return { 
            ...item, 
            ...data.updatedFields, // Статус, Код, Описание и т.д.
            historyLog: updatedHistory
          };
        }
        return item;
      }));

      // 2. Обновляем ОБЩИЙ прогресс-бар в шапке
      if (data.progress) {
        setAiProgress(prev => ({
          ...prev,
          active: true, // Гарантируем, что бар виден
          current: data.progress.current,
          // total берем старый, так как в item_updated его обычно не шлют для экономии
          total: prev.total > 0 ? prev.total : (data.progress.total || prev.total) 
        }));
      }
    };

    const handleProgress = (data) => {
      setAiProgress(prev => ({
        ...prev,
        active: true,
        current: data.current,
        total: data.total || prev.total
      }));
    };

    // 3. ФИНИШ
    const handleProcessComplete = (data = {}) => {
      console.log('✅ AI Process Complete');
      
      setAiLoading(false);
      
      // Даем прогресс-бару заполниться визуально (100%)
      setAiProgress(prev => ({ ...prev, current: prev.total }));

      const failedCount = Number(data.failedCount) || 0;
      notifications.show({
        title: failedCount > 0 ? 'Обработка завершена с ошибками' : 'Готово!',
        message: failedCount > 0
          ? `Не удалось обработать ${failedCount} позиций. Их можно запустить повторно.`
          : 'Все позиции обработаны',
        color: failedCount > 0 ? 'yellow' : 'green',
        icon: <IconCheck size={18}/>
      });
       
      // Через 1.5 сек убираем прогресс-бар и обновляем данные (чтобы подтянуть статусы заявки)
      setTimeout(() => {
        setAiProgress(prev => ({ ...prev, active: false }));
        fetchData();
      }, 1500);
    };
    
    const handleError = (data) => {
      console.error('Socket Error:', data);
      notifications.show({ title: 'Ошибка процесса', message: data.message, color: 'red' });
      setAiLoading(false);
      setAiProgress(prev => ({ ...prev, active: false }));
    };
    
    const handleReconciled = ({ /* requestId */ addedItems, removedItemIds, updatedItems }) => {
      setItems(prevItems => {
        // 1. Вырезаем удаленные позиции (status: DELETED)
        let nextItems = prevItems.filter(item => !removedItemIds.includes(item.id));

        // 2. Обновляем изменившиеся (заменяем старый объект на присланный новый)
        nextItems = nextItems.map(item => {
          const updatedTarget = updatedItems.find(u => u.id === item.id);
          return updatedTarget ? updatedTarget : item;
        });

        // 3. Добавляем новые (если они есть)
        if (addedItems && addedItems.length > 0) {
          nextItems = [...nextItems, ...addedItems];
        }

        // 4. Сортируем, чтобы новые строки встали на свои места по rowNumber
        return nextItems.sort((a, b) => {
          if (a.requestId === b.requestId) {
            return (a.rowNumber || 0) - (b.rowNumber || 0);
          }
          return 0;
        });
      });

      setRequestData(() => {})

      setLoading(false);

      // Показываем красивое уведомление о результатах сверки
      notifications.show({
        title: 'Финальный инвойс применен',
        message: `Сверка завершена. Добавлено: ${addedItems?.length || 0}, удалено: ${removedItemIds?.length || 0}, обновлено: ${updatedItems?.length || 0}.`,
        color: 'teal',
        icon: <IconFileCheck size={16} />
      });
    };

    // === SUBSCRIPTIONS ===
    if (socket.connected) handleConnect();
    
    socket.on('connect', handleConnect);
    socket.on('ai:process_start', handleProcessStart);
    socket.on('item:updated', handleItemUpdated);
    socket.on('ai:progress', handleProgress);
    socket.on('ai:process_complete', handleProcessComplete);
    socket.on('request:reconciled', handleReconciled);
    socket.on('ai:error', handleError);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('ai:process_start', handleProcessStart);
      socket.off('item:updated', handleItemUpdated);
      socket.off('ai:progress', handleProgress);
      socket.off('ai:process_complete', handleProcessComplete);
      socket.off('ai:error', handleError);
      socket.off('request:reconciled', handleReconciled);

      socket.emit('leave_room', roomId);
    };

    // eslint-disable-next-line react-hooks/exhaustive-deps -- обработчики socket используют актуальные замыкания
  }, [id, socket]);

  // Опции
  const STATUS_OPTIONS = [
    { value: 'NEW', label: 'Новая' },
    { value: 'ASSIGNED', label: 'Назначена' },
    { value: 'AI_PROCESSING', label: 'В работе (AI)' },
    { value: 'AI_PROCESSED', label: 'Обработано (AI)' },
    { value: 'READY', label: 'Готова' },
    { value: 'DONE', label: 'Выполнена' }
  ];

  const PRIORITY_OPTIONS = [
    { value: 'PRE', label: 'Предварительная' },
    { value: 'FACT', label: 'Фактическая' }
  ];

  const currentGroupStats = useMemo(() => {
    const stats = {}; 
    const groupColors = {}; 
    // Расширенная палитра (12 цветов + оттенки)
    const colors = [
      '#339af0', '#51cf66', '#fcc419', '#ff922b', '#f06595', '#845ef7',
      '#20c997', '#94d82d', '#ff6b6b', '#5c7cfa', '#cc5de8', '#3bc9db'
    ];
    let colorMapIndex = 0;

    items.forEach(item => {
      if (item.groupId) {
        const weight = parseFloat(item.weight) || 0;
        stats[item.groupId] = (stats[item.groupId] || 0) + weight;
        if (!groupColors[item.groupId]) {
          groupColors[item.groupId] = colors[colorMapIndex % colors.length];
          colorMapIndex++;
        }
      }
    });
    return { stats, groupColors };
  }, [items]);

  const getStatusColor = (s) => ({ 'NEW': 'orange', 'READY': 'green', 'DONE': 'gray' }[s] || 'blue');

  // --- ЗАГРУЗКА ---
  const fetchData = async () => {
    setLoading(true);
    try {
      const [reqData, usersResponse] = await Promise.all([
        requestsApi.getById(id),
        api.get('/users')
      ]);
      
      const itemsData = reqData.items || [];

      setRequestData(reqData);
      setItems(itemsData);
      console.log('Загруженные позиции:', itemsData);
      
      const initialStats = {};
      itemsData.forEach(item => {
        if (item.groupId) {
          const w = parseFloat(item.weight) || 0;
          initialStats[item.groupId] = (initialStats[item.groupId] || 0) + w;
        }
      });
      setInitialGroupWeights(initialStats);
        
      const allUsers = usersResponse.data?.users || [];
      
      // 1. Сначала получаем всех, кто может быть исполнителем
      let availableWorkers = allUsers.filter(u => 
        ['MANAGER', 'WORKER', 'ADMIN'].includes(u.role)
      );

      // 🔥 2. Проверяем роль текущего пользователя
      if (user.role === 'WORKER') {
        // Оставляем в списке ТОЛЬКО его самого
        availableWorkers = availableWorkers.filter(u => 
          String(u.id) === String(user.id)
        );
      }

      // 3. Формируем список для Select
      setManagers(
        availableWorkers.map(u => ({ 
          value: String(u.id), 
          label: `${u.firstName} ${u.lastName}` 
        }))
      );

      setClients(allUsers.filter(u => u.role === 'CLIENT')
        .map(u => ({ value: String(u.id), label: `${u.firstName} ${u.lastName}` })));

      
      // Инициализация формы
      form.setValues({
        fileName: reqData.fileName || '',
        status: reqData.status,
        // Если WORKER берет пустую заявку, можно сразу подставить его ID
        managerId: reqData.workerId 
          ? String(reqData.workerId) 
          : (user.role === 'WORKER' ? String(user.id) : null),

          // 🔥 ДОБАВЛЯЕМ СОАВТОРОВ 🔥
        collaboratorIds: reqData.collaborators 
          ? reqData.collaborators.map(c => String(c.id)) 
          : [],

        clientId: reqData.clientId ? String(reqData.clientId) : null,
        priority: reqData.priority || 'ORDER',
        comment: reqData.comment || ''
      });

    } catch (e) {
        notifications.show({ title: `${e.response?.data?.error || e.message || 'Ошибка'}`, message: 'Не удалось загрузить данные', color: 'red' });
    } finally {
        setLoading(false);
    }
  };

  // --- СКАЧИВАНИЕ ТОЛЬКО EXCEL ---
  const handleDownloadExcelOnly = async () => {
    try {
      setIsLoading(true);

      notifications.show({
        id: 'dl-excel',
        title: 'Генерация файла',
        message: 'Пожалуйста, подождите...',
        loading: true,
        autoClose: false,
        withCloseButton: false,
      });

      const fileName = `Result_Request_${requestData.id}.xlsx`;
      await requestsApi.download(requestData.id, fileName);

      notifications.update({
        id: 'dl-excel',
        color: 'green',
        title: 'Готово',
        message: 'Файл Excel скачан',
        icon: <IconDownload size="1rem" />,
        autoClose: 2000,
        loading: false
      });

    } catch (error) {
      console.error("Ошибка скачивания Excel:", error);
      notifications.update({
        id: 'dl-excel',
        color: 'red',
        title: 'Ошибка',
        message: 'Не удалось скачать файл',
        autoClose: 3000,
        loading: false
      });
    } finally {
      setIsLoading(false);
    }
  };

  // --- СКАЧИВАНИЕ EXCEL + СЕРТИФИКАТЫ (ZIP) ---
  const handleDownloadWithCertificates = async () => {
    try {
      setIsLoading(true);

      notifications.show({
        id: 'dl-batch',
        title: 'Сбор документов',
        message: 'Формируем архив. Это может занять несколько минут...',
        loading: true,
        autoClose: false,
        withCloseButton: false,
      });

      // 1. Сначала отдаем пользователю готовый Excel файл
      const fileName = `Result_Request_${requestData.id}.xlsx`;
      await requestsApi.download(requestData.id, fileName);

     
      const appName = requestData.origFileName || requestData.fileName || `Заявка_${requestData.id}`;
      await fsaApi.downloadAllDocs(requestData.id, appName);

      notifications.update({
        id: 'dl-batch',
        color: 'green',
        title: 'Готово',
        message: 'Документы успешно скачаны',
        icon: <IconDownload size="1rem" />,
        autoClose: 3000,
        loading: false
      });

    } catch (error) {
      console.error("Ошибка пакетного скачивания:", error);
      notifications.update({
        id: 'dl-batch',
        color: 'red',
        title: 'Ошибка',
        message: 'Не удалось скачать все документы',
        autoClose: 4000,
        loading: false
      });
    } finally {
      setIsLoading(false);
    }
  };

  // --- ЭФФЕКТ: ЗАГРУЗКА ДАННЫХ ПРИ МОНТАЖЕ ---
  useEffect(() => {
    fetchData();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchData пересоздаётся каждый рендер; иначе эффект зациклится
  }, [id]);

  // --- HEADER ---
  useEffect(() => {
    if (!requestData) return;

    // 1. --- РАСЧЕТ СТАТИСТИКИ ---
    const totalCount = items.length;
    const activeCount = items.filter(i => (i.status !== 'INACTIVE' && !i.isCombined)).length;
    const combinedUnsplitCount = items.filter(i => i.isCombined).length;
    const itemsWithGroup = items.filter(i => i.groupId);
    const totalItemsInGroups = itemsWithGroup.length;
    const uniqueGroupsCount = new Set(itemsWithGroup.map(i => i.groupId)).size;
    const isAiRunning = aiProgress.active || requestData.status === 'AI_PROCESSING';

    // 2. --- ОБНОВЛЕНИЕ ШАПКИ (НОВЫЙ ФОРМАТ) ---
    updateHeader({
      // 🔥 ТРЮК: Используем слот иконки как интерактивную кнопку "Назад"
      icon: (
        <Tooltip label="Вернуться к списку" withArrow position="bottom">
          <ActionIcon variant="subtle" size="lg" color="gray" onClick={() => navigate('/requests')}>
            <IconArrowLeft size={24} />
          </ActionIcon>
        </Tooltip>
      ),

      // Название (немного увеличил срез с 10 до 15 символов для большей информативности)
      title: `Заявка #${requestData.fileName.length > 15 ? requestData.fileName.slice(0, 15) + "..." : requestData.fileName}`,
      subtitle: 'Детализация и обработка',

      // === СЛОТ ИНСТРУМЕНТОВ (Статусы и статистика) ===
      tools: (
        <Group gap="xs" wrap="nowrap" style={{ overflowX: 'auto', scrollbarWidth: 'none' }}>
          
          {/* Главный статус заявки */}
          <Badge size="md" variant="dot" color={getStatusColor(requestData.status)}>
             {requestData.status}
          </Badge>

          {items.length > 0 && <Divider orientation="vertical" />}
          
          {/* Статистика позиций */}
          {items.length > 0 && (
            <>
              {/* 1. СЕРЫЙ: Всего */}
              <Tooltip label="Всего загружено позиций" withArrow>
                <Badge size="md" color="gray" variant="light" leftSection={<IconCube size={10} />}>
                  {totalCount}
                </Badge>
              </Tooltip>

              {/* 2. ГОЛУБОЙ: Активные */}
              <Tooltip label="Активные позиции (не скрытые)" withArrow>
                <Badge size="md" color="blue" variant="light" leftSection={<IconCheckbox size={10} />}>
                  {activeCount}
                </Badge>
              </Tooltip>

              {/* 3. ЗЕЛЕНЫЙ: Группы */}
              {totalItemsInGroups > 0 && (
                <Tooltip label="Разделенные группы: Уникальных (Всего товаров)" withArrow>
                  <Badge size="md" color="teal" variant="light" leftSection={<IconPackages size={10} />}>
                    {uniqueGroupsCount} ({totalItemsInGroups})
                  </Badge>
                </Tooltip>
              )}

              {/* 4. ОРАНЖЕВЫЙ: Сборные */}
              {combinedUnsplitCount > 0 && (
                <Tooltip label="Требуют разделения (Сборные)" withArrow>
                  <Badge size="md" color="orange" variant="light" leftSection={<IconAlertCircle size={10} />}>
                    {combinedUnsplitCount}
                  </Badge>
                </Tooltip>
              )}
            </>
          )}
        </Group>
      ),

      // === ПРАВАЯ ЧАСТЬ (КНОПКИ) ===
      actions: (
        <Group gap="sm" wrap="nowrap">
          {isAiRunning ? (
            // ПРОГРЕСС AI
            <Paper withBorder px="md" py={4} radius="md" style={{ borderColor: 'var(--mantine-color-violet-4)' }}>
              <Group gap="xs" wrap="nowrap">
                <ThemeIcon variant="light" color="violet" size="sm">
                   <IconLoader2 size={14} className="mantine-rotate" />
                </ThemeIcon>
                {/* Адаптивная ширина виджета загрузки */}
                <Box w={{ base: 100, sm: 160 }}>
                  <Group justify="space-between" mb={2} wrap="nowrap">
                    <Text size="8px" c="violet" tt="uppercase" fw={800} hiddenFrom="sm">AI</Text>
                    <Text size="8px" c="violet" tt="uppercase" fw={800} visibleFrom="sm">AI Обработка</Text>
                    <Text size="9px" fw={700}>
                      {aiProgress.total > 0 ? `${aiProgress.current} / ${aiProgress.total}` : '...'}
                    </Text>
                  </Group>
                  <Progress 
                    value={aiProgress.total > 0 ? (aiProgress.current / aiProgress.total) * 100 : 0} 
                    animated color="violet" size="sm" radius="xl" 
                  />
                </Box>
              </Group>
            </Paper>
          ) : (
            // КНОПКА ЗАПУСКА
            items.some(item => AI_RETRYABLE_ITEM_STATUSES.includes(item.status)) &&
            [REQUEST_STATUS.ASSIGNED, REQUEST_STATUS.AI_PROCESSED].includes(requestData.status) && (
              <Menu shadow="md" width={200} position="bottom-end">
                <Menu.Target>
                  <Button
                    variant="filled"
                    color="violet"
                    size="sm"
                    loading={aiLoading}
                    leftSection={<IconBrain size={16} />}
                    rightSection={<IconChevronDown size={14} />}
                    px={{ base: 'xs', sm: 'md' }}
                  >
                    <Text span visibleFrom="sm">
                      {items.some(item => item.status === ITEM_STATUS.AI_ERROR) ? 'Повторить AI' : 'Запустить AI'}
                    </Text>
                    <Text span hiddenFrom="sm">AI</Text>
                  </Button>
                </Menu.Target>

                <Menu.Dropdown>
                  <Menu.Item leftSection={<IconBolt size={14} />} onClick={() => handleRunAi(false)}>
                    Стандартный анализ
                  </Menu.Item>
                  <Menu.Divider />
                  <Menu.Item leftSection={<IconRobot size={14} />} color="orange" onClick={() => handleRunAi(true)}>
                    Симуляция (Mock)
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            )
          )}

          {/* СКАЧАТЬ (Кнопка с выпадающим меню) */}
          {items.length > 0 && ['AI_PROCESSED', 'READY', 'DONE'].includes(requestData.status) && (
            <Menu shadow="md" width={280} position="bottom-end">
              <Menu.Target>
                <Button
                  variant="outline"
                  color="green"
                  loading={isLoading} 
                  disabled={isLoading}
                  leftSection={<IconDownload size={16} />}
                  rightSection={<IconChevronDown size={14} />}
                  px={{ base: 'xs', sm: 'md' }}
                >
                  <Text span visibleFrom="sm">Скачать</Text>
                </Button>
              </Menu.Target>

              <Menu.Dropdown>
                <Menu.Label>Выберите формат выгрузки</Menu.Label>
                
                <Menu.Item 
                  leftSection={<IconFileSpreadsheet size={16} />} 
                  onClick={handleDownloadExcelOnly}
                >
                  Только файл Excel
                </Menu.Item>
                
                <Menu.Item 
                  leftSection={<IconArchive size={16} />} 
                  onClick={handleDownloadWithCertificates}
                  disabled={user?.role !== 'ADMIN'}
                >
                  Файл + Сертификаты (ZIP-архив)
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          )}

          {/* РАСПОЗНАТЬ (Добавил текст на десктопе) */}
          {items.length === 0 && (
            <Button
              variant="outline"
              color="orange"
              size="sm"
              onClick={handleAnalyze}
              leftSection={<IconFileSpreadsheet size={16}/>}
              px={{ base: 'xs', sm: 'md' }}
            >
               <Text span visibleFrom="sm">Распознать</Text>
            </Button>
          )}

          {requestData.priority == 'PRE' && (
            <FileButton
              onChange={handleReconcile}
              accept="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel">
              {(props) => (
                <Button 
                  {...props} 
                  variant="light" 
                  color="violet" 
                  leftSection={isReconciling ? <Loader size="xs" color="violet" /> : <IconScale size={18} />}
                  disabled={isReconciling}
                >
                  {isReconciling ? 'Идет сверка...' : 'Сверка с фактом'}
                </Button>
              )}
            </FileButton>
          )}
        </Group>
      )
    });

    return () => updateHeader(null);
    
    // eslint-disable-next-line react-hooks/exhaustive-deps -- обработчики действий вызываются по клику, а не из эффекта
  }, [requestData, items, aiProgress, aiLoading, isLoading, isReconciling, saving, updateHeader, navigate]);


  // --- CRUD METHODS ---
  const handleItemUpdate = useCallback(async (itemId, field, value) => {
    setItems(prev => prev.map(i => i.id === itemId ? { ...i, [field]: value } : i));
    try {
      await requestsApi.updateItem(itemId, { [field]: value });
    } catch (e) {
      notifications.show({ title: `${e.response?.data?.error || e.message || 'Ошибка'}`, message: 'Ошибка сохранения', color: 'red' });
    }
  }, []);

  // --- РАЗДЕЛЕНИЕ ПОЗИЦИИ ---
  const handleSplit = async (itemId, params = {}) => {
    setLoading(true);
    try {
      await requestsApi.splitItem(itemId, params);
      await fetchData(); 
      notifications.show({ message: 'Позиция разделена', color: 'green' });
    } catch (e) {
      notifications.show({ title: 'Ошибка', message: e.message || 'Не удалось разделить', color: 'red' });
    } finally {
      setLoading(false);
    }
  };

  // --- РАЗДЕЛЕНИЕ ПО ФОТО ---
  const handleSplitByPhotos = async (selectedPhotoUrls) => {
    if (!previewState.itemId || selectedPhotoUrls.length === 0) return;
    setLoading(true);
    try {
      await requestsApi.splitItem(previewState.itemId, { 
          newPartData: { photos: selectedPhotoUrls } 
      });
      await fetchData();
      notifications.show({ title: 'Готово', message: 'Фото выделены', color: 'green' });
      setPreviewState(prev => ({ ...prev, opened: false }));
    } catch (e) {
      notifications.show({ title: `${e.response?.data?.error || e.message || 'Ошибка'}`, message: 'Не удалось разделить', color: 'red' });
    } finally {
      setLoading(false);
    }
  };

  // --- УДАЛЕНИЕ ПОЗИЦИИ ---
  const handleDelete = async (itemId) => {
    setLoading(true);
    try {
      await requestsApi.deleteItem(itemId);
      setItems(prev => prev.filter(i => i.id !== itemId));
    } catch (e) {
      notifications.show({ title: `${e.response?.data?.error || e.message || 'Ошибка'}`, message: 'Ошибка удаления', color: 'red' });
    } finally {
      setLoading(false);
    }
  };

  // --- RULES FILTER ---
  const handleApplyRules = async () => {
    setLoading(true);
    try {
      const maxSortOrder = Math.max(...items.map(i => i.sortOrder || 0), 0);
      let sortOffset = 1;
      const updates = [];

      const newItemsState = items.map(item => {
        const isGroupItem = !!item.groupId || !!item.isCombined;
        if (isGroupItem) {
          if (item.status === 'INACTIVE') {
            updates.push({ id: item.id, data: { status: 'NEW' } });
            return { ...item, status: 'NEW' };
          }
          return item; 
        }

        const w = parseFloat(item.weight) || 0;
        const q = parseFloat(item.quantity) || 1;
        const isImportant = (w > rulesConfig.heavyTotal) || (q > 0 && (w / q) > rulesConfig.heavyUnit); 

        if (isImportant && item.status === 'INACTIVE') {
          updates.push({ id: item.id, data: { status: 'NEW' } });
          return { ...item, status: 'NEW' };
        }
        if (!isImportant && item.status !== 'INACTIVE') {
          const newSortOrder = maxSortOrder + sortOffset;
          sortOffset++;
          updates.push({ id: item.id, data: { status: 'INACTIVE', sortOrder: newSortOrder } });
          return { ...item, status: 'INACTIVE', sortOrder: newSortOrder };
        }
        return item;
      });

      if (updates.length > 0) {
        setItems(newItemsState);
        await Promise.all(updates.map(u => requestsApi.updateItem(u.id, u.data)));
        notifications.show({ title: 'Фильтрация завершена', message: `Обновлено: ${updates.length}`, color: 'green' });
      } else {
        notifications.show({ message: 'Изменений нет', color: 'blue' });
      }
    } catch (e) {
      notifications.show({ title: `${e.response?.data?.error || e.message || 'Ошибка'}`, message: 'Ошибка обновления', color: 'red' });
      await fetchData();
    } finally {
      setLoading(false);
    }
  };

  // --- ПРОСМОТР ФОТО ---
  const openLocalPreview = (photos, index, itemId) => {
    setPreviewState({ opened: true, images: photos, startIndex: index, itemId: itemId });
  };

  // --- СВЕРТЫВАНИЕ ГРУПП ---
  const toggleGroup = (groupId) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    })
  };

  // === АНАЛИЗ EXCEL ===
  const handleAnalyze = async () => {
    setLoading(true);
    try {
      const data = await requestsApi.analyze(id);
      setAnalysisData(data);
      setMappingOpen(true); 
    } catch (e) { alert(e.message); } 
    finally { setLoading(false); }
  };

  // === СОХРАНЕНИЕ ЗАЯВКИ ===
  const handleSubmit = async (values) => {
    setSaving(true);
    try {
      await requestsApi.update(id, { ...values, workerId: values.managerId, clientId: values.clientId });
      notifications.show({ title: 'Сохранено', color: 'green' });
      closeDrawer();
      await fetchData();
    } catch (e) {
      notifications.show({ title: `${e.response?.data?.error || e.message || 'Ошибка'}`, message: 'Не удалось сохранить', color: 'red' });
    } finally { setSaving(false); }
  };

  // Компонент иконки для 2-5 столбцов
  const SortIcon = ({ field }) => {
    if (sortConfig.field !== field) return <IconSelector size={20} color="var(--mantine-color-gray-5)" />;
    return sortConfig.direction === 'asc' 
      ? <IconChevronUp size={20} color="var(--mantine-color-blue-6)" /> 
      : <IconChevronDown size={20} color="var(--mantine-color-blue-6)" />;
  };

  // === ПОДГОТОВКА ДАННЫХ ТАБЛИЦЫ ===
  const tableData = useMemo(() => {
    let resultItems = [...items];

    // --- ЭТАП 1: ФИЛЬТРАЦИЯ ---
    if (debouncedFilters.status || debouncedFilters.invoiceName) {
      resultItems = resultItems.filter(item => {
        if (debouncedFilters.status && item.status !== debouncedFilters.status) return false;
        if (debouncedFilters.invoiceName && !item.invoiceName?.toLowerCase().includes(debouncedFilters.invoiceName.toLowerCase())) return false;
        return true;
      });
    }

    // --- ЭТАП 2: СОРТИРОВКА ---
    resultItems.sort((a, b) => {
      
      // 🌟 ИЕРАРХИЯ (Работает только если включена группировка)
      if (isGrouped) {
        const aInactive = a.status === 'INACTIVE';
        const bInactive = b.status === 'INACTIVE';
        if (aInactive && !bInactive) return 1;
        if (!aInactive && bInactive) return -1;

        const aGroup = !!a.groupId;
        const bGroup = !!b.groupId;
        if (aGroup && !bGroup) return -1;
        if (!aGroup && bGroup) return 1;

        const aComb = !!a.isCombined;
        const bComb = !!b.isCombined;
        if (aComb && !bComb) return -1;
        if (!aComb && bComb) return 1;
      }

      // 🚀 ПОЛЬЗОВАТЕЛЬСКОЙ СОРТИРОВКА (Работает всегда: либо внутри слоев иерархии, либо на всем списке)
      if (sortConfig.field) {
        let valA = a[sortConfig.field];
        let valB = b[sortConfig.field];

        if (sortConfig.field === 'invoiceName' || sortConfig.field === 'invoiceOriginalName') {
          const strA = (valA || '').toString();
          const strB = (valB || '').toString();
          const cmp = strA.localeCompare(strB, 'ru');
          if (cmp !== 0) return sortConfig.direction === 'asc' ? cmp : -cmp;
        } else {
          valA = parseFloat(valA) || 0;
          valB = parseFloat(valB) || 0;
          if (valA !== valB) return sortConfig.direction === 'asc' ? valA - valB : valB - valA;
        }
      }

      // 📋 БАЗОВАЯ СОРТИРОВКА (Резервная)
      if (a.rowNumber !== b.rowNumber) return (a.rowNumber || 0) - (b.rowNumber || 0);
      return (a.sortOrder || 0) - (b.sortOrder || 0);
    });

    // --- ЭТАП 3: ФОРМИРОВАНИЕ СПИСКА ---
    const finalRenderList = [];

    if (isGrouped) {
      const groups = {};
      const processedGroupIds = new Set();

      resultItems.forEach(item => {
        if (item.groupId) {
          if (!groups[item.groupId]) groups[item.groupId] = [];
          groups[item.groupId].push(item);
        }
      });

      resultItems.forEach(item => {
        if (item.groupId) {
          if (!processedGroupIds.has(item.groupId)) {
            processedGroupIds.add(item.groupId);
            const groupItems = groups[item.groupId];
            
            finalRenderList.push({ type: 'GROUP_HEADER', groupId: item.groupId, items: groupItems });

            if (!collapsedGroups.has(item.groupId)) {
              groupItems.forEach(gItem => finalRenderList.push({ type: 'ITEM', data: gItem }));
            }
          }
        } else {
          finalRenderList.push({ type: 'ITEM', data: item });
        }
      });
    } else {
      resultItems.forEach(item => {
        finalRenderList.push({ type: 'ITEM', data: item });
      });
    }

    return finalRenderList;
  }, [items, collapsedGroups, debouncedFilters, sortConfig, isGrouped]);

  // === RENDER ===
  return (
    <div style={{ flex: 1, display: 'flex', height: '100%', overflow: 'hidden', backgroundColor: '#fff' }}>
      <LoadingOverlay visible={loading} />
      
      {/* ЛЕВАЯ ПАНЕЛЬ: ТАБЛИЦА ИЛИ ПРОЦЕСС */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', borderRight: '1px solid #dee2e6', position: 'relative' }}>
        
        {/* 🔥 УСЛОВНЫЙ РЕНДЕР: ПРОЦЕСС ИЛИ ТАБЛИЦА */}
        {isProcessing ? (
          <FileProcessingView 
            step={processStep} 
            progress={uploadProgress} 
            error={processError}
            fileName={requestData?.fileName || 'Загрузка...'}
          />
        ) : (
          <>
            {items.length === 0 ? (
              <Stack align="center" justify="center" h="100%" bg="gray.0">
                <ThemeIcon size={80} radius="xl" variant="white" color="gray"><IconFileSpreadsheet size={40}/></ThemeIcon>
                <Button size="md" leftSection={<IconBolt/>} onClick={handleAnalyze}>Загрузить товары</Button>
              </Stack>
            ) : ( 
              <>
                {/* ПАНЕЛЬ ИНСТРУМЕНТОВ */}
                <Box p="sm" bg="gray.0" style={{ borderBottom: '1px solid #dee2e6' }}>
                  <Group justify="space-between" align="center" wrap="nowrap">
                    <Box style={{ flexShrink: 0 }}>
                      <Group>
                        <RequestStats items={items} />
                        {selectedIds.size > 1 && (
                          <Button 
                            leftSection={<IconArrowsJoin size={16}/>} 
                            color="grape" size="xs" onClick={handleMergeItems}
                          >
                            Слить в одну ({selectedIds.size})
                          </Button>
                        )}
                      </Group>
                    </Box>
                    
                    {/* Фильтрация */}
                    <Group gap="xs" wrap="nowrap">
                      <Tooltip label="Настройка правил и фильтрации">
                        <div> 
                          {/* ВАЖНО: Убедитесь, что внутри RequestRules кнопка тоже имеет 
                            size="sm" и variant="default" (или variant="white"), 
                            чтобы совпадать с остальными.
                          */}
                          <RequestRules 
                            rules={rulesConfig} 
                            onChange={(key, val) => setRulesConfig(p => ({...p, [key]: val}))}
                            onApply={handleApplyRules}
                            loading={loading}
                            size="sm" 
                          />
                        </div>
                      </Tooltip>

                      <Divider orientation="vertical" />

                      {/* Кнопка 1: Диспетчер фото */}
                      <Button 
                        onClick={() => setPhotoManagerOpen(true)}
                        variant="default"        // Делает белую кнопку с серой рамкой (стандарт)
                        size="sm"                // Стандартный размер (высота 36px)
                        leftSection={<IconPhoto size={18}/>} // Чуть увеличил иконку под размер текста
                      >
                        Диспетчер фото
                      </Button>

                      {/* Кнопка 2: Свойства */}
                      <Button 
                        onClick={openDrawer} 
                        variant="default"        // Тоже default для единообразия
                        size="sm"                // Тоже sm
                        leftSection={<IconSettings size={18} />}
                      >
                        Свойства заявки
                      </Button>
                    </Group>
                  </Group>
                </Box>

                {/* САМА ТАБЛИЦА */}
                <ScrollArea h="100%" type="auto">
                  <Table highlightOnHover stickyHeader layout="fixed">
                    <Table.Thead style={{ zIndex: 10 }}>
                      <Table.Tr>
                        {/* 1. СТОЛБЕЦ "#" (ТУМБЛЕР ГРУППИРОВКИ) */}
                        <Table.Th w={60} ta="center">
                          <Group 
                            justify="center" gap={4} 
                            style={{ cursor: 'pointer', userSelect: 'none' }} 
                            onClick={() => setIsGrouped(!isGrouped)}
                          >
                            <Text size="sm" fw={700}>#</Text>
                            {isGrouped 
                              ? <IconLayoutList size={20} color="var(--mantine-color-blue-6)" title="По группам" /> 
                              : <IconList size={20} color="var(--mantine-color-gray-5)" title="По строкам" />
                            }
                          </Group>
                        </Table.Th>

                        <Table.Th w={100} ta="center">Фото</Table.Th>

                        {/* 2. НАИМЕНОВАНИЕ ТОВАРА */}
                        <Table.Th w={300} ta="center" style={{ 
                          borderLeft: '1px dotted gray'
                        }}>
                          <Group 
                            justify="center" gap={4} 
                            style={{ cursor: 'pointer', userSelect: 'none' }}
                          >
                            <Group 
                              justify="center" gap={4} 
                              style={{ cursor: 'pointer', userSelect: 'none' }} 
                              onClick={() => handleSort('invoiceName')}
                            >
                              <Text size="sm" fw={700}>Наименование товара</Text>
                              <SortIcon field="invoiceName"/>
                            </Group>
                            <TextInput
                              placeholder="Поиск..."
                              value={filters.invoiceName}
                              onChange={(e) => handleFilterChange('invoiceName', e.currentTarget.value)}
                              size="xs"
                              variant="filled"
                              leftSection={<IconSearch size={12} />}
                              rightSection={filters.invoiceName ? <CloseButton size="sm" onClick={() => handleFilterChange('invoiceName', '')} /> : null}
                              style={{ border: '1px solid black' }}
                            />
                          </Group>
                        </Table.Th>

                        {/* 3. НАИМЕНОВАНИЕ (CN) */}
                        <Table.Th w={200} ta="center" style={{ 
                          borderLeft: '1px dotted gray'
                        }}>
                          <Group 
                            justify="center" gap={4} 
                            style={{ cursor: 'pointer', userSelect: 'none' }} 
                            onClick={() => handleSort('invoiceOriginalName')}
                          >
                            <Text size="sm" fw={700}>Наименование (CN)</Text>
                            <SortIcon field="invoiceOriginalName" />
                          </Group>
                        </Table.Th>

                        {/* 3. КЛИЕНТСКИЙ НОМЕР */}
                        <Table.Th w={200} ta="center" style={{ 
                          borderLeft: '1px dotted gray'
                        }}>
                          <Group 
                            justify="center" gap={4} 
                            style={{ cursor: 'pointer', userSelect: 'none' }} 
                            onClick={() => handleSort('comment')}
                          >
                            <Text size="sm" fw={700}>Клиентский номер</Text>
                            <SortIcon field="comment" />
                          </Group>
                        </Table.Th>

                        {/* 4. КОЛ-ВO МЕСТ */}
                        <Table.Th w={90} ta="center" style={{ 
                          borderLeft: '1px dotted gray'
                        }}>
                          <Group 
                            justify="center" gap={4} 
                            style={{ cursor: 'pointer', userSelect: 'none' }} 
                            onClick={() => handleSort('seats')}
                          >
                            <Text size="sm" fw={700}>Мест</Text>
                            <SortIcon field="seats" />
                          </Group>
                        </Table.Th>

                        {/* 4. КОЛ-ВO */}
                        <Table.Th w={90} ta="center" style={{ 
                          borderLeft: '1px dotted gray'
                        }}>
                          <Group 
                            justify="center" gap={4} 
                            style={{ cursor: 'pointer', userSelect: 'none' }} 
                            onClick={() => handleSort('quantity')}
                          >
                            <Text size="sm" fw={700}>Кол-во</Text>
                            <SortIcon field="quantity" />
                          </Group>
                        </Table.Th>

                        {/* 5. ВЕС */}
                        <Table.Th w={90} ta="center" style={{ 
                          borderLeft: '1px dotted gray'
                        }}>
                          <Group 
                            justify="center" gap={4} 
                            style={{ cursor: 'pointer', userSelect: 'none' }} 
                            onClick={() => handleSort('weight')}
                          >
                            <Text size="sm" fw={700}>Вес</Text>
                            <SortIcon field="weight" />
                          </Group>
                        </Table.Th>

                        <Table.Th w={90} ta="center" style={{ 
                          borderLeft: '1px dotted gray'
                        }}>Статус</Table.Th>
                        <Table.Th w={150} ta="center" style={{ 
                          borderLeft: '1px dotted gray'
                        }}>Действия</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {tableData.map((row, idx) => {
                        if (row.type === 'GROUP_HEADER') {
                          const currentW = row.items.reduce((s, i) => s + (parseFloat(i.weight) || 0), 0);
                          const targetW = initialGroupWeights[row.groupId] || currentW;
                          const isValid = Math.abs(currentW - targetW) < 0.001;
                          return (
                            <GroupHeaderRow
                              key={`group-${row.groupId}`}
                              groupId={row.groupId}
                              items={row.items}
                              isCollapsed={collapsedGroups.has(row.groupId)}
                              onToggle={() => toggleGroup(row.groupId)}
                              groupColor={currentGroupStats.groupColors[row.groupId]}
                              isValid={isValid}
                              targetWeight={targetW}
                            />
                          );
                        }
                                
                        const item = row.data;
                        let groupInfo = null;
                        if (item.groupId) {
                          const currentSum = currentGroupStats.stats[item.groupId] || 0;
                          const targetSum = initialGroupWeights[item.groupId] !== undefined ? initialGroupWeights[item.groupId] : currentSum;
                          groupInfo = {
                            total: currentSum,
                            target: targetSum,
                            isValid: Math.abs(currentSum - targetSum) < 0.001,
                            color: currentGroupStats.groupColors[item.groupId]
                          };
                        }

                        return (
                          <EditableRow 
                            key={item.id} 
                            item={item} 
                            index={idx}
                            groupData={groupInfo}
                            rulesConfig={rulesConfig}
                            isSelected={selectedIds.has(item.id)}
                            
                            // Передаем функции-обработчики из родителя
                            onUpdate={handleItemUpdate}
                            onSplit={handleSplit}
                            onDelete={handleDelete}
                            onToggleSelect={toggleSelection}
                            
                            // Для фото прокидываем функцию, которая откроет модалку в родителе
                            openLocalPreview={(photos, i) => openLocalPreview(photos, i, item.id)} 
                          />
                        )
                      })}
                    </Table.Tbody>
                  </Table>
                </ScrollArea>
              </> 
            )}
          </>
        )}
      </div>

      <Drawer
        opened={drawerOpened}
        onClose={closeDrawer}
        position="right"
        size={360}
        withCloseButton={false}
        padding={0}
        styles={{
          body: { height: '100%', display: 'flex', flexDirection: 'column' }
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
          
          {/* ШАПКА ПАНЕЛИ */}
          <Group justify="space-between" p="md" pb="xs" style={{ borderBottom: '1px solid #f1f3f5' }}>
            <Text tt="uppercase" c="dimmed" fw={700} size="xs">Свойства заявки</Text>
            <ActionIcon variant="subtle" color="gray" onClick={closeDrawer}>
              <IconX size={18} />
            </ActionIcon>
          </Group>

          {/* ОСНОВНОЙ КОНТЕНТ (SCROLL) */}
          <ScrollArea style={{ flex: 1 }} px="md" py="md">
            <form id="request-form" onSubmit={form.onSubmit(handleSubmit)}>
              <Stack gap="sm">
                <TextInput label="Имя файла" {...form.getInputProps('fileName')} />
                <Select label="Статус" disabled={user.role === 'WORKER'} data={STATUS_OPTIONS} allowDeselect={false} {...form.getInputProps('status')} />
                <Select label="Приоритет" data={PRIORITY_OPTIONS} allowDeselect={false} {...form.getInputProps('priority')} />
                
                <Divider label="Ответственные" labelPosition="center" my="xs" />
                <Select label="Менеджер" disabled={user.role === 'WORKER'} data={managers} clearable searchable {...form.getInputProps('managerId')} />

                <MultiSelect 
                  label="Совместный доступ (Соавторы)" 
                  description="Кто еще из менеджеров может видеть и редактировать заявку"
                  data={managers.filter(manager => manager.value !== form.values.managerId)}
                  clearable 
                  searchable 
                  placeholder="Выберите коллег..."
                  disabled={user.role === 'WORKER'}
                  {...form.getInputProps('collaboratorIds')} 
                />

                <Select label="Клиент" data={clients} clearable searchable {...form.getInputProps('clientId')} />
                
                <Divider label="Заметки" labelPosition="center" my="xs" />
                <Textarea label="Комментарий" minRows={4} autosize {...form.getInputProps('comment')} />
                
                <Button type="submit" leftSection={<IconDeviceFloppy size={18} />} fullWidth mt="md">Сохранить изменения</Button>
              </Stack>
            </form>
          </ScrollArea>

          {/* ПОДВАЛ (ДАТЫ) */}
          <Box p="xs" bg="gray.0" style={{ borderTop: '1px solid #dee2e6' }}>
            <Stack gap={2}>
              <Group justify="space-between">
                <Text size="xs" c="dimmed">Создано:</Text>
                <Text size="xs" fw={500} c="dimmed">
                  {requestData?.createdAt ? new Date(requestData.createdAt).toLocaleString('ru-RU') : '-'}
                </Text>
              </Group>
              <Group justify="space-between">
                <Text size="xs" c="dimmed">Обновлено:</Text>
                <Text size="xs" fw={500} c="dimmed">
                  {requestData?.updatedAt ? new Date(requestData.updatedAt).toLocaleString('ru-RU') : '-'}
                </Text>
              </Group>
            </Stack>
          </Box>
        </div>
      </Drawer>

      {/* --- МОДАЛКИ --- */}
      {analysisData && (
        <MappingModal 
          opened={mappingOpen} 
          onClose={() => {
            setMappingOpen(false);
            if(isProcessing) {
              if(window.confirm("Прервать обработку?")) setIsProcessing(false);
              else setMappingOpen(true);
            }
          }}
          analysisData={analysisData} 
          onApply={handleMappingDone} 
          loading={loading || (isProcessing && processStep === 2)}
        />
      )}
      
      <PhotoManagerModal 
        opened={photoManagerOpen} onClose={() => setPhotoManagerOpen(false)}
        items={items} onSaveSuccess={fetchData} 
        groupColors={currentGroupStats.groupColors}
      />

      <ImagePreviewModal 
        opened={previewState.opened} 
        images={previewState.images}
        startIndex={previewState.startIndex} 
        onClose={() => setPreviewState(prev => ({ ...prev, opened: false }))}
        onSplit={handleSplitByPhotos}
        zIndex={400}
      />
    </div>
  );
}
