
import { useRef, useEffect } from 'react';
import { Paper, Group, Text, Stack, Badge, ThemeIcon, Box, Tooltip } from '@mantine/core';
import { IconPhotoOff, IconExclamationCircleFilled, IconSparkles, IconDatabase, IconAlertTriangle, IconLock } from '@tabler/icons-react';

// Конфигурация статусов (Цвета и метки)
const STATUS_CONFIG = {
  NEW:          { color: 'gray',   label: 'Новая' },
  INACTIVE:     { color: 'gray',   label: 'Исключена', isInactive: true },
  AI_PROCESSED: { color: 'cyan', label: 'AI (Новый)', icon: IconSparkles },
  AI_LINKED:    { color: 'violet', label: 'AI (База)', icon: IconDatabase },
  AI_ERROR:     { color: 'red', label: 'Ошибка', icon: IconAlertTriangle },
  REVIEWED:     { color: 'blue',   label: 'Проверено' },
  DOUBTFUL:     { color: 'orange', label: 'Сомнительно' },
  VERIFIED:     { color: 'green',  label: 'Готово' },
  PROBLEM:      { color: 'red',    label: 'Проблема' },
};

const CancellableListImage = ({ src }) => {
  const imgRef = useRef(null);

  useEffect(() => {
    const currentImg = imgRef.current;
    
    return () => {
      // Жестко обрываем сетевой запрос, если компонент удаляется из DOM
      if (currentImg) {
        currentImg.src = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
      }
    };
  }, []);

  return (
    <img 
      ref={imgRef} 
      src={src} 
      loading="lazy" 
      decoding="async"
      style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
      alt="Миниатюра"
    />
  );
};

export function WorkplaceSidebarItem({ item, active, onClick, lockedBy}) {
  const imageUrl = item.photos?.[0] ? item.photos[0] : null;
  
  // 1. Определяем конфиг для текущего статуса (фолбек на NEW)
  const statusKey = item.status || 'NEW';
  const config = STATUS_CONFIG[statusKey] || STATUS_CONFIG.NEW;

  // 2. Стили для INACTIVE (полупрозрачность)
  const opacityStyle = config.isInactive ? { opacity: 0.6, filter: 'grayscale(100%)' } : {};

  return (
    <Paper
      onClick={onClick}
      radius={0}
      p="xs"
      // Фон меняется только при активности (выборе)
      bg={active ? 'blue.0' : 'transparent'}
      style={{
        cursor: 'pointer',
        borderBottom: '1px solid #f1f3f5',
        borderLeft: `4px solid var(--mantine-color-${config.color}-5)`,
        transition: 'all 0.2s ease',
        ...opacityStyle
      }}
    >
      <Group align="flex-start" wrap="nowrap">
        
        {/* Миниатюра фото */}
        <div style={{ 
            width: 64, height: 64, flexShrink: 0, 
            borderRadius: 4, overflow: 'hidden', 
            backgroundColor: '#f8f9fa', border: '1px solid #dee2e6',
            display: 'flex', alignItems: 'center', justifyContent: 'center'
        }}>
          {imageUrl ? (
            <CancellableListImage src={imageUrl} />
          ) : (
            <IconPhotoOff size={20} color="gray" />
          )}
        </div>

        {/* Текст и Инфо */}
        <Stack gap={2} style={{ flex: 1, overflow: 'hidden' }}>
          
          <Group justify="space-between" wrap="nowrap" align="center">
             {/* Название + Индикатор статуса */}
             <Group gap={6} style={{ flex: 1, overflow: 'hidden' }}>
                {/* Цветная точка статуса перед именем */}
                <Box 
                    w={8} h={8} 
                    bg={`var(--mantine-color-${config.color}-6)`} 
                    style={{ borderRadius: '50%', flexShrink: 0 }} 
                />
                
                <Text size="sm" fw={600} lineClamp={1} title={item.invoiceName}>
                    {item.invoiceName || 'Без названия'}
                </Text>

                {lockedBy && (
                  <Tooltip label={`Редактирует: ${lockedBy}`}>
                    <ThemeIcon size="xs" color="orange" variant="light">
                        <IconLock size={12} />
                    </ThemeIcon>
                  </Tooltip>
                )}
             </Group>

             {/* Иконка высокого приоритета */}
             {item.request?.priority === 'EXTRA' && (
                <IconExclamationCircleFilled size={20} color="var(--mantine-color-red-6)"/>
             )}
          </Group>
          
          <Text size="xs" c="dimmed" lineClamp={1}>
            {item.invoiceOriginalName || '-'}
          </Text>

          {/* Нижняя строка: ID заявки и Вес */}
          <Group justify="space-between" mt={4}>
             <Badge size="xs" variant="light" color="gray">
                #{item.requestId}
             </Badge>
             <Text size="xs" c="dimmed" fw={500}>
                {item.weight} кг
             </Text>
          </Group>

        </Stack>
      </Group>
    </Paper>
  );
}