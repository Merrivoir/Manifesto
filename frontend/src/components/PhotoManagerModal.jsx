// frontend/src/components/PhotoManagerModal.jsx

import { useState, useEffect } from 'react';
import { Modal, Group, Button, Stack, Text, ScrollArea, Image, Badge, Paper, ActionIcon, FileButton, Tooltip } from '@mantine/core';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { IconDeviceFloppy, IconPhoto, IconPlus, IconX, IconLink } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { requestsApi } from '../modules/requests/api.requests';

export function PhotoManagerModal({ opened, onClose, items, onSaveSuccess, groupColors }) {
  const [localItems, setLocalItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [changedItemIds, setChangedItemIds] = useState(new Set());
  const [blobFileMap, setBlobFileMap] = useState({});

  // --- ЭФФЕКТ ПРИ ОТКРЫТИИ ---
  useEffect(() => {
    if (opened && items) {
      // Глубокое копирование, чтобы не мутировать пропсы
      setLocalItems(JSON.parse(JSON.stringify(items)));
      
      // Сброс всех изменений
      setChangedItemIds(new Set());
      setBlobFileMap({}); // <--- Очищаем карту файлов при каждом открытии
    }
  }, [opened, items]);

  // --- 1. DRAG & DROP ---
  const onDragEnd = (result) => {
    const { source, destination } = result;
    
    // Если бросили за пределами или вернули на то же место
    if (!destination) return;
    if (source.droppableId === destination.droppableId && source.index === destination.index) return;

    // Находим индексы товаров в массиве
    const sourceIdx = localItems.findIndex(i => String(i.id) === source.droppableId);
    const destIdx = localItems.findIndex(i => String(i.id) === destination.droppableId);

    if (sourceIdx === -1 || destIdx === -1) return;

    const newItems = [...localItems];
    const sourceItem = newItems[sourceIdx];
    const destItem = newItems[destIdx];

    // 1. Вырезаем фото из источника
    const [movedPhoto] = sourceItem.photos.splice(source.index, 1);
    
    // 2. Вставляем в приемник
    destItem.photos.splice(destination.index, 0, movedPhoto);

    // 🔥 БОЛЬШЕ НЕ НУЖНО БЛОКИРОВАТЬ BLOB-ФОТО!
    // Благодаря blobFileMap, файл "путешествует" вместе со ссылкой.
    // При сохранении мы просто найдем файл по ссылке movedPhoto, где бы она ни находилась.

    // 3. Помечаем оба товара как измененные
    const newSet = new Set(changedItemIds);
    newSet.add(sourceItem.id);
    newSet.add(destItem.id);
    setChangedItemIds(newSet);

    setLocalItems(newItems);
  };

  // --- 2. ДОБАВЛЕНИЕ ФОТО ---
  const handleAddPhoto = (itemId, file) => {
    if (!file) return;
      
    const itemIdx = localItems.findIndex(i => i.id === itemId);
    if (itemIdx === -1) return;

    const blobUrl = URL.createObjectURL(file);
      
    // 1. Сохраняем связь URL -> Файл для будущей загрузки
    setBlobFileMap(prev => ({ ...prev, [blobUrl]: file }));

    // 2. Обновляем UI (Добавляем фото в начало списка)
    const newItems = [...localItems];
    newItems[itemIdx].photos.unshift(blobUrl); 
    setLocalItems(newItems);

    // 3. 🔥 ВАЖНО: Помечаем товар как измененный
    // Если этого не сделать, handleSave не "зайдет" в этот товар и не начнет загрузку
    setChangedItemIds(prev => {
        const next = new Set(prev);
        next.add(itemId);
        return next;
    });
  };

  // --- 3. УДАЛЕНИЕ ФОТО ---
  const handleDeletePhoto = (itemId, index) => {
    const itemIdx = localItems.findIndex(i => i.id === itemId);
    if (itemIdx === -1) return;

    const newItems = [...localItems];
    const item = newItems[itemIdx];
    const photoUrlToDelete = item.photos[index];

    // Если это новое фото (blob), удаляем его из "очереди на загрузку" (blobFileMap)
    if (photoUrlToDelete.startsWith('blob:')) {
      setBlobFileMap(prev => {
        const next = { ...prev };
        delete next[photoUrlToDelete]; // Просто удаляем ключ
        return next;
      });
      // Хорошая практика: освободить память браузера
      URL.revokeObjectURL(photoUrlToDelete);
    }

    // Удаляем из визуального списка
    item.photos.splice(index, 1);

    // Помечаем товар как измененный
    // (Важно: даже если мы удалили только что добавленное фото и вернулись к исходному состоянию,
    //  лучше перезаписать список на сервере, чтобы гарантировать порядок)
    setChangedItemIds(prev => {
      const next = new Set(prev);
      next.add(itemId);
      return next;
    });
      
    setLocalItems(newItems);
  };

  // --- 4. СОХРАНЕНИЕ ---
  const handleSave = async () => {
  setLoading(true);
  try {
    // Проходимся по всем измененным товарам
    const promises = Array.from(changedItemIds).map(async (id) => {
      const item = localItems.find(i => i.id === id);
      if (!item) return;

      // Создаем копию массива фото, которую будем мутировать
      const finalPhotosList = [];

      // Проходимся по каждому фото в текущем порядке UI
      for (const photoUrl of item.photos) {
        
        if (photoUrl.startsWith('blob:')) {
          // АГА! Это новое фото. Нам нужно его сначала загрузить.
          const file = blobFileMap[photoUrl];
          
          if (file) {
            // 1. Грузим на сервер
            const response = await requestsApi.uploadItemPhoto(id, file);
            // Предполагаем, что сервер возвращает { url: "..." } или массив фото
            // Допустим, сервер вернул объект нового фото или просто путь
            const newServerUrl = response.data.url; // <-- Подставь свое поле из ответа
            
            // 2. Добавляем в финальный список реальный URL
            finalPhotosList.push(newServerUrl);
          }
        } else {
          // Это старое фото, просто оставляем его на своем месте
          finalPhotosList.push(photoUrl);
        }
      }

      // 3. Теперь отправляем ИДЕАЛЬНЫЙ список с правильным порядком
      return requestsApi.updateItem(id, { photos: finalPhotosList });
    });

    await Promise.all(promises);

    notifications.show({ title: 'Готово', message: 'Все сохранено идеально', color: 'green' });
    onSaveSuccess();
    onClose();

  } catch (e) {
    console.error(e);
    notifications.show({ title: 'Ошибка', message: 'Сбой сохранения', color: 'red' });
  } finally {
    setLoading(false);
  }
};

  return (
    <Modal 
      opened={opened} onClose={onClose} 
      title={<Group><IconPhoto/><Text fw={700}>Диспетчер фотографий</Text></Group>}
      fullScreen
      zIndex={300}
      styles={{ body: { backgroundColor: '#f8f9fa' } }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 80px)' }}>
        
        <DragDropContext onDragEnd={onDragEnd}>
          <ScrollArea style={{ flex: 1 }}>
            <Stack gap="xs" p="sm">
              {localItems.map((item, index) => {
                // 1. ОПРЕДЕЛЯЕМ СОСЕДЕЙ ПО ГРУППЕ
                // Важно: Сравниваем именно groupId, так как это надежный идентификатор сплита
                const prevItem = localItems[index - 1];
                const nextItem = localItems[index + 1];

                const currentGroupId = item.groupId;
                // Является ли этот элемент началом группы? (если у пред. элемента другая группа или его нет)
                const isGroupStart = !currentGroupId || !prevItem || prevItem.groupId !== currentGroupId;
                // Является ли этот элемент концом группы?
                const isGroupEnd = !currentGroupId || !nextItem || nextItem.groupId !== currentGroupId;
                
                // Есть ли у элемента вообще группа?
                const isGrouped = !!currentGroupId;

                // 2. БЕРЕМ ЦВЕТ ИЗ ПРОПСОВ
                const groupColor = isGrouped ? (groupColors[currentGroupId] || 'gray') : 'transparent';

                // 3. ВЫЧИСЛЯЕМ СТИЛИ ДЛЯ "СЛИЯНИЯ"
                // Скругление: только внешние углы группы
                const borderRadius = isGrouped 
                  ? `${isGroupStart ? '8px' : '0'} ${isGroupStart ? '8px' : '0'} ${isGroupEnd ? '8px' : '0'} ${isGroupEnd ? '8px' : '0'}`
                  : '8px';
                
                // Отступ снизу: если это не конец группы, отступ минимальный (1px для границы)
                // Если конец группы или одиночка - стандартный отступ (16px)
                const marginBottom = (!isGrouped || isGroupEnd) ? 0 : 0;
                
                // Границы: убираем двойные границы внутри группы
                const borderTop = (!isGrouped || isGroupStart) ? '1px solid #dee2e6' : 'none';
                const borderBottom = '1px solid #dee2e6';

                return (
                  <Paper 
                    key={item.id} 
                    p="sm" 
                    shadow="sm" 
                    style={{
                      position: 'relative',
                      zIndex: 1,
                      borderRadius: borderRadius,
                      marginBottom: marginBottom,
                        
                      // Границы
                      border: '1px solid #dee2e6', // Базовая граница
                      borderTop: borderTop,
                      borderBottom: borderBottom,
                      // Цветная полоса слева (Индикатор группы)
                      borderLeft: isGrouped ? `5px solid ${groupColor}` : '1px solid #dee2e6',
                        
                      transition: 'all 0.2s ease'
                    }}
                  >
                    {/* Декоративная "скрепка", если это продолжение группы */}
                    {isGrouped && !isGroupStart && (
                      <div style={{
                        position: 'absolute', left: -11, top: -10, zIndex: 10,
                        backgroundColor: '#f8f9fa', // Цвет фона модалки
                        padding: 2, borderRadius: '50%',
                        border: `1px solid #dee2e6`
                      }}>
                        <IconLink size={14} color={groupColor} style={{ display: 'block' }} />
                      </div>
                    )}

                    <Group align="flex-start" wrap="nowrap">
                      
                      {/* ИНФО О ТОВАРЕ */}
                      <div style={{ width: 250, flexShrink: 0 }}>
                        <Group mb={5} gap="xs">
                          {/* Красим бейдж номера в цвет группы */}
                          <Badge  
                            size="lg" 
                            color={isGrouped ? groupColor : 'gray'}
                            variant={isGrouped ? "filled" : "light"}
                            styles={{ root: { backgroundColor: isGrouped ? groupColor : undefined } }}
                          >
                            {item.rowNumber}
                          </Badge>
                          <Text fw={700} size="sm" lineClamp={1} title={item.invoiceName}>
                            {item.invoiceName || 'Без названия'}
                          </Text>
                        </Group>
                          
                        <Text size="xs" c="dimmed" lineClamp={2} mb={6}>{item.invoiceOriginalName}</Text>
                          
                        <Group gap={6}>
                          <Badge variant="dot" size="xs" color="gray">{item.weight} кг</Badge>
                          <Badge variant="dot" size="xs" color="gray">{item.quantity} шт</Badge>
                          {isGrouped && (
                            <Badge size="xs" variant="outline" color={groupColor} style={{ marginLeft: 'auto' }}>
                              Сплит
                            </Badge>
                          )}
                        </Group>
                      </div>

                    {/* ЗОНА ФОТО */}
                    <Droppable droppableId={String(item.id)} direction="horizontal">
                      {(provided, snapshot) => (
                        <div 
                          ref={provided.innerRef} 
                          {...provided.droppableProps}
                          style={{ 
                            flex: 1, display: 'flex', flexWrap: 'wrap', gap: 8, minHeight: 80, padding: 6,
                            backgroundColor: snapshot.isDraggingOver ? '#e6fcf5' : '#3d9af7a4',
                            borderRadius: 6,
                            border: snapshot.isDraggingOver ? '2px dashed #0ca678' : '1px solid transparent'
                          }}
                        >
                          {/* КНОПКА ДОБАВИТЬ */}
                          <FileButton onChange={(file) => handleAddPhoto(item.id, file)} accept="image/png,image/jpeg">
                            {(props) => (
                              <Tooltip label="Добавить фото">
                                <ActionIcon {...props} variant="white" color="blue" size={70} radius="md" style={{ border: '1px dashed #adb5bd' }}>
                                  <IconPlus size={24} />
                                </ActionIcon>
                              </Tooltip>
                            )}
                          </FileButton>

                          {/* СПИСОК ФОТО */}
                          {item.photos.map((photoUrl, index) => (
                            <Draggable key={`${item.id}-${index}`} draggableId={`${item.id}-${photoUrl}`} index={index}>
                              {(provided, snapshot) => (
                                <div
                                  ref={provided.innerRef}
                                  {...provided.draggableProps}
                                  {...provided.dragHandleProps}
                                  style={{ 
                                    ...provided.draggableProps.style,
                                    left: 'auto', top: 'auto', 
                                    position: 'relative',
                                    width: 70, height: 70
                                  }}
                                >
                                  <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                                      <Image 
                                        src={photoUrl} w={70} h={70} radius="md" fit="cover"
                                        style={{ 
                                          border: '1px solid #dee2e6',
                                          boxShadow: snapshot.isDragging ? '0 5px 15px rgba(0,0,0,0.2)' : 'none',
                                          cursor: 'grab'
                                        }}
                                      />
                                      {/* КНОПКА УДАЛЕНИЯ */}
                                      <ActionIcon 
                                        color="red" variant="filled" size={18} radius="xl"
                                        style={{ position: 'absolute', top: -6, right: -6, zIndex: 10 }}
                                        onClick={() => handleDeletePhoto(item.id, index)}
                                      >
                                        <IconX size={12} />
                                      </ActionIcon>
                                  </div>
                                </div>
                              )}
                            </Draggable>
                          ))}
                          {provided.placeholder}
                        </div>
                      )}
                    </Droppable>

                  </Group>
                </Paper>
              )}
            )}
            </Stack>
          </ScrollArea>
        </DragDropContext>

        <Paper p="md" withBorder style={{ zIndex: 10 }}>
           <Group justify="flex-end">
              <Button variant="default" onClick={onClose}>Отмена</Button>
              <Button 
                onClick={handleSave} 
                color="green" 
                loading={loading}
                disabled={changedItemIds.size === 0}
                leftSection={<IconDeviceFloppy size={20}/>}
              >
                Сохранить изменения ({changedItemIds.size})
              </Button>
           </Group>
        </Paper>

      </div>
    </Modal>
  );
}