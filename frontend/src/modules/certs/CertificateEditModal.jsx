import { useState, useCallback, memo } from 'react';
import { 
  Modal, Button, Group, Stack, Title, Text, 
  Tooltip, Alert, ScrollArea, Table 
} from '@mantine/core';
import { 
  IconHistory, IconTrash, IconAlertCircle, IconDeviceFloppy 
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { EditableProductRow } from './EditableProductRow';

export const CertificateEditModal = memo(({ 
  opened, 
  onClose, 
  initialData, 
  onSave,
  documentNumber, 
  analysisErrors = [] 
}) => {

  // 1. Сохраняем предыдущие значения пропсов
  const [prevOpened, setPrevOpened] = useState(opened);
  const [prevInitialData, setPrevInitialData] = useState(initialData);

  // 2. Инициализируем стейт лениво (функцией), чтобы не дергать crypto.randomUUID() вхолостую
  const [editingItems, setEditingItems] = useState(() => {
    if (opened && initialData) {
      return initialData.map(item => ({ ...item, _uid: crypto.randomUUID() }));
    }
    return [];
  });

  // 3. 🔥 ПРАВИЛЬНАЯ СИНХРОНИЗАЦИЯ (Без эффекта)
  if (opened !== prevOpened || initialData !== prevInitialData) {
    // Обновляем трекеры пропсов
    setPrevOpened(opened);
    setPrevInitialData(initialData);

    if (opened && initialData) {
      const dataWithKeys = initialData.map(item => ({
        ...item,
        _uid: crypto.randomUUID() 
      }));
      setEditingItems(dataWithKeys);
    }
  }

  const handleAddItem = useCallback(() => {
    setEditingItems(prev => [
      ...prev, 
      { _uid: crypto.randomUUID(), productName: '', brand: '', marking: '', models: [], articles: [] }
    ]);
  }, []);

  // Обработчики для строк (обернутые в useCallback для оптимизации)
  const handleUpdateItem = useCallback((index, updatedItem) => {
    setEditingItems(prev => {
      const newItems = [...prev];
      newItems[index] = updatedItem;
      return newItems;
    });
  }, []);

  const handleDeleteItem = useCallback((index) => {
    setEditingItems(prev => prev.filter((_, i) => i !== index));
  }, []);

  // Обработчик финального сохранения
  const handleFinalSave = () => {
    // Вспомогательная функция для превращения строки в массив
    const formatToArray = (val) => {
      if (Array.isArray(val)) return val; // Если уже массив (например, из TagsInput) — оставляем
      if (typeof val === 'string' && val.trim() !== '') {
        // Если хотите, чтобы пользователи могли вводить бренды через запятую, 
        // можно раскомментировать строку ниже:
        // return val.split(',').map(s => s.trim()).filter(Boolean);
        
        // Иначе просто оборачиваем строку в массив:
        return [val.trim()];
      }
      return []; // Если пусто — пустой массив
    };

    // Проходим по всем элементам и форматируем нужные поля
    const formattedItems = editingItems.map(item => ({
      ...item,
      tnvedCodes: formatToArray(item.tnvedCodes),
      brand: formatToArray(item.brand),     // "SANY" -> ["SANY"]
      marking: formatToArray(item.marking), // "Маркировка" -> ["Маркировка"]
      models: formatToArray(item.models),
      articles: formatToArray(item.articles)
    }));

    onSave(formattedItems); // Отправляем на бэкенд уже идеально отформатированные данные
  };

  return (
    <Modal 
      opened={opened} // ИСПОЛЬЗУЕМ ПРОП, а не старый стейт
      onClose={onClose} 
      fullScreen
      radius={0}
      transitionProps={{ transition: 'fade', duration: 200 }}
      title={
        <Group gap="xs">
          <Title order={4}>Проверка и сохранение документа</Title>
          {/* ИСПОЛЬЗУЕМ ПРОП documentNumber */}
          {documentNumber && <Text size="sm" c="dimmed" ml="md">Сертификат: {documentNumber}</Text>}
        </Group>
      }
    >
      <Stack gap="md" h="calc(100vh - 120px)">
        <Group justify="space-between" align="flex-end">
          <Text fw={700} size="sm">
            Детализация продукции ({editingItems.length} позиций)
          </Text>
          <Group gap="xs">
            {/* КНОПКА ОТКАТА ИЗМЕНЕНИЙ */}
            <Tooltip label="Отменить все ручные правки и вернуть данные к исходному состоянию">
              <Button 
                variant="subtle" 
                color="gray" 
                size="xs" 
                leftSection={<IconHistory size={14} />}
                onClick={() => {
                  // Восстанавливаем из initialData, заново генерируя ключи
                  const originalItems = initialData.map(item => ({
                    ...item,
                    _uid: crypto.randomUUID()
                  }));
                  setEditingItems(originalItems);
                  
                  notifications.show({ 
                    title: 'Откат изменений', 
                    message: 'Таблица возвращена к исходному состоянию', 
                    color: 'blue' 
                  });
                }}
              >
                Сбросить изменения
              </Button>
            </Tooltip>

            <Tooltip label="Полностью удалить все строки">
              <Button 
                variant="subtle" 
                color="red" 
                size="xs" 
                leftSection={<IconTrash size={14} />}
                onClick={() => {
                  if (window.confirm('Уверены, что хотите полностью очистить таблицу?')) {
                    setEditingItems([]);
                  }
                }}
              >
                Очистить
              </Button>
            </Tooltip>
          </Group>
        </Group>

        {/* АЛЕРТ С ОШИБКАМИ АНАЛИЗА */}
        {analysisErrors.length > 0 && (
          <Alert 
            variant="light" 
            color="red" 
            title={`Внимание: Ошибки при анализе ИИ (${analysisErrors.length} групп)`} 
            icon={<IconAlertCircle size={24} />}
          >
            <Stack gap="xs">
              <Text size="sm">
                Из-за нестабильности сети или большого объема данных, некоторые группы не удалось распарсить автоматически. 
                Они добавлены в таблицу ниже с пометкой <b>⚠️ ОШИБКА АНАЛИЗА ИИ</b>. Пожалуйста, обработайте товары из оригинального текста вручную.
              </Text>
              <ScrollArea mah={120} offsetScrollbars>
                <ul style={{ margin: 0, paddingLeft: 20 }}>
                  {analysisErrors.map((err, i) => (
                    <li key={i}>
                      <Text size="xs" c="red">
                        <b>Группа #{err.index + 1}:</b> {err.message}
                      </Text>
                    </li>
                  ))}
                </ul>
              </ScrollArea>
            </Stack>
          </Alert>
        )}

        {/* ТАБЛИЦА ТОВАРОВ */}
        <ScrollArea type="auto" offsetScrollbars style={{ flex: 1 }}>
          <Table variant="vertical" withTableBorder withColumnBorders stickyHeader>
            <Table.Thead bg="white">
              <Table.Tr>
                <Table.Th w="25%">Наименование</Table.Th>
                <Table.Th w="25%">Бренд и Маркировка</Table.Th>
                <Table.Th w="45%">Артикулы и Модели</Table.Th>
                <Table.Th w={60}></Table.Th>
              </Table.Tr>
            </Table.Thead>
            
            <Table.Tbody>
              {editingItems.map((item, idx) => (
                <EditableProductRow 
                  key={item._uid} // 🔥 ИСПОЛЬЗУЕМ УНИКАЛЬНЫЙ КЛЮЧ
                  index={idx}
                  item={item}
                  onAdd={handleAddItem}
                  isLast={idx === editingItems.length - 1}
                  onUpdate={handleUpdateItem}
                  onDelete={handleDeleteItem}
                />
              ))}
            </Table.Tbody>
          </Table>
        </ScrollArea>

        {/* ФУТЕР С КНОПКОЙ СОХРАНЕНИЯ В БД */}
        <Group justify="space-between" pt="md" style={{ borderTop: '1px solid #eee' }}>
          <Text size="sm" c="dimmed">
            Всего товаров к сохранению: <Text component="span" fw={700} c="blue">{editingItems?.length || 0}</Text>
          </Text>
          
          <Group>
            <Button variant="default" onClick={onClose}>Отмена</Button>
            <Button 
              color="green" 
              size="md" 
              leftSection={<IconDeviceFloppy size={18} />}
              onClick={handleFinalSave}
            >
              Записать в Базу Данных
            </Button>
          </Group>
        </Group>
        
      </Stack>
    </Modal>
  );
});

CertificateEditModal.displayName = 'CertificateEditModal';