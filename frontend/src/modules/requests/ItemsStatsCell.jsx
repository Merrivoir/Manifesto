import { Group, Tooltip, Text, Progress, Flex, Badge } from '@mantine/core';

const ITEM_STATUS_CONFIG = {
  NEW: { label: 'Новая', description: 'Только что загружена, еще ничего не делали', color: 'gray' },
  INACTIVE: { label: 'Исключена', description: 'Помечена как "не кодировать"', color: 'dimmed' },
  AI_PROCESSING: { label: 'В процессе обработки ИИ', description: 'ИИ взял позицию в работу', color: 'light-blue' },
  AI_PROCESSED: { label: 'Обработано ИИ', description: 'ИИ предложил код, но человек еще не смотрел', color: 'cyan' },
  AI_LINKED: { label: 'Обработано ИИ', description: 'Привязано к известному товару', color: 'magenta' },
  AI_ERROR: { label: 'Ошибка ИИ', description: 'Позицию можно отправить на повторную обработку', color: 'red' },
  REVIEWED: { label: 'Проверено', description: 'Декларант посмотрел и считает, что код верный.', color: 'blue' },
  DOUBTFUL: { label: 'Сомнительно', description: 'Декларант не уверен, требуется помощь менеджера.', color: 'orange' },
  VERIFIED: { label: 'Готово', description: 'Менеджер утвердил позицию. Финальный статус', color: 'green' },
  PROBLEM: { label: 'Проблема', description: 'Невозможно классифицировать (нет фото, непонятно что это, запрещено)', color: 'red' }
}

export function ItemStatsCell({ stats }) {
  if (!stats || !stats.TOTAL) {
    return <Text size="sm" c="dimmed">0 позиций</Text>;
  }

  const { TOTAL, INACTIVE, ...statuses } = stats;

  // Отфильтровываем только те статусы, где счетчик > 0
  const activeStatuses = Object.entries(statuses).filter(([, count]) => count > 0);

  let INWORK = TOTAL - INACTIVE;

  return (
    <Flex direction="column" gap={6} style={{ minWidth: '120px' }}>
      
      {/* Верхняя строка: Общее число и компактные кружочки-счетчики */}
      <Group justify="space-between" wrap="nowrap">
        <Text size="sm" fw={600} lh={1}>
          {INWORK} шт.
        </Text>
        
        <Group gap={4} wrap="nowrap">
          {activeStatuses.map(([status, count]) => {
            const config = ITEM_STATUS_CONFIG[status];
            return (
              <Tooltip key={status} label={`${config.label}: ${count}`} withArrow position="top">
                <Badge 
                  size="sm" 
                  variant="light" 
                  color={config.color} 
                  circle 
                  style={{ padding: 0, width: 20, height: 20 }}
                >
                  {count}
                </Badge>
              </Tooltip>
            );
          })}
        </Group>
      </Group>

      {/* Нижняя строка: Сегментированный прогресс-бар */}
      <Progress.Root size="md" radius="xl">
        {activeStatuses.map(([status, count]) => {
          if (status == 'INACTIVE') return
          const config = ITEM_STATUS_CONFIG[status];
          const percent = (count / INWORK) * 100;
          
          return (
            <Tooltip key={status} label={`${config.label} (${Math.round(percent)}%)`} withArrow>
              <Progress.Section 
                value={percent} 
                color={config.color} 
              />
            </Tooltip>
          );
        })}
      </Progress.Root>

    </Flex>
  );
}
