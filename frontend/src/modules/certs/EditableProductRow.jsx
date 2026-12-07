import { memo, useState } from 'react';
import { Table, Stack, Textarea, Badge, TagsInput, ActionIcon } from '@mantine/core';
import { IconTrash, IconPlus } from '@tabler/icons-react';

export const EditableProductRow = memo(({ item, index, onUpdate, onDelete, isLast, onAdd }) => {
  
  // 1. Сохраняем предыдущую версию пропсов для отслеживания изменений
  const [prevItem, setPrevItem] = useState(item);

  // 2. ЛОКАЛЬНЫЙ СТЕЙТ для текстовых полей (печатаем без тормозов)
  const [localName, setLocalName] = useState(item.productName || '');
  const [localBrand, setLocalBrand] = useState(item.brand || '');
  const [localMarking, setLocalMarking] = useState(item.marking || '');

  // 3. 🔥 СИНХРОНИЗАЦИЯ БЕЗ USEEFFECT (Derived State)
  // Проверяем, изменились ли данные, пришедшие от родителя
  if (
    item.productName !== prevItem.productName ||
    item.brand !== prevItem.brand ||
    item.marking !== prevItem.marking
  ) {
    // Обновляем трекер
    setPrevItem(item);
    
    // Синхронизируем локальный стейт с новыми пропсами
    setLocalName(item.productName || '');
    setLocalBrand(item.brand || '');
    setLocalMarking(item.marking || '');
  }

  // 3. ОТПРАВКА ДАННЫХ В РОДИТЕЛЬ (только когда убираем курсор из текстового поля)
  const handleBlur = () => {
    // Проверяем, было ли реальное изменение
    if (
      localName !== item.productName || 
      localBrand !== item.brand || 
      localMarking !== item.marking
    ) {
      onUpdate(index, {
        ...item,
        productName: localName,
        brand: localBrand,
        marking: localMarking
      });
    }
  };

  // 4. ОТПРАВКА ДАННЫХ ДЛЯ ТЕГОВ (TagsInput обновляется сразу по нажатию Enter, это не вызывает лагов)
  const handleTagsChange = (field, val) => {
    onUpdate(index, {
      ...item,
      productName: localName,
      brand: localBrand,
      marking: localMarking,
      [field]: val
    });
  };

  return (
    <Table.Tr>
      {/* КОЛОНКА 1: НАИМЕНОВАНИЕ */}
      <Table.Td style={{ verticalAlign: 'top' }}>
        <Stack gap="xs">
          <Textarea 
            label="Наименование"
            size="xs" autosize minRows={2}
            value={localName} 
            onChange={(e) => setLocalName(e.target.value)} // Меняем только локально
            onBlur={handleBlur} // Отправляем в модалку при потере фокуса
          />
          {item.tnvedCodes?.[0] && (
            <Badge size="xs" variant="light" color="gray">ТН ВЭД: {item.tnvedCodes[0]}</Badge>
          )}
        </Stack>
      </Table.Td>

      {/* КОЛОНКА 2: БРЕНД / МАРКИРОВКА */}
      <Table.Td style={{ verticalAlign: 'top' }}>
        <Stack gap="xs">
          <Textarea
            label="Бренд" size="xs" autosize
            value={localBrand} 
            onChange={(e) => setLocalBrand(e.target.value)}
            onBlur={handleBlur}
          />
          <Textarea
            label="Маркировка" size="xs" autosize
            value={localMarking} 
            onChange={(e) => setLocalMarking(e.target.value)}
            onBlur={handleBlur}
          />
        </Stack>
      </Table.Td>

      {/* КОЛОНКА 3: ТЭГИ (TagsInput) */}
      <Table.Td style={{ verticalAlign: 'top' }}>
        <Stack gap="xs">
          <TagsInput 
            label={`Модели (${item.models?.length || 0})`}
            size="xs"
            value={item.models || []} 
            onChange={(val) => handleTagsChange('models', val)}
          />
          <TagsInput 
            label={`Артикулы (${item.articles?.length || 0})`}
            size="xs"
            value={item.articles || []} 
            onChange={(val) => handleTagsChange('articles', val)}
          />
        </Stack>
      </Table.Td>

      {/* КОЛОНКА 4: УДАЛЕНИЕ / ДОБАВЛЕНИЕ */}
      <Table.Td style={{ verticalAlign: 'middle' }}>
        <Stack align="center" gap="sm">
          <ActionIcon color="red" variant="light" onClick={() => onDelete(index)}>
            <IconTrash size={16} />
          </ActionIcon>
          {isLast && onAdd && (
            <ActionIcon color="blue" variant="filled" onClick={onAdd}>
              <IconPlus size={16} />
            </ActionIcon>
          )}
        </Stack>
      </Table.Td>
    </Table.Tr>
  );
});

EditableProductRow.displayName = 'EditableProductRow';