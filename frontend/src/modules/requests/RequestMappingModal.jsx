// frontend/src/modules/requests/RequestMappingModal.jsx

import { useState } from 'react';
import { 
  Paper, Group, Button, Select, Text, ActionIcon, 
  Modal, Table, ScrollArea, Image, TextInput
} from '@mantine/core';
import { IconDeviceFloppy, IconMaximize, IconTemplate } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { ImportSteps } from '../../components/ImportSteps';
import { ImagePreviewModal } from '../../components/ImagePreviewModal';

// СТРОГО ВАШ СПИСОК ПОЛЕЙ
const REQUIRED_FIELDS = [
  { value: 'invoiceOriginalName', label: 'Оригинальное наименование' },
  { value: 'invoiceName', label: 'Наименование на русском *' },
  { value: 'weight', label: 'Вес (кг) *' },
  { value: 'quantity', label: 'Кол-во товара *' },
  { value: 'seats', label: 'Кол-во мест' },
  { value: 'client', label: 'Клиентский код' },
  { value: 'article', label: 'Артикул' },
  { value: 'tnvedCode', label: 'Код ТН ВЭД' },
  { value: 'manufacturer', label: 'Производитель' },
];

export function MappingModal({ 
  opened, 
  onClose, 
  analysisData, 
  onApply, 
  loading 
}) {
  
  // 1. Сохраняем предыдущие пропсы, чтобы отследить момент открытия модалки
  const [prevOpened, setPrevOpened] = useState(opened);
  const [prevAnalysisData, setPrevAnalysisData] = useState(analysisData);

  // 2. Инициализируем стейт (сработает при первом монтировании)
  const [mapping, setMapping] = useState(analysisData?.mapping || {});
  const [templateName, setTemplateName] = useState(analysisData?.templateName || '');
  
  const [previewState, setPreviewState] = useState({
      opened: false,
      images: [],
      startIndex: 0,
  });

  // 3. 🔥 ПРАВИЛЬНАЯ СИНХРОНИЗАЦИЯ (Без useEffect)
  // Если флаг opened изменился ИЛИ пришли новые данные от сервера:
  if (opened !== prevOpened || analysisData !== prevAnalysisData) {
      // Обновляем "предыдущие" значения
      setPrevOpened(opened);
      setPrevAnalysisData(analysisData);
      
      // Если модалка именно открылась (а не закрылась), загружаем в нее свежие данные
      if (opened && analysisData) {
          setMapping(analysisData.mapping || {});
          setTemplateName(analysisData.templateName || '');
      }
  }

  // --- HANDLERS ---
  const openLocalPreview = (photos, index) => {
      setPreviewState({
          opened: true,
          images: photos, 
          startIndex: index,
      });
  };

  const handleChangeMapping = (fieldKey, value) => {
      setMapping(prev => ({
          ...prev,
          [fieldKey]: value ? parseInt(value) : null
      }));
  };

  const handleSave = () => {
    // Валидация обязательных полей
    const missing = REQUIRED_FIELDS
        .filter(f => f.required && (mapping[f.value] === undefined || mapping[f.value] === null))
        .map(f => f.label);

    if (missing.length > 0) {
        notifications.show({ 
            title: 'Ошибка настройки', 
            color: 'red', 
            message: `Не выбраны колонки для полей: ${missing.join(', ')}` 
        });
        return;
    }

    onApply(mapping, templateName);
  };

  const getExcelOptions = () => {
    if (!analysisData?.headers) return [];
    return analysisData.headers.map((h, index) => ({
      value: String(index),
      label: `[${index + 1}] ${h || 'Без заголовка'}`
    }));
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      // 🔥 Возвращаем шаги в заголовок
      title={<ImportSteps active={1} />}
      fullScreen
      zIndex={200}
      styles={{ 
          body: { padding: 0, backgroundColor: '#f8f9fa', display: 'flex', flexDirection: 'column', height: 'calc(100vh - 60px)' },
          header: { padding: '10px 20px', borderBottom: '1px solid #dee2e6' }
      }}
    >
      {analysisData && (
        <>
          {/* 1. ИНФО ПАНЕЛЬ */}
          <Paper p="xs" px="md" radius={0} style={{ borderBottom: '1px solid #dee2e6', zIndex: 10 }}>
              <Text size="sm" c="dimmed">
                 Проверьте, правильно ли система определила колонки. Измените выбор в выпадающих списках заголовка таблицы, если данные не совпадают.
              </Text>
          </Paper>

          {/* 2. ТАБЛИЦА (СКРОЛЛ) */}
          <ScrollArea style={{ flex: 1 }} type="auto">
            <Table 
              striped 
              withTableBorder 
              withColumnBorders 
              highlightOnHover
              style={{ backgroundColor: 'white', tableLayout: 'fixed', width: '100%' }} // tableLayout: fixed чтобы колонки не прыгали
            >
              <Table.Thead>
                <Table.Tr>
                  {/* Колонка ФОТО (Узкая) */}
                  <Table.Th w={80} style={{ textAlign: 'center' }}>Фото</Table.Th>

                  {/* Остальные колонки из REQUIRED_FIELDS */}
                  {REQUIRED_FIELDS.map(field => (
                    <Table.Th key={field.value} style={{ verticalAlign: 'top', padding: '8px' }}>
                      <Text size="sm" fw={700} mb={4} style={{ whiteSpace: 'nowrap' }}>
                        {field.label}
                      </Text>
                      <Select 
                        placeholder="Выбрать колонку..."
                        data={getExcelOptions()}
                        value={mapping[field.value] !== undefined ? String(mapping[field.value]) : null}
                        onChange={(val) => handleChangeMapping(field.value, val)}
                        size="xs"
                        searchable
                        clearable
                        styles={{ input: { fontWeight: 500 } }}
                      />
                    </Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>

              <Table.Tbody>
                {analysisData.previewData?.map((row, rowIndex) => (
                  <Table.Tr key={rowIndex}>
                           
                    {/* ФОТО */}
                    <Table.Td p={4} style={{ textAlign: 'center', verticalAlign: 'middle' }}>
                      {row.photos && row.photos.length > 0 ? (
                        <div style={{ position: 'relative', width: '50px', height: '50px', margin: '0 auto' }}>
                          <Image 
                            src={row.photos[0]} 
                            w={50} h={50} radius="sm" fit="cover"
                            style={{ border: '1px solid #dee2e6' }}
                          />
                         <ActionIcon 
                            variant="filled" color="dark" size={16} radius="xl"
                            style={{ position: 'absolute', bottom: -4, right: -4, zIndex: 5, opacity: 0.8 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              openLocalPreview(row.photos, 0);
                            }}
                          >
                            <IconMaximize size={10} />
                          </ActionIcon>
                        </div>
                      ) : ( <Text c="dimmed" size="xs">-</Text> )}
                    </Table.Td>

                            {/* ДАННЫЕ */}
                            {REQUIRED_FIELDS.map(field => {
                              // Берем индекс из стейта маппинга
                              const excelIndex = mapping[field.value];
                              // Берем значение из ячейки
                              const val = excelIndex !== undefined && excelIndex !== null ? row.cells[excelIndex] : null;

                              return (
                                <Table.Td key={field.value} style={{ verticalAlign: 'middle', wordBreak: 'break-word' }}>
                                  {val ? (
                                    <Text size="sm" lineClamp={3} title={String(val)}>
                                      {val}
                                    </Text>
                                  ) : (
                                    <Text size="xs" c="dimmed" fs="italic">Пусто</Text>
                                  )}
                                </Table.Td>
                              );
                          })}
                      </Table.Tr>
                  ))}
              </Table.Tbody>
            </Table>
          </ScrollArea>

          {/* 3. ФУТЕР (СОХРАНЕНИЕ) */}
          <Paper p="md" shadow="xl" withBorder style={{ zIndex: 20 }}>
            <Group justify="space-between" align="flex-end">
                <div style={{ width: 300 }}>
                    <TextInput 
                        label="Сохранить как шаблон"
                        placeholder="Например: Посуда (Китай)"
                        leftSection={<IconTemplate size={16}/>}
                        value={templateName || ''}
                        onChange={(e) => setTemplateName(e.currentTarget.value)}
                        size="sm"
                    />
                    <Text size="xs" c="dimmed" mt={4}>
                        {analysisData.templateName ? 'Найден сохраненный шаблон' : 'Заполните, чтобы сохранить для будущего'}
                    </Text>
                </div>

                <Group>
                    <Button variant="default" onClick={onClose}>Отмена</Button>
                    <Button 
                        onClick={handleSave} 
                        color="green" 
                        loading={loading} 
                        size="md"
                        leftSection={<IconDeviceFloppy size={20}/>}
                    >
                        Импортировать
                    </Button>
                </Group>
            </Group>
          </Paper>
        </>
      )}

      {/* Модалка просмотра */}
      <ImagePreviewModal 
        opened={previewState.opened}
        images={previewState.images}
        startIndex={previewState.startIndex}
        onClose={() => setPreviewState(prev => ({ ...prev, opened: false }))}
        zIndex={400} 
      />
    </Modal>
  );
}
