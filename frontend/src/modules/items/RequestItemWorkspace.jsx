import { useState, useEffect, useRef, useMemo } from 'react';

import { 
  Paper, Text, Stack, ScrollArea, Button, Group, Image, 
  Box, Tooltip, ActionIcon, TextInput, Textarea, Grid, 
  LoadingOverlay, Select, Badge, Loader, NumberInput,
  Menu, Timeline, Alert, Modal
} from '@mantine/core';

import { useDisclosure } from '@mantine/hooks';

import { DateInput } from '@mantine/dates';
import { 
  IconCheck, IconSearch, IconSparkles, IconDatabase, IconHelp, IconRobot, 
  IconChevronUp, IconAlertTriangle, IconInfoCircle, IconDeviceFloppy,
  IconUser, IconBan, IconArrowRight, IconMessageCircle, IconX, IconLink,
  IconAlertCircle, IconGitCommit, IconClock, IconEdit, IconCertificate, IconBrandReddit,
  IconScissors, IconChevronDown
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { requestsApi } from '../requests/api.requests';
import { productApi } from '../database/api';
import { getCachedTnved, saveCachedTnved } from './cache.tnved';

const getStatusColor = (s) => ({
  NEW: 'gray', AI_PROCESSING: 'blue', AI_PROCESSED: 'cyan', AI_LINKED: 'violet', AI_ERROR: 'red', REVIEWED: 'blue',
  DOUBTFUL: 'orange', VERIFIED: 'green', PROBLEM: 'red'
}[s] || 'gray');

// === ФУНКЦИИ ХЕЛПЕРЫ (Выносим за пределы компонента) ===
const translitMap = {
  'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'yo', 'ж': 'zh', 'з': 'z',
  'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r',
  'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'kh', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh',
  'щ': 'shch', 'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ia'
};

const stopKeywords = ['нет', 'новый', 'новая'];

function createLink(docString) {
  if (!docString) return null;
  let slug = docString.trim().toLowerCase();
  slug = slug.split('').map(c => translitMap[c] || c).join('');
  slug = slug.replace(/[./]/g, '').replace(/\s+/g, '-').replace(/[^a-z0-9-_]/g, '');
  slug = slug.replace(/-+/g, '-').replace(/^-|-$/g, '');
  return slug ? `/${slug}/` : null;
}

function getCertificateUrl(number, type) {
  if (!number) return null;
  const normalized = number.toLowerCase().trim();
  
  if (stopKeywords.some(w => normalized.includes(w))) return null;
  const path = createLink(number);
  
  if (!path) return null;
  
  if (type === 'CC') {
    return `https://сертификаты-соответствия.рус${path}`;
  }
  
  if (type === 'DC') {
    return `https://декларации-соответствия.рус${path}`;
  }
  
  return null;
}

// Простая проверка: ищет характерные элементы (ЕАЭС/РОСС/ТС, тире, точки, слэш и год в конце)
function isValidDocNumber(str) {
  if (!str) return false;
  // Регулярка проверяет наличие слэша и 2-4 цифр года в конце (например .../26 или .../2026)
  const regex = /(ЕАЭС|РОСС|ТС|RU).*([ДСC]-).*\d+\/\d{2,4}$/i;
  return regex.test(str.trim());
}
// =======================================================

export function RequestItemWorkspace({
  activeItem, formData, userRole, handleChange, onSave, 
  onOpenPreview, onOpenDbModal, externalData, onDataConsumed,
  onResetDraft, onAddComment, highlightId, errors, setErrors,
  isWarningMode, onOpenCertModal, linkedCC, linkedDC, onUnlinkCC, onUnlinkDC
}) {
  
  // Инициализация списка доп. кодов
  const [belarusCodes, setBelarusCodes] = useState(() => {
    return activeItem?.additionalCode 
      ? [{ value: activeItem.additionalCode, label: activeItem.additionalCode }] 
      : [];
  });

  const [noTariff, setNoTariff] = useState([]);
  const [isNoTariffOpen, { open: openNoTariff, close: closeNoTariff }] = useDisclosure(false);
  const [fullDescription, setFullDescription] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSplitLoading, setAiSplitLoading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);
  const [selectedAddCodeDesc, setSelectedAddCodeDesc] = useState('');
  
  const isTouched = formData?.isDirty || false;

  const viewport = useRef(null);

  // --- ВЫЧИСЛЯЕМЫЕ ДАННЫЕ ДЛЯ СЕЛЕКТОВ ---

  // 1. Объединяем все группы из обоих документов
  const allProductGroups = useMemo(() => {
    const ccProducts = linkedCC?.productGroups || linkedCC?.products || [];
    const dcProducts = linkedDC?.productGroups || linkedDC?.products || [];
    return [...ccProducts, ...dcProducts];
  }, [linkedCC, linkedDC]);

  // 2. Опции для главного селекта (Группы продукции)
  const productGroupOptions = useMemo(() => {
    return allProductGroups
      .filter(p => p.productName && p.productName !== 'Без названия')
      .map((p, idx) => ({
        value: String(p.id || `group-${idx}`), 
        label: `${p.productName} (ТН ВЭД: ${p.tnvedCodes?.[0] || '—'})`
      }));
  }, [allProductGroups]);

  // 3. Находим активную группу (Главарь всех селектов)
  const selectedProductGroup = useMemo(() => {
    if (!formData.certProductId || allProductGroups.length === 0) return null;
    
    // Ищем, приводя всё к строке для 100% совпадения
    return allProductGroups.find((p, idx) => 
      String(p.id || `group-${idx}`) === String(formData.certProductId)
    );
  }, [allProductGroups, formData.certProductId]);

  // 4. Генерируем опции для характеристик
  const charOptions = useMemo(() => {
    if (!selectedProductGroup) return { articles: [], models: [], brands: [], markings: [] };

    // Вспомогательная функция для превращения строки или массива в чистый список строк
    // Добавляем принудительный toUpperCase() для всех опций
    const parseToOptions = (data) => {
      if (!data) return [];
      
      const stringArray = Array.isArray(data) 
        ? data.map(String) 
        : String(data).split(',').map(s => s.trim());

      // 1. Фильтруем пустые и переводим в верхний регистр
      const upperCaseArray = stringArray
        .filter(Boolean)
        .map(s => s.toUpperCase());
      // 2. Убираем дубликаты
      return [...new Set(upperCaseArray)];
    };

    return {
      articles: parseToOptions(selectedProductGroup.articles),
      models: parseToOptions(selectedProductGroup.models),
      brands: parseToOptions(selectedProductGroup.brand || selectedProductGroup.brands || selectedProductGroup.trademark),
      markings: parseToOptions(selectedProductGroup.marking || selectedProductGroup.markings)
    };
  }, [selectedProductGroup]);


  //======================================================================================
  useEffect(() => {
    if (viewport.current) {
      viewport.current.scrollTo({ top: viewport.current.scrollHeight, behavior: 'smooth' });
    }
  }, [activeItem?.historyLog?.length, activeItem?.id]);

  // === ЭФФЕКТ 1: ЗАГРУЗКА ДОП. КОДОВ И ИНФОРМАЦИИ О ТН ВЭД ===
  useEffect(() => {
    const fetchCodes = async () => {
      const code = formData.tnvedCode;
      
      setErrors(prev => {
        const newErrors = { ...prev };
        delete newErrors.tnvedCode;
        delete newErrors.additionalCode;
        return newErrors;
      });
      
      setSelectedAddCodeDesc('');

      if (!code || code.length !== 10) {
        setBelarusCodes([]);
        setFullDescription('');
        setNoTariff([]); // Очищаем нетарифные меры, если код удален
        if (formData.additionalCode) handleChange('additionalCode', null);
        return;
      }

      // 1. ПРОВЕРЯЕМ КЭШ
      // Теперь мы ожидаем, что в кэше лежит ОБЪЕКТ: { options, fullDescription, noTariff }
      const cachedData = getCachedTnved(code);
      
      if (cachedData && !Array.isArray(cachedData)) {
        console.log(`📦 Loaded from Cache: ${code}`);
        setBelarusCodes(cachedData.options || []);
        setFullDescription(cachedData.fullDescription || '');
        setNoTariff(cachedData.noTariff || []);
        
        if (cachedData.options?.length === 1 && !formData.additionalCode && isTouched) {
          handleChange('additionalCode', cachedData.options[0].value);
          setSelectedAddCodeDesc(cachedData.options[0].description);
        }
        return; 
      }

      // 2. ЕСЛИ КЭША НЕТ — ДЕЛАЕМ ЗАПРОС
      setIsLoading(true);
      try {
        const response = await productApi.getAddCodes(code);
        
        if (response.success) {
          let options = [];
          
          // Извлекаем данные из корня ответа
          const fetchedFullDesc = response.fullDescription || '';
          const fetchedNoTariff = response.noTariff || [];

          setFullDescription(fetchedFullDesc);
          setNoTariff(fetchedNoTariff); // Сохраняем в стейт компонента

          // Формируем опции для селекта
          if (response.data && response.data.length > 0) {
            options = response.data.map(item => ({
              value: item.additionalCode,
              label: item.additionalCode,
              description: item.description,
              fullDescription: fetchedFullDesc // Теперь берем правильно
            }));
          } else {
            options = [{
              value: '-',
              label: '-',
              description: 'Дополнительные коды отсутствуют',
              fullDescription: fetchedFullDesc
            }];
          }

          // 🔥 СОХРАНЯЕМ В КЭШ КОМПЛЕКСНЫЙ ОБЪЕКТ
          const dataToCache = {
            options: options,
            fullDescription: fetchedFullDesc,
            noTariff: fetchedNoTariff
          };
          saveCachedTnved(code, dataToCache);

          // Обновляем UI
          setBelarusCodes(options);

          if (options.length === 1) {
            handleChange('additionalCode', options[0].value);
            setSelectedAddCodeDesc(options[0].description);
          }
        } else {
          setErrors(prev => ({ ...prev, additionalCode: 'Ошибка данных' }));
        }

      } catch (error) {
        console.error("Ошибка при загрузке кодов:", error);
        const errorMsg = error.response?.data?.error || error.message || '';
        
        if (errorMsg.includes('не найден') || error.response?.status === 404) {
          setErrors(prev => ({ ...prev, tnvedCode: 'Код не найден в базе ТН ВЭД' }));
          setBelarusCodes([]);
          setFullDescription('');
          setNoTariff([]);
        } else {
          setErrors(prev => ({ ...prev, additionalCode: 'Ошибка загрузки' }));
        }
      } finally {
        setIsLoading(false);
      }
    };

    fetchCodes();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- доп. код/обработчики привязаны к текущему вводу; иначе эффект зациклится
  }, [formData.tnvedCode, setErrors]);

  useEffect(() => {
    const selectedOption = belarusCodes.find(opt => opt.value === formData.additionalCode);
    if (selectedOption) {
        setSelectedAddCodeDesc(selectedOption.description);
    } else {
        setSelectedAddCodeDesc('');
    }
  }, [formData.additionalCode, belarusCodes]);

  // === ЭФФЕКТ 2: ВНЕШНИЕ ДАННЫЕ (ИЗ БАЗЫ) ===
  useEffect(() => {
    if (externalData) {
      const { 
        id: dbProductId, 
        name: dbProductName, 
        weightPerPiece,
        tnvedCode,
        additionalCode,
        description31,
        manufacturer,
        trademark,
        model,
        article,
        marking,
        ccNumber,
        ccDateFrom,
        ccDateTo,
        dcNumber,
        dcDateFrom,
        dcDateTo
      } = externalData;

      handleChange({
        productId: dbProductId,
        productName: dbProductName ?? '',
        netWeightPerPiece: weightPerPiece ?? null,
        
        tnvedCode: tnvedCode ?? '',
        additionalCode: additionalCode ?? '',
        description31: description31 ?? '',
        manufacturer: manufacturer ?? '',
        trademark: trademark ?? '',
        model: model ?? '',
        article: article ?? '',
        marking: marking ?? '',
        
        // Для дат лучше использовать null, чтобы календарь сбросился
        ccNumber: ccNumber ?? '',
        ccDateFrom: ccDateFrom ?? null,
        ccDateTo: ccDateTo ?? null,
        dcNumber: dcNumber ?? '',
        dcDateFrom: dcDateFrom ?? null,
        dcDateTo: dcDateTo ?? null,
      });

      if (onDataConsumed) onDataConsumed();
      notifications.show({ message: 'Данные из базы применены (пустые поля очищены)', color: 'blue' });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- handleChange/onDataConsumed пересоздаются каждый рендер
  }, [externalData]);

  const handleReset = () => {
    if (onResetDraft) onResetDraft(); 
  };

  // Конфиг для типа события (Цвет и иконка на линии времени)
  const getEventTypeConfig = (type, payload) => {
    switch (type) {
      case 'AI_ANALYSIS': 
        return { color: 'violet', icon: <IconSparkles size={16} />, title: 'Анализ ИИ' };
      case 'AI_FEEDBACK':
        return { color: payload?.corrected ? 'orange' : 'teal', icon: <IconCheck size={16} />, title: 'Обратная связь по ИИ' };
      case 'STATUS_CHANGE': {
        const isPositive = ['READY', 'VERIFIED', 'REVIEWED'].includes(payload?.newStatus);
        const isNegative = ['PROBLEM', 'DOUBTFUL'].includes(payload?.newStatus);
        const color = isPositive ? 'teal' : (isNegative ? 'red' : 'blue');
        return { color, icon: <IconGitCommit size={16} />, title: 'Смена статуса' };
      }
      case 'DATA_UPDATE': 
        return { color: 'indigo', icon: <IconEdit size={16} />, title: 'Редактирование' };
      case 'COMMENT': 
        return { color: 'gray', icon: <IconMessageCircle size={16} />, title: 'Комментарий' };
      default: 
        return { color: 'gray', icon: <IconInfoCircle size={16} />, title: 'Событие' };
    }
  };

  // Конфиг для актора (Кто совершил действие: красивый бейдж)
  const getActorBadgeConfig = (actor) => {
    switch (actor) {
      case 'MANAGER':
        return { color: 'green', icon: <IconCheck size={12} style={{ marginRight: 4 }}/>, label: 'Менеджер' };
      case 'WORKER':
        return { color: 'blue', icon: <IconUser size={12} style={{ marginRight: 4 }}/>, label: 'Декларант' };
      case 'AI':
        return { color: 'violet', icon: <IconRobot size={12} style={{ marginRight: 4 }}/>, label: 'Нейросеть' };
      default:
        return { color: 'gray', icon: <IconInfoCircle size={12} style={{ marginRight: 4 }}/>, label: 'Система' };
    }
  };

  // === РУЧНОЙ ВЫЗОВ ИИ ===
  const handleAskAI = async () => {
    setAiLoading(true);
    try {
      const response = await requestsApi.classifyItem(activeItem.id);
      const aiData = response.data || response;
      if (!aiData.success) throw new Error(aiData.error || 'Не удалось запустить анализ');
      notifications.show({
        title: 'Классификация запущена',
        message: 'Результат появится в карточке автоматически',
        color: 'violet'
      });
    } catch (e) {
      notifications.show({
        title: 'Ошибка ИИ',
        message: e.response?.data?.error || e.message,
        color: 'red'
      });
    } finally {
      setAiLoading(false);
    }
  };

  const handleAiSplit = async () => {
    if (!window.confirm('Разделить эту позицию с помощью ИИ? Названия, фотографии, вес и количество будут перераспределены.')) return;

    setAiSplitLoading(true);
    try {
      const result = await requestsApi.aiSplitItem(activeItem.id);
      notifications.show({
        title: result.splitHappened ? 'Позиция разделена' : 'Разделение не требуется',
        message: result.splitHappened
          ? `Создано частей: ${result.count}`
          : (result.message || 'ИИ определил один товар'),
        color: result.splitHappened ? 'blue' : 'gray'
      });
    } catch (e) {
      notifications.show({
        title: 'Ошибка AI-разделения',
        message: e.response?.data?.error || e.message,
        color: 'red'
      });
    } finally {
      setAiSplitLoading(false);
    }
  };

  // === АНАЛИЗ НЕТАРИФНЫХ МЕР И КОРРЕКТИРОВКА 31 ПОЛЯ ===
  const handleAnalyzeMeasures = async () => {
    setAiLoading(true);
    try {
      // 1. Формируем строку нетарифных мер точно так же, как в твоем console.log
      const measuresText = noTariff && noTariff.length > 0
        ? noTariff.map(item => `${item.measureType} (${item.productDescription})`).join(';\n')
        : 'Нет данных о нетарифных мерах';

      // 2. Собираем полный payload для отправки на бэкенд
      const payload = {
        itemId: activeItem.id,
        productName: formData.productName,
        description31: formData.description31,
        fullCodeDescription: fullDescription,
        measuresText: measuresText
      };

      // 3. Отправляем данные на бэкенд (метод нужно будет добавить в requestsApi)
      const response = await requestsApi.analyzeMeasures(payload);
      const aiData = response.data || response;
      
      // Проверяем наличие ответа от ИИ
      if (!aiData.suggestions || aiData.suggestions.length === 0) {
        throw new Error("ИИ не вернул варианты корректировки");
      }
      
      const suggestion = aiData.suggestions[0];

      console.log("ИИ предложил для 31 графы:", suggestion.box_31);
      console.log("Обоснование ИИ:", suggestion.justification);

      // 4. Обновляем состояние формы идеальным описанием для 31-й графы
      handleChange({
        description31: suggestion.box_31, // Сюда прилетит "очищенное" описание без триггеров
      });
      
      notifications.show({ 
        title: 'Анализ завершен', 
        message: 'Описание 31-й графы оптимизировано под нетарифные меры', 
        color: 'violet' 
      });

    } catch (e) {
      notifications.show({ 
        title: 'Ошибка анализа мер', 
        message: e.message, 
        color: 'red' 
      });
    } finally {
      setAiLoading(false);
    }
  };

  // --- ОТВЯЗКА ТОВАРА (Локально, до сохранения) ---
  const handleUnlink = () => {
    // 1. Обновляем стейт формы через умный handleChange
    handleChange({
      productId: null, 
      productName: activeItem.invoiceName || '',
      tnvedCode: '',
      additionalCode: '',
      description31: '',
      manufacturer: '',
      trademark: '',
      model: '',
      article: '',
      marking: '',
      ccNumber: '',
      ccDateFrom: null,
      ccDateTo: null,
      dcNumber: '',
      dcDateFrom: null,
      dcDateTo: null
    });
    
    // 2. Подсказываем пользователю, что это еще нужно сохранить
    notifications.show({ 
      title: 'Связь разорвана', 
      message: 'Появились несохраненные изменения. Нажмите "Сохранить" (иконка дискеты) для применения.', 
      color: 'yellow',
      autoClose: 6000
    });
  };

  const handleSaveClick = (status) => {
    if (!onSave) {
        console.error("onSave prop is missing!");
        notifications.show({ title: 'Ошибка', message: 'Функция сохранения не подключена', color: 'red' });
        return;
    }

    setProcessing(true);
    
    // Передаем весь объект formData (включая черновики)
    const payload = {
      ...formData,
      productId: formData.productId,
      updatedAt: new Date().toISOString() // Обновляем дату изменения
    };

    onSave(status, payload).finally(() => setProcessing(false));
  };

  const handleSendComment = async () => {
    if (!commentText.trim()) return;
    
    setSendingComment(true);
    try {
      if (onAddComment) {
        await onAddComment(commentText); 
        setCommentText(''); 
      }
    } catch (e) {
      console.error(e);
      notifications.show({ title: 'Ошибка', message: 'Не удалось отправить', color: 'red' });
    } finally {
      setSendingComment(false);
    }
  };

  if (!activeItem || !formData) return <Stack align="center" justify="center" h="100%" c="dimmed"><Text>Выберите позицию</Text></Stack>;

  const statusColor = getStatusColor(activeItem.status);

  const isManagerOrAdmin = ['MANAGER', 'ADMIN'].includes(userRole);
  const isWorkerOrManager = ['WORKER', 'MANAGER', 'ADMIN'].includes(userRole);

  const showReviewed = isWorkerOrManager && !['REVIEWED', 'VERIFIED', 'PROBLEM'].includes(activeItem.status);
  const showDoubtful = isWorkerOrManager && !['DOUBTFUL', 'VERIFIED', 'PROBLEM'].includes(activeItem.status);
  const showVerified = isManagerOrAdmin && activeItem.status !== 'VERIFIED';
  const showProblem = isManagerOrAdmin && activeItem.status !== 'PROBLEM';

  const isYellowError = !!(errors.additionalCode && isWarningMode);

  return (
    <>
      <div style={{ height: '100%', display: 'flex', overflow: 'hidden', backgroundColor: '#f8f9fa' }}>
        
        {/* ЛЕВАЯ КОЛОНКА */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, borderRight: '1px solid #dee2e6' }}>
          
          {/* ШАПКА */}
          <Paper p="lg" radius={0} bg="white" style={{ borderBottom: '1px solid #dee2e6', zIndex: 10 }}>
            <Group align="flex-start" wrap="nowrap" gap="xl">
              
              <div 
                style={{ width: 100, height: 100, borderRadius: 8, overflow: 'hidden', border: '1px solid #e9ecef', flexShrink: 0, backgroundColor: '#f8f9fa', cursor: 'zoom-in', position: 'relative' }} 
                onClick={() => onOpenPreview(0)}
              > 
                {activeItem.photos?.[0] ? (
                  <Image src={activeItem.photos[0]} w="100%" h="100%" fit="contain" />
                ) : (
                  <Stack align="center" justify="center" h="100%" c="dimmed" gap={4}>
                    <IconSearch size={24} style={{ opacity: 0.5 }}/>
                  </Stack>
                )}
                {activeItem.photos?.length > 1 && (
                    <Badge size="xs" variant="filled" color="dark" style={{ position: 'absolute', bottom: 4, right: 4, opacity: 0.8 }}>
                      +{activeItem.photos.length - 1}
                    </Badge>
                  )}
              </div>

              <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
                <Group>
                  <Badge variant="light" color="gray" size="sm">ID Позиции: {activeItem.id}</Badge>
                  <Badge color={statusColor} variant="filled" size="sm">{activeItem.status}</Badge>
                  {isTouched && (<Badge variant="dot" color="orange" size="sm">Есть изменения</Badge>)}
                </Group>

                <Text size="md" fw={700} lh={1.2} mt={4} lineClamp={2}>
                  {activeItem.invoiceName || 'Нет названия в инвойсе'}
                </Text>
                <Text size="xs" c="dimmed" lineClamp={1}>
                  {activeItem.invoiceOriginalName || 'Нет оригинального названия'}
                </Text>

                <Group gap="xs" mt="auto">
                  <Badge variant="outline" color="gray" size="xs">Кол-во: {activeItem.quantity || 0} шт</Badge>
                  <Badge variant="outline" color="gray" size="xs">Вес брутто: {activeItem.weight || 0} кг</Badge>
                  
                  {formData.productId ? (
                    <Badge variant="light" color="blue" size="xs" leftSection={<IconDatabase size={10}/>}>
                      Товар из базы (ID: {formData.productId})
                    </Badge>
                  ) : (
                    <Badge variant="light" color="violet" size="xs" leftSection={<IconSparkles size={10}/>}>
                      Новый паттерн / AI
                    </Badge>
                  )}
                </Group>
              </Stack>

              <Stack gap="xs">
                  {['WORKER', 'MANAGER', 'ADMIN'].includes(userRole) && (
                    <Menu shadow="md" width={230} position="bottom-end">
                      <Menu.Target>
                        <Button
                          variant="light"
                          color="violet"
                          size="xs"
                          leftSection={<IconRobot size={14}/>}
                          rightSection={<IconChevronDown size={14}/>}
                          loading={aiLoading || aiSplitLoading}
                        >
                          AI-действия
                        </Button>
                      </Menu.Target>
                      <Menu.Dropdown>
                        <Menu.Item
                          leftSection={<IconSparkles size={14}/>}
                          disabled={activeItem.isCombined || ['AI_PROCESSING', 'VERIFIED'].includes(activeItem.status)}
                          onClick={handleAskAI}
                        >
                          Классифицировать позицию
                        </Menu.Item>
                        <Menu.Item
                          leftSection={<IconScissors size={14}/>}
                          disabled={['AI_PROCESSING', 'VERIFIED'].includes(activeItem.status)}
                          onClick={handleAiSplit}
                        >
                          Разделить позицию ИИ
                        </Menu.Item>
                      </Menu.Dropdown>
                    </Menu>
                  )}
                  {userRole === 'ADMIN' && (
                    <Button
                      variant="light"
                      color="violet"
                      size="xs"
                      leftSection={<IconSparkles size={14}/>}
                      loading={aiLoading || isLoading}
                      onClick={() => {
                        console.log("Название продукта:", formData.productName);
                        console.log("Описание из 31 поля:", formData.description31);
                        console.log("Официальное описание кода ТНВЭД:", fullDescription);
                        
                        // Мапим абсолютно все элементы, соединяя тип меры и её описание
                        const measuresText = noTariff && noTariff.length > 0
                          ? noTariff.map(item => `${item.measureType} (${item.productDescription})`).join(';\n')
                          : 'Нет данных о нетарифных мерах';

                        console.log("Меры нетарифного регулирования:", measuresText);
                        handleAnalyzeMeasures();
                        // handleAskAI();
                      }}
                    >
                    Улучшить графу 31
                    </Button>
                  )}
                  <Button
                    variant="light"
                    color="blue"
                    size="xs"
                    leftSection={<IconDatabase size={14}/>}
                    onClick={() => {
                      onOpenDbModal({ name: activeItem.invoiceName });
                      console.log("Открываем базу для:", activeItem.invoiceName);
                    }}
                  >
                    Взять из базы
                  </Button>
                  {/* 🔥 КНОПКА ОТВЯЗКИ */}
                  {/* Показываем её ТОЛЬКО если в текущей форме есть привязанный товар */}
                  {formData.productId && (
                    <Button 
                      variant="light" 
                      color="red" 
                      size="xs" 
                      leftSection={<IconBan size={14}/>} 
                      onClick={handleUnlink}
                    >
                      Отвязать товар
                    </Button>
                  )}
              </Stack>
            </Group>
          </Paper>

          {/* ФОРМА */}
          <ScrollArea style={{ flex: 1, backgroundColor: 'var(--mantine-color-gray-0)' }}>
            <Box p="lg" mx="auto">
              <LoadingOverlay visible={processing} />
              
              <Stack gap="md">
                {/* === БЛОК 1: КОД И НАЗВАНИЕ === */}
                <Paper withBorder p="md" radius="md" shadow="xs">
                  <Group mb="sm" justify="space-between">
                    <Text size="sm" fw={700} tt="uppercase" c="dimmed">1. Классификация и Названия</Text>
                  </Group>
                  <Grid gutter="md">

                    {/* Код ТН ВЭД */}
                    <Grid.Col span={4}>
                      <TextInput 
                        label="Код ТН ВЭД" 
                        required placeholder="0000 00 000 0"
                        value={formData.tnvedCode || ''}
                        onChange={(e) => handleChange('tnvedCode', e.target.value)}
                        error={errors.tnvedCode}
                        styles={{ input: { fontWeight: 700, fontFamily: 'monospace', fontSize: 16 } }}
                        rightSection={errors.tnvedCode ? <IconAlertCircle size={16} color="red" /> : null}
                      />
                    </Grid.Col>
                    
                    {/* Дополнительный код (Беларусь) */}
                    <Grid.Col span={8} style={{ display: 'none' }}>
                      <Tooltip 
                        label={selectedAddCodeDesc} 
                        position="top-start" 
                        multiline 
                        w={300} 
                        withArrow
                        disabled={!selectedAddCodeDesc} 
                        transitionProps={{ duration: 200, transition: 'fade' }}
                      >
                        <Select
                          label="Доп. код (РБ)"
                          placeholder={isLoading ? "Загрузка..." : "Выберите код"}
                          data={belarusCodes}
                          value={formData.additionalCode}
                          onChange={(val) => handleChange('additionalCode', val)}
                          error={errors.additionalCode} 
                          disabled={isLoading || (belarusCodes.length === 1 && belarusCodes[0].value === '-')}
                          searchable
                          
                          /* Стилизация под "мягкую" валидацию */
                          styles={(theme) => ({
                            input: {
                              borderColor: isYellowError ? theme.colors.yellow[6] : undefined,
                              backgroundColor: isYellowError ? theme.colors.yellow[0] : undefined,
                              transition: 'all 0.2s ease',
                              fontWeight: isYellowError ? 500 : undefined,
                              '&:focus': {
                                borderColor: isYellowError ? theme.colors.yellow[7] : undefined,
                              },
                            },
                            error: {
                              color: isYellowError ? theme.colors.yellow[9] : theme.colors.red[6],
                              fontWeight: isYellowError ? 600 : 400,
                            }
                          })}

                          filter={({ options, search }) => {
                            const query = search.toLowerCase().trim();
                            return (options || []).filter((opt) => 
                              opt.label.toLowerCase().includes(query) || 
                              opt.description?.toLowerCase().includes(query)
                            );
                          }}
                          
                          comboboxProps={{ width: 600, position: 'bottom-start' }}
                          
                          renderOption={({ option }) => (
                            <Group wrap="nowrap" align="flex-start" gap="xs">
                              <Text size="sm" fw={700} style={{ minWidth: 40 }}>{option.value}</Text>
                              <Text size="xs" c="dimmed" style={{ whiteSpace: 'normal', lineHeight: 1.3 }}>
                                {option.description}
                              </Text>
                            </Group>
                          )}
                          
                          clearable={belarusCodes.length > 1} 
                          
                          rightSection={
                            isLoading ? <Loader size="xs" />
                            : isYellowError ? <IconAlertCircle size={18} color="orange" stroke={2.5} /> 
                            : errors.additionalCode ? <IconAlertCircle size={16} color="red" />
                            : selectedAddCodeDesc ? <IconInfoCircle size={16} style={{ opacity: 0.5, cursor: 'help' }} />
                            : null
                          }
                        />
                      </Tooltip>
                      {selectedAddCodeDesc && !errors.additionalCode && (
                        <Text size="xs" c="dimmed" mt={4} lineClamp={2}>{selectedAddCodeDesc}</Text>
                      )}
                    </Grid.Col>
                    
                    {/* Описание кода ТНВЭД */}
                    <Grid.Col span={8}>
                      <Textarea 
                        label={
                          <Group gap="xs" align="center" justify="space-between">
                            <span>Описание кода ТН ВЭД</span>
                            {/* Кнопка показывается только если есть нетарифные меры */}
                            {noTariff && noTariff.length > 0 && (
                              <ActionIcon 
                                variant="light" 
                                color="blue" 
                                size="sm" 
                                radius="xl"
                                title="Меры нетарифного регулирования"
                                onClick={(e) => {
                                  e.preventDefault();
                                  openNoTariff();
                                }}
                              >
                                <IconBrandReddit size={20} />
                              </ActionIcon>
                            )}
                          </Group>
                        }
                        value={fullDescription || ''}
                        readOnly 
                        variant="filled"
                        autosize
                        minRows={2}
                        maxRows={6}
                        placeholder="Здесь появится описание после ввода кода..."
                      />
                    </Grid.Col>

                    {/* наименование на русском */}
                    <Grid.Col span={6}>
                      <TextInput 
                        label="Наименование (RU) для Гр. 31" 
                        value={formData.productName ?? formData.invoiceName ?? ''}
                        onChange={(e) => handleChange('productName', e.target.value)}
                        error={errors.productName}
                      />
                    </Grid.Col>

                    {/* Оригинальное наименование */}
                    <Grid.Col span={6}>
                      <TextInput 
                        label="Оригинальное наименование" 
                        placeholder="Китайский/Английский"
                        value={formData.originalName ?? formData.invoiceOriginalName ?? ''}
                        onChange={(e) => handleChange('originalName', e.target.value)}
                      />
                    </Grid.Col>

                    {/* Описание (Гр. 31) */}
                    <Grid.Col span={12}>
                      <Textarea 
                        label="Описание (Гр. 31)" 
                        minRows={3} autosize
                        value={formData.description31 || ''}
                        onChange={(e) => handleChange('description31', e.target.value)}
                        styles={{
                          input: { textTransform: 'uppercase' } // 🔥 Вся магия здесь
                        }}
                        error={errors.description31}
                      />
                    </Grid.Col>
                  </Grid>
                </Paper>

                {/* === БЛОК 2: ХАРАКТЕРИСТИКИ === */}
                <Paper withBorder p="md" radius="md" shadow="xs">
                  
                  <Text size="sm" fw={700} tt="uppercase" c="dimmed">2. Характеристики</Text>

                  {/* 🔥 УМНАЯ ГРУППА ПРОДУКЦИИ: Показываем только если есть связанный сертификат и в нем есть данные о группах/продуктах */}
                  {allProductGroups.length > 0 && productGroupOptions.length > 0 && (
                    <Box mb="md" p="sm" bg="blue.0" style={{ borderRadius: 8 }}>
                      <Select 
                        label="Группа продукции из привязанных документов"
                        placeholder="Выберите продукцию, чтобы разблокировать артикулы..."
                        data={productGroupOptions}
                        
                        // 🔥 ИСПРАВЛЕНИЕ: Приводим текущее значение formData.certProductId к строке
                        value={formData.certProductId ? String(formData.certProductId) : null} 
                        
                        onChange={(val) => {
                          handleChange('certProductId', val);
                          handleChange('trademark', '');
                          handleChange('marking', '');
                          handleChange('article', '');
                          handleChange('model', '');
                        }}
                        searchable
                        clearable
                        color="blue"
                        styles={{ label: { color: 'var(--mantine-color-blue-9)', fontWeight: 600 } }}
                      />
                    </Box>
                  )}

                  <Grid>
                    <Grid.Col span={4}>
                      <TextInput
                        label="Производитель"
                        value={formData.manufacturer || ''}
                        styles={{
                          input: { textTransform: 'uppercase' } // 🔥 Вся магия здесь
                        }}
                        onChange={(e) => handleChange('manufacturer', e.target.value)}
                      />
                    </Grid.Col>

                    <Grid.Col span={4}>
                      {/* ТОРГОВАЯ МАРКА (БРЕНД) */}
                      {charOptions.brands.length > 0 ? (
                        <Select 
                          label="Торговая марка"
                          placeholder="Выберите марку"
                          data={charOptions.brands}
                          value={formData.trademark || null}
                          onChange={(val) => handleChange('trademark', val)}
                          searchable clearable
                        />
                      ) : (
                        <TextInput
                          label="Торговая марка"
                          value={formData.trademark || ''}
                          onChange={(e) => handleChange('trademark', e.target.value)}
                          styles={{
                            input: { textTransform: 'uppercase' } // 🔥 Вся магия здесь
                          }}
                        />
                      )}
                    </Grid.Col>

                    <Grid.Col span={4}>
                      {/* МАРКИРОВКА */}
                      {charOptions.markings.length > 0 ? (
                        <Select 
                          label="Маркировка"
                          placeholder="Выберите маркировку"
                          data={charOptions.markings}
                          value={formData.marking || null}
                          onChange={(val) => handleChange('marking', val)}
                          searchable clearable
                        />
                      ) : (
                        <TextInput
                          label="Маркировка"
                          value={formData.marking || ''}
                          onChange={(e) => handleChange('marking', e.target.value)}
                          styles={{
                            input: { textTransform: 'uppercase' } // 🔥 Вся магия здесь
                          }}
                        />
                      )}
                    </Grid.Col>

                    <Grid.Col span={4}>
                      {/* АРТИКУЛ */}
                      {charOptions.articles.length > 0 ? (
                        <Select 
                          label="Артикул"
                          placeholder="Выберите артикул"
                          data={charOptions.articles}
                          value={formData.article || null}
                          onChange={(val) => handleChange('article', val)}
                          searchable clearable
                          nothingFoundMessage="В этой группе нет артикулов"
                        />
                      ) : (
                        <TextInput
                          label="Артикул"
                          value={formData.article || ''}
                          onChange={(e) => handleChange('article', e.target.value)}
                          styles={{
                            input: { textTransform: 'uppercase' } // 🔥 Вся магия здесь
                          }}
                        />
                      )}
                    </Grid.Col>

                    <Grid.Col span={4}>
                      {/* МОДЕЛЬ */}
                      {charOptions.models.length > 0 ? (
                        <Select 
                          label="Модель"
                          placeholder="Выберите модель"
                          data={charOptions.models}
                          value={formData.model || null}
                          onChange={(val) => handleChange('model', val)}
                          searchable clearable
                        />
                      ) : (
                        <TextInput
                          label="Модель"
                          value={formData.model || ''}
                          onChange={(e) => handleChange('model', e.target.value)}
                          styles={{
                            input: { textTransform: 'uppercase' } // 🔥 Вся магия здесь
                          }}
                        />
                      )}
                    </Grid.Col>

                    <Grid.Col span={4}>
                      <NumberInput label="Вес 1 шт" value={formData.netWeightPerPiece ?? ''} onChange={(val) => handleChange('netWeightPerPiece', val)} />
                    </Grid.Col>
                  </Grid>
                </Paper>

                {/* === БЛОК 3: ДОКУМЕНТЫ === */}
                <Paper withBorder p="md" radius="md" shadow="xs">
                  <Group justify="space-between" mb="sm">
                    <Text size="sm" fw={700} tt="uppercase" c="dimmed" mb="sm">3. Документы</Text>
                    
                    <Group gap="xs">
                      {/* Бейджик для Сертификата */}
                      {linkedCC && (
                        <Badge 
                          color="green" 
                          variant="light"
                          style={{ paddingRight: 3 }}
                          rightSection={
                            <ActionIcon size="xs" color="green" radius="xl" variant="subtle" onClick={onUnlinkCC}>
                              <IconX size={12} />
                            </ActionIcon>
                          }
                        >
                          СС: {linkedCC.number}
                        </Badge>
                      )}

                      {/* Бейджик для Декларации */}
                      {linkedDC && (
                        <Badge 
                          color="blue" 
                          variant="light"
                          style={{ paddingRight: 3 }}
                          rightSection={
                            <ActionIcon size="xs" color="blue" radius="xl" variant="subtle" onClick={onUnlinkDC}>
                              <IconX size={12} />
                            </ActionIcon>
                          }
                        >
                          ДС: {linkedDC.number}
                        </Badge>
                      )}
                    </Group>
                  </Group>

                  {/* СЕРТИФИКАТЫ */}
                  <Grid>
                    <Grid.Col span={4}>
                      {/* Оборачиваем поле и внешнюю кнопку в Group */}
                      <Group wrap="nowrap" gap="xs" align="flex-end">
                        <TextInput 
                          style={{ flex: 1 }} // Позволяем полю занять всё доступное место
                          label="№ Сертификата" 
                          value={formData.ccNumber || ''} 
                          styles={{
                            input: { textTransform: 'uppercase' } // 🔥 Вся магия здесь
                          }}
                          onChange={(e) => handleChange('ccNumber', e.target.value)} 
                          rightSection={
                            <Tooltip label="Привязать сертификат из базы" withArrow>
                              <ActionIcon 
                                onClick={() => onOpenCertModal('CERTIFICATE', formData.ccNumber)}
                                color="green"
                                variant="light"
                              >
                                <IconLink size={18} />
                              </ActionIcon>
                            </Tooltip>
                          }
                        />
                        {/* Кнопка-ссылка появляется только если текст похож на номер и функция выдала URL */}
                        {isValidDocNumber(formData.ccNumber) && getCertificateUrl(formData.ccNumber, 'CC') && (
                          <Tooltip label="Открыть в реестре сертификатов" withArrow>
                            <ActionIcon 
                              component="a" 
                              href={getCertificateUrl(formData.ccNumber, 'CC')} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              color="green" 
                              variant="light"
                              size={36} // Задаем высоту, чтобы идеально совпадало с TextInput
                            >
                              <IconCertificate size={18}/>
                            </ActionIcon>
                          </Tooltip>
                        )}
                      </Group>
                    </Grid.Col>
                    <Grid.Col span={4}>
                      <DateInput valueFormat="DD.MM.YYYY" label="Дата от" value={formData.ccDateFrom ? new Date(formData.ccDateFrom) : null} onChange={(val) => handleChange('ccDateFrom', val)} clearable />
                    </Grid.Col>
                    <Grid.Col span={4}>
                      <DateInput valueFormat="DD.MM.YYYY" label="Дата до" value={formData.ccDateTo ? new Date(formData.ccDateTo) : null} onChange={(val) => handleChange('ccDateTo', val)} clearable />
                    </Grid.Col>
                  </Grid>

                  {/* ДЕКЛАРАЦИИ */}
                  <Grid mt="sm">
                    <Grid.Col span={4}>
                      <Group wrap="nowrap" gap="xs" align="flex-end">
                        <TextInput 
                          style={{ flex: 1 }}
                          label="№ Декларации"
                          styles={{
                            input: { textTransform: 'uppercase' } // 🔥 Вся магия здесь
                          }}
                          value={formData.dcNumber || ''} 
                          onChange={(e) => handleChange('dcNumber', e.target.value)} 
                          rightSection={
                            <Tooltip label="Привязать декларацию из базы" withArrow>
                              <ActionIcon 
                                onClick={() => onOpenCertModal('DECLARATION', formData.dcNumber)}
                                color="blue"
                                variant="light"
                              >
                                <IconLink size={18} />
                              </ActionIcon>
                            </Tooltip>
                          }
                        />
                        {/* То же самое для декларации (используем 'DC') */}
                        {isValidDocNumber(formData.dcNumber) && getCertificateUrl(formData.dcNumber, 'DC') && (
                          <Tooltip label="Открыть в реестре деклараций" withArrow>
                            <ActionIcon 
                              component="a" 
                              href={getCertificateUrl(formData.dcNumber, 'DC')} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              color="blue" 
                              variant="light"
                              size={36} 
                            >
                              <IconCertificate size={18} />
                            </ActionIcon>
                          </Tooltip>
                        )}
                      </Group>
                    </Grid.Col>
                    <Grid.Col span={4}>
                      <DateInput valueFormat="DD.MM.YYYY" label="Дата от" value={formData.dcDateFrom ? new Date(formData.dcDateFrom) : null} onChange={(val) => handleChange('dcDateFrom', val)} clearable />
                    </Grid.Col>
                    <Grid.Col span={4}>
                      <DateInput valueFormat="DD.MM.YYYY" label="Дата до" value={formData.dcDateTo ? new Date(formData.dcDateTo) : null} onChange={(val) => handleChange('dcDateTo', val)} clearable />
                    </Grid.Col>
                  </Grid>
                </Paper>
              </Stack>
            </Box>
          </ScrollArea>

          {/* ПОДВАЛ */}
          <Paper p="md" radius={0} bg="white" style={{ borderTop: '1px solid #dee2e6', zIndex: 10 }}>
            <Group justify="space-between">
              <Button variant="gradient" gradient={{ from: 'orange', to: 'red' }} size="xs" disabled={!isTouched} onClick={handleReset}>
                Сбросить
              </Button>

              <Group gap="sm">
                {(userRole === 'MANAGER' || userRole === 'ADMIN') && (
                  <Tooltip label="Сохранить (без смены статуса)">
                    <ActionIcon variant="default" size={36} radius="md" disabled={!isTouched} onClick={() => handleSaveClick(activeItem.status)} loading={processing}>
                      <IconDeviceFloppy size={20}/>
                    </ActionIcon>
                  </Tooltip>
                )}

                <Menu shadow="md" width={220} position="top-end" withArrow>
                  <Menu.Target>
                    <Button color="blue" disabled={activeItem.status === 'VERIFIED' || activeItem.isCombined} loading={processing} rightSection={<IconChevronUp size={18} />}>
                      Сменить статус
                    </Button>
                  </Menu.Target>
                  <Menu.Dropdown>
                    {showReviewed && (
                      <Menu.Item leftSection={<IconCheck size={16}/>} color="blue" onClick={() => handleSaveClick('REVIEWED')}>
                        Подтвердить
                      </Menu.Item>
                    )}
                    {showDoubtful && (
                      <Menu.Item leftSection={<IconHelp size={16}/>} color="orange" onClick={() => handleSaveClick('DOUBTFUL')}>
                        Сомнение
                      </Menu.Item>
                    )}
                    {(showVerified || showProblem) && (showReviewed || showDoubtful) && (
                      <Menu.Divider />
                    )}
                    {showVerified && (
                      <Menu.Item leftSection={<IconCheck size={16}/>} color="green" onClick={() => handleSaveClick('VERIFIED')}>
                        Верифицировать
                      </Menu.Item>
                    )}
                    {showProblem && (
                      <Menu.Item leftSection={<IconAlertTriangle size={16}/>} color="red" onClick={() => handleSaveClick('PROBLEM')}>
                        Не декларировать
                      </Menu.Item>
                    )}
                  </Menu.Dropdown>
                </Menu>
              </Group>
            </Group>
          </Paper>
        </div>

        {/* ПРАВАЯ КОЛОНКА */}
        <Paper style={{ width: 380, display: 'flex', flexDirection: 'column', zIndex: 5, borderLeft: '1px solid #dee2e6' }} radius={0}>
          <Box p="md" style={{ borderBottom: '1px solid #f1f3f5' }}>
            <Group justify="space-between">
                <Group gap="xs">
                  <IconClock size={16} color="gray" />
                  <Text size="sm" fw={700}>Хронология</Text>
                </Group>
                <Badge size="xs" variant="light" color="gray">{activeItem.historyLog.length}</Badge>
            </Group>
          </Box>

          <ScrollArea style={{ flex: 1, backgroundColor: '#f8f9fa' }} p="md" viewportRef={viewport}>
            {(!activeItem.historyLog || activeItem.historyLog.length === 0) ? (
              <Text size="sm" c="dimmed" ta="center" mt="xl">Нет записей</Text>
            ) : (
              <Timeline bulletSize={26} lineWidth={2} reverseActive>
                {activeItem.historyLog.map((entry) => {
                  // Получаем два независимых конфига
                  const eventConfig = getEventTypeConfig(entry.type, entry.payload);
                  const actorConfig = getActorBadgeConfig(entry.actor);
                  
                  const dateObj = new Date(entry.createdAt);
                  const date = dateObj.toLocaleDateString();
                  const time = dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                  const isNew = entry.id === highlightId;

                  // Имя автора или его роль (если имя не передано)
                  const displayName = entry.actorName || actorConfig.label;

                  return (
                    <Timeline.Item 
                      key={entry.id} 
                      bullet={eventConfig.icon} 
                      color={eventConfig.color}
                      className={isNew ? "flash-new-item" : ""}
                      style={{ 
                        padding: '8px', 
                        borderRadius: '8px', 
                        transition: 'background-color 0.3s ease',
                        backgroundColor: isNew ? 'var(--mantine-color-gray-0)' : 'transparent' // Легкий фон для новых
                      }}
                    >
                      {/* ЗАГОЛОВОК СОБЫТИЯ */}
                      <Group justify="space-between" align="flex-start" wrap="nowrap" mb={8}>
                        <div>
                          <Text size="sm" fw={600} c="dark.8" lh={1.2}>
                            {entry.title || eventConfig.title}
                          </Text>
                          <Text size="xs" c="dimmed" mt={4}>
                            {date} в {time}
                          </Text>
                        </div>

                        {/* БЕЙДЖ АВТОРА */}
                        <Badge 
                          size="xs" 
                          variant="light" 
                          color={actorConfig.color}
                          style={{ flexShrink: 0, display: 'flex', alignItems: 'center' }}
                        >
                          {actorConfig.icon}
                          {displayName}
                        </Badge>
                      </Group>

                      {/* ТЕКСТОВЫЙ КОНТЕНТ (если есть) */}
                      {entry.content && (
                        <Text size="sm" mb={8} style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5, color: 'var(--mantine-color-gray-7)' }}>
                          {entry.content}
                        </Text>
                      )}

                      {/* ПЕЙЛОАД: СМЕНА СТАТУСА */}
                      {entry.type === 'STATUS_CHANGE' && entry.payload && (
                        <Group gap="xs" mt={4} align="center">
                          <Badge size="xs" variant="outline" color="gray" style={{ textDecoration: 'line-through' }}>
                            {entry.payload.oldStatus}
                          </Badge>
                          <IconArrowRight size={14} color="var(--mantine-color-gray-5)" />
                          <Badge size="xs" color={getStatusColor(entry.payload.newStatus)} variant="filled">
                            {entry.payload.newStatus}
                          </Badge>
                        </Group>
                      )}

                      {/* ПЕЙЛОАД: ИЗМЕНЕНИЕ ДАННЫХ */}
                      {entry.type === 'DATA_UPDATE' && entry.payload?.changes && (
                        <Paper withBorder p="xs" radius="sm" bg="gray.0">
                          <Stack gap={4}>
                            {Object.entries(entry.payload.changes).map(([field, vals]) => (
                              <Text key={field} size="xs" c="dimmed" style={{ wordBreak: 'break-word' }}>
                                <span style={{ fontWeight: 600, color: 'var(--mantine-color-dark-4)' }}>{field}:</span>{' '}
                                <span style={{ textDecoration: 'line-through' }}>{vals.old || '—'}</span>{' '}
                                <IconArrowRight size={10} style={{ verticalAlign: 'middle', margin: '0 2px' }}/>{' '}
                                <span style={{ color: 'var(--mantine-color-blue-7)', fontWeight: 500 }}>{vals.new || '—'}</span>
                              </Text>
                            ))}
                          </Stack>
                        </Paper>
                      )}

                      {/* ПЕЙЛОАД: АНАЛИЗ ИИ */}
                      {entry.type === 'AI_ANALYSIS' && entry.payload && (
                        <Paper withBorder p="xs" mt="xs" radius="sm" bg="violet.0" style={{ borderColor: 'var(--mantine-color-violet-2)' }}>
                          <Stack gap={8}>
                            <Group justify="space-between" align="center">
                              <Badge variant="filled" color="violet" size="sm">
                                {entry.payload.tnvedCode}
                              </Badge>
                              {entry.payload.confidence != null && (
                                <Badge variant="light" color="violet" size="xs">
                                  Score базы: {Math.round(entry.payload.confidence * 100)}%
                                </Badge>
                              )}
                            </Group>

                            {entry.payload.decision && (
                              <Badge
                                variant="light"
                                color={entry.payload.decision === 'AUTO_ACCEPT' ? 'teal' : (entry.payload.decision === 'BASE_REVIEW' ? 'yellow' : 'orange')}
                                size="xs"
                              >
                                {{
                                  AUTO_ACCEPT: 'Принято по базе',
                                  BASE_REVIEW: 'Проверить варианты базы',
                                  RESEARCH_REVIEW: 'Предварительное исследование'
                                }[entry.payload.decision] || entry.payload.decision}
                              </Badge>
                            )}
                            
                            {entry.payload.reasoning && (
                              <Text size="xs" c="violet.9" style={{ lineHeight: 1.4 }}>
                                {entry.payload.reasoning}
                              </Text>
                            )}
                            
                            {entry.payload.missingInfo && (
                              <Paper p={6} radius="sm" bg="red.0" style={{ border: '1px dashed var(--mantine-color-red-3)' }}>
                                <Group gap={6} align="flex-start" wrap="nowrap">
                                  <IconAlertCircle size={14} color="var(--mantine-color-red-6)" style={{ marginTop: 1 }}/>
                                  <Text size="xs" c="red.8" fw={500}>
                                    {entry.payload.missingInfo}
                                  </Text>
                                </Group>
                              </Paper>
                            )}

                            {entry.payload.codeCandidates?.length > 0 && (
                              <Stack gap={3}>
                                <Text size="xs" fw={600} c="dimmed">Кандидаты по консенсусу:</Text>
                                {entry.payload.codeCandidates.slice(0, 3).map((candidate) => (
                                  <Group key={candidate.code} justify="space-between" gap="xs">
                                    <Text size="xs" ff="monospace">{candidate.code}</Text>
                                    <Text size="xs" c="dimmed">
                                      {Math.round((candidate.score || 0) * 100)}% · примеров {candidate.supportingReferenceIds?.length || 0}
                                    </Text>
                                  </Group>
                                ))}
                              </Stack>
                            )}

                            {entry.payload.research?.alternatives?.length > 0 && (
                              <Stack gap={3}>
                                <Text size="xs" fw={600} c="orange.8">Альтернативы исследования:</Text>
                                {entry.payload.research.alternatives.map((candidate) => (
                                  <Text key={candidate.code} size="xs">
                                    <b>{candidate.code}</b>{candidate.reasoning?.length ? ` — ${candidate.reasoning.join(' ')}` : ''}
                                  </Text>
                                ))}
                              </Stack>
                            )}
                          </Stack>
                        </Paper>
                      )}
                    </Timeline.Item>
                  );
                })}
              </Timeline>
            )}
          </ScrollArea>

          <Box p="md" bg="white" style={{ borderTop: '1px solid #dee2e6' }}>
            <Textarea 
              placeholder="Написать комментарий... (Ctrl+Enter)"
              autosize minRows={1} maxRows={4}
              value={commentText} onChange={(e) => setCommentText(e.target.value)}
              onKeyDown={(e) => {
                if (e.ctrlKey && e.key === 'Enter') {
                  e.preventDefault();
                  handleSendComment();
                }
              }}
              rightSection={
                <ActionIcon 
                  variant="filled" color="blue" size="sm" 
                  loading={sendingComment} onClick={handleSendComment} disabled={!commentText.trim()}
                >
                  <IconArrowRight size={14} />
                </ActionIcon>
              }
            />
          </Box>
        </Paper>
      </div>

      <Modal 
        opened={isNoTariffOpen} 
        onClose={closeNoTariff} 
        title={<Text fw={700}>Меры нетарифного регулирования</Text>}
        size="lg"
      >
        {noTariff && noTariff.length > 0 ? (
          <Stack gap="md">
            {noTariff.map((item, index) => (
              <Alert 
                key={index} 
                title={item.measureType} 
                color="blue" 
                variant="light"
                icon={<IconInfoCircle />}
              >
                <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                  {item.productDescription}
                </Text>
                {item.requiredDocument && (
                  <Text size="xs" mt="xs" fw={500} color="dimmed">
                    Требуемый документ: {item.requiredDocument}
                  </Text>
                )}
              </Alert>
            ))}
          </Stack>
        ) : (
          <Text c="dimmed">Нет данных</Text>
        )}
      </Modal>
    </>
  );
}
