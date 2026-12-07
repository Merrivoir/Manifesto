import { useState, useEffect } from 'react';

import { useSearchParams } from 'react-router-dom';

import { 
  TextInput, Button, Group, Stack, Paper, Text,
  Textarea, Box, Divider, Alert, ScrollArea,
  Badge, Tooltip, Table, ActionIcon, Drawer, Progress,
  LoadingOverlay, Code
} from '@mantine/core';

import { 
  IconSearch, IconAlertCircle, IconCertificate, 
  IconSettings, IconDeviceFloppy, IconBrain, IconDatabase
} from '@tabler/icons-react';

import { notifications } from '@mantine/notifications';

import { CertificateSelectorModal } from '../items/CertificateSelectorModal';
import { CertificateEditModal } from './CertificateEditModal';
import { DocumentHeaderCard } from './DocumentHeaderCard';

import { useHeader } from '../../components/HeaderContext';
import { useTitle } from '../../utils/useTitle';
import { fsaApi } from './api.fsa';

export const CertificatesPage = () => {
  const [searchNumber, setSearchNumber] = useState('');
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [rawJsonModalOpened, setRawJsonModalOpened] = useState(false);
  const [isOpeningEditor, setIsOpeningEditor] = useState(false);
  const [resultDB, setResultDB] = useState(null);
  const [resultAI, setResultAI] = useState(null);
  const [resultFSA, setResultFSA] = useState(null);
  const [liveStatus, setLiveStatus] = useState({ loading: false, data: null });
  const [error, setError] = useState(null);
  const [analysisErrors, setAnalysisErrors] = useState([]);
  const [dataSource, setDataSource] = useState(null);
  const [activeModalType, setActiveModalType] = useState(null); // 'CERTIFICATE' или 'DECLARATION'

  const { updateHeader } = useHeader();

  const [analyzingGroupIndex, setAnalyzingGroupIndex] = useState(null); // Индекс группы в процессе анализа
  
  // Стейт для модалки редактирования результатов
  const [modalOpened, setModalOpened] = useState(false);

  useTitle('Сертификаты и декларации');

  useEffect(() => {
    // 1. При загрузке страницы проверяем, есть ли в URL параметр ?search=
    const querySearch = searchParams.get('search');
    
    if (querySearch) {
      // 2. Устанавливаем его в инпут
      setSearchNumber(querySearch);
      
      // 3. Автоматически запускаем функцию поиска (передаем номер напрямую, 
      handleSearch(querySearch); 
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- запуск по ?search= выполняется только при монтировании
  }, []);

  // --- ЛОГИКА ПОИСКА И ОБРАБОТКИ ДАННЫХ ---
  const handleSearch = async (incomingParam) => {
    let rawNumber = searchNumber;

    if (typeof incomingParam === 'string') {
      rawNumber = incomingParam;
    } else if (incomingParam && typeof incomingParam === 'object' && incomingParam.number) {
      rawNumber = incomingParam.number;
    }

    const cleanNumber = rawNumber?.trim() || '';
    if (!cleanNumber) return;
    
    if (cleanNumber.length < 8) {
      setError('Номер выглядит слишком коротким. Проверьте правильность.');
      return;
    }

    setSearchNumber(cleanNumber);
    setLoading(true);
    setError(null);
    setResultDB(null);
    setResultFSA(null);
    setDataSource(null);
    setLiveStatus({ loading: false, data: null }); // Сбрасываем лайв-статус

    try {
      // === ЭТАП 1: ИЩЕМ В НАШЕЙ БАЗЕ ДАННЫХ ===
      try {
        const dbResponse = await fsaApi.searchByNumber(cleanNumber); 
        
        if (dbResponse) {
          setResultDB(dbResponse);
          setResultFSA(dbResponse.rawProductData || null);
          setDataSource('DB');
          
          
          // 🔥 Снимаем основной лоадер, чтобы юзер уже мог читать документ!
          setLoading(false); 
          
          // 🔥 Включаем лоадер только для бейджа статуса
          setLiveStatus({ loading: true, data: null });

          // Запускаем фоновый запрос в ФСА только ради статуса
          fsaApi.searchFsa(cleanNumber)
            .then(searchResponse => {
              const items = searchResponse.items || [];
              if (items.length > 0) {
                const fsaDoc = items[0];
                setLiveStatus({
                  loading: false,
                  data: {
                    id: fsaDoc.statusId || fsaDoc.status?.id,
                    name: fsaDoc.statusName || fsaDoc.status?.name
                  }
                });
              } else {
                setLiveStatus({ loading: false, data: null });
              }
            })
            .catch(() => setLiveStatus({ loading: false, data: null })); // Тихо гасим ошибку в фоне
            
          return; // Завершаем основную функцию, так как всё остальное делается в фоне
        }
      } catch (dbErr) {
        if (dbErr.response?.status !== 404) {
          console.warn('Внутренняя ошибка при поиске в БД:', dbErr);
        }
      }

      // === ЭТАП 2: ЕСЛИ В БАЗЕ НЕТ, ИДЕМ В РЕЕСТР ФСА ПОЛНОСТЬЮ ===
      const searchResponse = await fsaApi.searchFsa(cleanNumber); 
      const items = searchResponse.items || [];
      
      if (items.length === 0) {
        throw new Error('Документ не найден ни в локальной базе, ни в реестре ФСА');
      }

      const firstResult = items[0];
      const isDecl = firstResult.number.includes('Д-');
      
      const cleanDetails = await fsaApi.processFsa(firstResult.id, isDecl);
      setResultFSA(cleanDetails);
      setDataSource('FSA');

      // Для консистентности кладем статус и сюда (хотя он есть внутри cleanDetails)
      setLiveStatus({
        loading: false,
        data: {
          id: firstResult.statusId || firstResult.status?.id,
          name: firstResult.statusName || firstResult.status?.name
        }
      });

    } catch (err) {
      console.error(err);
      setError(err.response?.data?.error || err.message);
    } finally {
      // setLoading(false) здесь сработает только для ЭТАПА 2 (ФСА), 
      // так как для БД мы делали return выше
      setLoading(false); 
    }
  };

  // --- ЛОГИКА АНАЛИЗА ВСЕХ ГРУПП (С обработкой ошибок и фолбэком) ---
  const handleAnalyzeAllGroups = async () => {
    if (!resultFSA || !resultFSA.productGroups) return;

    const context = `Общее наименование продукции: ${resultFSA.productionName || ''}`;
    
    const flatProducts = [];
    const allBrandsSet = new Set();
    const currentErrors = []; // Локальный сборщик ошибок

    setAnalysisErrors([]); // Очищаем старые ошибки перед стартом

    // 1. ЗАПУСК АНАЛИЗА
    for (let i = 0; i < resultFSA.productGroups.length; i++) {
      const originalGroup = resultFSA.productGroups[i];
      
      setAnalyzingGroupIndex(i);
      try {
        const payload = {
          fullRawContent: originalGroup.fullRawContent,
          context: context
        };
        
        const extracted = await fsaApi.analyzeGroup(payload);
        const itemsArray = Array.isArray(extracted) ? extracted : [];

        itemsArray.forEach(item => {
          if (item.brand) {
            const brandsArray = Array.isArray(item.brand) ? item.brand : item.brand.split(',');
            brandsArray.forEach(b => {
              const cleanBrand = String(b).trim();
              if (cleanBrand) allBrandsSet.add(cleanBrand);
            });
          }

          if (item.articles?.length > 0 || item.productName) {
            flatProducts.push({
              ...originalGroup, 
              productName: item.productName || '',
              brand: Array.isArray(item.brand) ? item.brand.join(', ') : (item.brand || ''),
              marking: Array.isArray(item.marking) ? item.marking.join(', ') : (item.marking || ''),
              articles: Array.isArray(item.articles) ? item.articles : (item.article ? [item.article] : []),
              models: Array.isArray(item.models) ? item.models : (item.model ? [item.model] : []),
              originalString: item.originalString || originalGroup.fullRawContent
            });
          }
        });

      } catch (err) {
        console.error(`Ошибка парсинга группы ${i}:`, err.message);
        
        // 1. Записываем ошибку для UI
        currentErrors.push({
          index: i,
          name: originalGroup.name || 'Без названия',
          message: err.response?.data?.error || err.message
        });

        // 2. ФОЛБЭК: Добавляем нераспарсенную группу в таблицу, чтобы данные не исчезли!
        flatProducts.push({
          ...originalGroup,
          productName: '⚠️ ОШИБКА АНАЛИЗА ИИ',
          brand: '',
          marking: '',
          articles: [],
          models: [],
          originalString: originalGroup.fullRawContent // Сохраняем весь текст, чтобы юзер видел, что переносить руками
        });
      }
    }

    setAnalyzingGroupIndex(null);

    // 2. КОНСОЛИДАЦИЯ
    const finalGlobalBrands = Array.from(allBrandsSet).join(', ');
    const finalFlatProducts = flatProducts.map(item => ({
      ...item,
      brand: item.brand || finalGlobalBrands
    }));

    const aiResultDocument = { 
      ...resultFSA, 
      productGroups: finalFlatProducts 
    };

    // 3. СОХРАНЯЕМ В СТЕЙТ
    if (currentErrors.length > 0) {
      setAnalysisErrors(currentErrors); // Передаем ошибки в стейт
    }

    setResultAI(aiResultDocument); 
    setModalOpened(true);
  };

  // --- ЛОГИКА ФИНАЛЬНОГО СОХРАНЕНИЯ В БД ИЗ МОДАЛКИ ---
  const handleFinalSaveToDb = async (finalEditedItems) => {
    const documentToSave = {
      ...resultAI,
      rawProductData: resultFSA,
      productGroups: finalEditedItems
    };

    try {
      const saved = await fsaApi.saveToDb(documentToSave); 
      setResultDB(saved);
      setModalOpened(false);
      setDataSource('DB');
      
      notifications.show({ 
        title: 'Успех',
        message: 'Данные сохранены!',
        color: 'green',
        icon: <IconDeviceFloppy size={16} />
      });

    } catch (err) {
      console.error(err);
      notifications.show({ title: 'Ошибка сохранения', message: err.message, color: 'red' });
    }
  };

  // --- ЛОГИКА СКАЧИВАНИЯ ОРИГИНАЛЬНОГО PDF ---
  const handleDownload = async () => {
    // Берем данные из любого доступного источника
    const currentDoc = resultDB || resultFSA; 
    
    if (!currentDoc) {
      notifications.show({ title: 'Ошибка', message: 'Документ не выбран', color: 'red' });
      return;
    }

    setDownloading(true);
    try {
      // Используем флаги и данные из текущего объекта
      const isDecl = currentDoc.type === 'DECLARATION' || currentDoc.number?.includes('Д-');
      const fsaId = currentDoc.fsaId;
      const number = currentDoc.number;

      await fsaApi.downloadDoc(fsaId, isDecl, number);
    } catch (err) {
      console.error(err);
      notifications.show({ 
        title: 'Ошибка', 
        message: 'Не удалось скачать файл. Проверьте соединение.', 
        color: 'red' 
      });
    } finally {
      setDownloading(false);
    }
  };

   // --- ОБНОВЛЕНИЕ ШАПКИ ---
  useEffect(() => {
    updateHeader({
      // 1. Блок заголовка (Слот Title + Icon)
      title: 'Поиск и редактирование сертификатов',
      subtitle: 'Работа с локальной базой и реестром ФСА',
      icon: <IconCertificate size={24} color="var(--mantine-color-teal-6)" />, 

      // 2. Блок действий (Слот Actions)
      actions: (
        <Group gap="sm" wrap="nowrap">
          <TextInput
            placeholder="Например: ЕАЭС N RU Д-CN..."
            value={searchNumber}
            onChange={(e) => {
              setSearchNumber(e.target.value);
              if (error) setError(null); 
            }}
            w={{ base: 160, sm: 300, md: 400 }} 
            leftSection={<IconSearch size={16} stroke={1.5} color="gray" />}
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          />
          
          <Button 
            onClick={() => handleSearch()} 
            loading={loading}
            color="green" 
            variant="filled"
            disabled={!searchNumber.trim() || loading || analyzingGroupIndex !== null}
          >
            Найти
          </Button>

          {/* Вертикальный разделитель */}
          <Divider orientation="vertical" mx="xs" />

          {/* Кнопка открытия модалки БД */}
          <Tooltip label="Искать в локальной базе" withArrow position="bottom">
            <ActionIcon 
              size={36} // Задаем размер, чтобы визуально совпадало с высотой Button
              color="blue" 
              variant="light"
              onClick={() => setActiveModalType('CERTIFICATE')}
              disabled={loading || analyzingGroupIndex !== null}
            >
              <IconDatabase size={20} stroke={1.5} />
            </ActionIcon>
          </Tooltip>
        </Group>
      )
    });

    // Очищаем стейт при уходе со страницы новым форматом (null)
    return () => updateHeader(null);
    
    // eslint-disable-next-line react-hooks/exhaustive-deps -- поиск/анализ вызываются по действиям пользователя, а не из эффекта
  }, [searchNumber, loading, updateHeader, analyzingGroupIndex, error]);

  // Исходные данные документов
  const getRawJsonText = () => {
    try {
      if (resultDB) {
        // Пытаемся достать оригинальный бэкап (если ты добавил rawProductData в выдачу бэкенда)
        if (resultDB.rawProductData) {
          return typeof resultDB.rawProductData === 'string'
            ? JSON.stringify(JSON.parse(resultDB.rawProductData), null, 2)
            : JSON.stringify(resultDB.rawProductData, null, 2);
        }
        // Если бэкапа нет, просто красиво выводим весь стейт БД как строку
        return JSON.stringify(resultDB, null, 2);
      }
      // Для ФСА выводим как есть
      return JSON.stringify(resultFSA, null, 2);
    } catch {
      // Абсолютная защита: если JSON.parse сломался, просто форматируем доступный объект
      return JSON.stringify(resultDB || resultFSA, null, 2);
    }
  };

  return (
    <>
      <Stack p="md" h="calc(100vh - 80px)" gap="lg" style={{ overflow: 'hidden' }}>
        
        {error && (
          <Alert variant="light" color="red" title="Ошибка" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}

        {/* ========================================== */}
        {/* 🟢 РЕНДЕР ДЛЯ ДАННЫХ ИЗ БАЗЫ (resultDB)      */}
        {/* ========================================== */}
        {(resultFSA || resultDB) && (
          <Stack>
            {/* 🟢 ШАПКА ДОКУМЕНТА (DRY) */}
            <DocumentHeaderCard 
              document={resultDB || resultFSA} 
              dataSource={dataSource} 
              handleDownload={handleDownload}
              downloading={downloading}
              onOpenRaw={() => setRawJsonModalOpened(true)}
              liveStatus={liveStatus}
              fsaApi={fsaApi}
            />
          </Stack>
        )}

        {/* 🟢 ЕСЛИ ДАННЫЕ ИЗ БД -> ПОКАЗЫВАЕМ ЧИСТУЮ ТАБЛИЦУ */}
        {resultDB && (
          <>
            <Group justify="space-between" align="center" px="xs">
              <Group gap="xs">
                <Text size="sm" fw={700} c="dimmed">КОНСОЛИДИРОВАННАЯ ПРОДУКЦИЯ</Text>
                <Badge variant="filled" color="gray" size="sm">
                  {resultDB.productGroups?.length || 0} позиций
                </Badge>
              </Group>
                  
              {/* Если понадобится отредактировать уже сохраненный документ */}
              <Button 
                variant="light" 
                color="blue" 
                size="xs" 
                leftSection={<IconSettings size={16} />}
                loading={isOpeningEditor} // Включаем спиннер, когда идет загрузка
                onClick={() => {
                  // 1. Включаем спиннер на кнопке
                  setIsOpeningEditor(true);
                  setTimeout(() => {
                    setResultAI(resultDB); 
                    setModalOpened(true);
                    setIsOpeningEditor(false);
                  }, 50);
                }}
              >
                Редактировать данные
              </Button>
            </Group>

            <ScrollArea style={{ flex: 1 }} offsetScrollbars>
              <Table variant="vertical" withTableBorder withColumnBorders stickyHeader>
                <Table.Thead bg="gray.0">
                  <Table.Tr>
                    <Table.Th w="25%">Наименование</Table.Th>
                    <Table.Th w="20%">Бренд и Маркировка</Table.Th>
                    <Table.Th w="25%">Модели</Table.Th>
                    <Table.Th w="30%">Артикулы</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {resultDB.productGroups?.map((item, idx) => (
                    <Table.Tr key={item.id || idx}>
                          
                      <Table.Td style={{ verticalAlign: 'top' }}>
                        <Text size="sm" fw={600}>{item.productName || 'Без названия'}</Text>
                        {/* Если нужно, выводим ТН ВЭД прямо под названием */}
                        {item.tnvedCodes?.length > 0 && (
                          <Stack gap={5} p={5}>
                            <Text size="xs" fw={700}>Все коды ТН ВЭД в группе:</Text>
                            <Group gap={5}>
                              {item.tnvedCodes?.map((code, cIdx) => (
                                <Badge key={cIdx} variant="filled" size="xs">{code}</Badge>
                              ))}
                            </Group>
                          </Stack>
                        )}
                      </Table.Td>

                      <Table.Td style={{ verticalAlign: 'top', width: '350px' }}>
                        <Stack gap="md">
                          {/* БЛОК БРЕНДОВ */}
                          <Box>
                            <Text size="xs" c="dimmed" mb={6} fw={700} tt="uppercase" lts={0.5}>
                              Бренды
                            </Text>
                            <ScrollArea.Autosize mah={100} offsetScrollbars scrollbarSize={4}>
                              <Group gap={6}>
                                {item.brand ? (
                                  item.brand
                                    .split(/[,;]/)
                                    .map((s) => s.trim())
                                    .map((brand, idx) => (
                                      <Badge 
                                        key={idx} 
                                        variant="light" 
                                        color="indigo" 
                                        size="sm" 
                                        radius="sm"
                                        styles={{ root: { textTransform: 'none' } }}
                                      >
                                        {brand}
                                      </Badge>
                                    ))
                                ) : (
                                  <Text size="xs" c="gray.5" italic>не указаны</Text>
                                )}
                              </Group>
                            </ScrollArea.Autosize>
                          </Box>

                          {/* БЛОК МАРКИРОВКИ */}
                          {item.marking && (
                            <Box>
                              <Text size="xs" c="dimmed" mb={6} fw={700} tt="uppercase" lts={0.5}>
                                Маркировка
                              </Text>
                              <ScrollArea.Autosize mah={100} offsetScrollbars scrollbarSize={4}>
                                <Group gap={4}>
                                  {item.marking
                                    .split(/[,;]/)
                                    .map((s) => s.trim())
                                    .map((mark, idx) => (
                                      <Badge 
                                        key={idx} 
                                        variant="outline" 
                                        color="gray.6" 
                                        size="xs" 
                                        radius="xl"
                                        styles={{ 
                                          root: { 
                                            textTransform: 'none',
                                            fontWeight: 400,
                                            backgroundColor: 'var(--mantine-color-gray-0)' 
                                          } 
                                        }}
                                      >
                                        {mark}
                                      </Badge>
                                    ))}
                                </Group>
                              </ScrollArea.Autosize>
                            </Box>
                          )}
                        </Stack>
                      </Table.Td>

                      <Table.Td style={{ verticalAlign: 'top' }}>
                        {item.models && item.models.length > 0 ? (
                          <ScrollArea mah={120} type="auto" offsetScrollbars>
                            <Group gap={4}>
                              {item.models.map((mod, i) => (
                                <Badge key={i} size="xs" variant="light" color="blue" style={{ textTransform: 'none' }}>
                                  {mod}
                                </Badge>
                              ))}
                            </Group>
                          </ScrollArea>
                        ) : <Text size="xs" c="dimmed">—</Text>}
                      </Table.Td>

                      <Table.Td style={{ verticalAlign: 'top' }}>
                        {item.articles && item.articles.length > 0 ? (
                          <ScrollArea mah={120} type="auto" offsetScrollbars>
                            {/* <Text size="xs" style={{ fontFamily: 'monospace', lineHeight: 1.5, wordBreak: 'break-all' }}>
                              {item.articles.join(', ')}
                            </Text> */}
                            <Group gap={4}>
                              {item.articles.map((mod, i) => (
                                <Badge key={i} size="xs" variant="light" color="orange" style={{ textTransform: 'none' }}>
                                  {mod}
                                </Badge>
                              ))}
                            </Group>
                          </ScrollArea>
                        ) : <Text size="xs" c="dimmed">—</Text>}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </ScrollArea>
          </>
        )}      

        {/* ========================================== */}
        {/* 🟠 РЕНДЕР ДЛЯ ДАННЫХ ИЗ ФСА (resultFSA)      */}
        {/* ========================================== */}
        {!resultDB && resultFSA && (
          <>
            {/* ХЕДЕР СЕКЦИИ ИЛИ ПРОГРЕСС-БАР */}
            {analyzingGroupIndex !== null ? (
              <Box px="xs" mb="sm">
                <Group justify="space-between" mb={5}>
                  <Group gap="xs">
                    <IconBrain size={18} color="var(--mantine-color-blue-6)" />
                    <Text size="sm" fw={700} c="blue">
                      ИИ анализирует продукцию...
                    </Text>
                  </Group>
                  <Text size="sm" fw={700} c="blue">
                    {analyzingGroupIndex + 1} / {resultFSA.productGroups?.length || 0}
                  </Text>
                </Group>
                <Progress 
                  value={((analyzingGroupIndex) / (resultFSA.productGroups?.length || 1)) * 100} 
                  animated 
                  size="md" 
                  radius="xl" 
                  color="blue"
                />
              </Box>
            ) : (
              <Group justify="space-between" align="center" px="xs" mb="sm">
                <Text size="sm" fw={700} c="dimmed">
                  ГРУППЫ ПРОДУКЦИИ ({resultFSA.productGroups?.length || 0})
                </Text>
                <Tooltip label="Запустить автоматический анализ всех групп продукции с помощью ИИ">
                  <Button 
                    variant="gradient" 
                    gradient={{ from: 'blue', to: 'violet' }}
                    size="xs"
                    leftSection={<IconBrain size={16} />}
                    onClick={handleAnalyzeAllGroups}
                    disabled={dataSource === 'DB'} 
                  >
                    Запустить AI Пайплайн
                  </Button>
                </Tooltip>
              </Group>
            )}
                
            {/* СПИСОК ГРУПП ПРОДУКЦИИ (Обернут в Box для LoadingOverlay) */}
            <Box style={{ position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <LoadingOverlay 
                visible={analyzingGroupIndex !== null} 
                zIndex={1000} 
                overlayProps={{ radius: "sm", blur: 2, color: '#f8f9fa', opacity: 0.7 }} 
                loaderProps={{ type: 'dots', color: 'blue' }}
              />
              
              <ScrollArea scrollbars="y" style={{ flex: 1 }} offsetScrollbars>
                <Stack gap="sm" pr="md" pb="xl">
                  {resultFSA.productGroups?.map((group, index) => (
                    <Paper key={index} withBorder p="md" radius="md" bg="var(--mantine-color-gray-0)">
                      {/* ВЕРХНЯЯ ПАНЕЛЬ КАРТОЧКИ */}
                      <Group justify="space-between" mb="xs">
                        <Group gap="xs">
                          <Tooltip 
                            multiline 
                            w={300} 
                            withArrow 
                            label={
                              <Stack gap={5} p={5}>
                                <Text size="xs" fw={700}>Все коды ТН ВЭД в группе:</Text>
                                <Group gap={5}>
                                  {group.tnvedCodes?.map((code, cIdx) => (
                                    <Badge key={cIdx} variant="filled" size="xs">{code}</Badge>
                                  ))}
                                </Group>
                              </Stack>
                            }
                          >
                            <Badge variant="outline" color="blue" radius="sm" style={{ cursor: 'help' }}>
                              ТН ВЭД: {group.tnvedCodes?.[0] || '---'} 
                              {group.tnvedCodes?.length > 1 && ` (+${group.tnvedCodes.length - 1})`}
                            </Badge>
                          </Tooltip>
                          <Text size="xs" c="dimmed" fw={500}>Группа #{index + 1}</Text>
                        </Group>
                      </Group>

                      {/* ТЕКСТОВОЕ СОДЕРЖИМОЕ */}
                      <Stack gap="xs">
                        <Text size="sm" fw={600} lh="1.2">
                          {group.name === "Продукция согласно приложению" ? "Описание из приложения:" : group.name}
                        </Text>
                            
                        <Textarea
                          label="Сырой текст (fullRawContent)"
                          placeholder="Текст из реестра ФСА..."
                          autosize
                          minRows={2}
                          maxRows={10}
                          variant="filled"
                          size="xs"
                          value={group.fullRawContent}
                          onChange={(e) => {
                            const newResult = { ...resultFSA };
                            newResult.productGroups[index].fullRawContent = e.target.value;
                            setResultFSA(newResult); 
                          }}
                          styles={{ 
                            input: { 
                              fontSize: '11px', 
                              fontFamily: 'monospace',
                              lineHeight: '1.4',
                              backgroundColor: '#fff' 
                            },
                            label: { fontSize: '10px', color: 'gray', marginBottom: 4 }
                          }}
                        />
                      </Stack>
                    </Paper>
                  ))}
                </Stack>
              </ScrollArea>
            </Box>
          </>
        )}
      </Stack>

      {/* ==================================================== */}
      {/* ПАНЕЛЬ ДЛЯ RAW JSON (Замена неповоротливой модалке)  */}
      {/* ==================================================== */}
      <Drawer 
        opened={rawJsonModalOpened} 
        onClose={() => setRawJsonModalOpened(false)} 
        position="right" // Выезжает справа
        size="40%"       // Занимает 40% экрана (можно поставить пиксели, например "600px")
        overlayProps={{ backgroundOpacity: 0.2, blur: 2 }} // Слегка затемняем фон
        title={
          <Group gap="sm">
            <Text fw={700} tt="uppercase">Контрольный RAW JSON</Text>
            {resultDB && <Badge size="xs" color="gray" variant="light">Из бэкапа БД</Badge>}
          </Group>
        }
      >
        <Paper withBorder radius="md" p={0} bg="#1A1B1E" h="calc(100vh - 100px)">
          {/* mah="100%" гарантирует, что скролл будет работать внутри панели */}
          <ScrollArea p="xs" type="auto" offsetScrollbars h="100%">
            <Code block color="dark" style={{ 
              fontSize: '11px', 
              background: 'transparent',
              color: '#A6A7AB',
              lineHeight: 1.5,
              // ЭТИ ДВА СВОЙСТВА УБИВАЮТ ГОРИЗОНТАЛЬНЫЙ СКРОЛЛ:
              whiteSpace: 'pre-wrap', 
              wordBreak: 'break-all'  
            }}>
              {getRawJsonText()}
            </Code>
          </ScrollArea>
        </Paper>
      </Drawer>

      {/* ==================================================== */}
      {/* МОДАЛЬНОЕ ОКНО РЕДАКТИРОВАНИЯ И СОХРАНЕНИЯ В БД      */}
      {/* ==================================================== */}
      {resultAI && (
        <CertificateEditModal 
          opened={modalOpened}
          onClose={() => setModalOpened(false)}
          initialData={resultAI.productGroups} // Передаем данные для инициализации
          analysisErrors={analysisErrors}      // Передаем ошибки для алерта
          documentNumber={resultFSA?.number || resultDB?.number} // Для заголовка
          onSave={handleFinalSaveToDb}         // Передаем функцию сохранения
        />
      )}

      {/* ==================================================== */}
      {/* МОДАЛЬНОЕ ОКНО ВЫБОРА СЕРТИФИКАТА ИЗ БД      */}
      {/* ==================================================== */}
      <CertificateSelectorModal 
        opened={!!activeModalType} 
        docType={null}
        onClose={() => setActiveModalType(null)} 
        onSelect={(cert) => {
          handleSearch(cert.number); // Явно передаем только номер
          setActiveModalType(null);  // Закрываем модалку
        }} 
      />
    </>
  );
};