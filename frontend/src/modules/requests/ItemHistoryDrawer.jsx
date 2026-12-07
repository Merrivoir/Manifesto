
import { Drawer, Timeline, Text, Badge, Group, Paper, ScrollArea } from '@mantine/core';
import { IconEdit, IconExchange, IconLink, IconInfoCircle } from '@tabler/icons-react';

// Функция для выбора иконки в зависимости от типа события
const getHistoryIcon = (type) => {
  switch (type) {
    case 'DATA_UPDATE': return <IconEdit size={16} />;
    case 'STATUS_CHANGE': return <IconExchange size={16} />;
    case 'MERGE': return <IconLink size={16} />;
    default: return <IconInfoCircle size={16} />;
  }
};

// Функция для выбора цвета в зависимости от типа
const getHistoryColor = (type) => {
  switch (type) {
    case 'DATA_UPDATE': return 'blue';
    case 'STATUS_CHANGE': return 'orange';
    case 'MERGE': return 'grape';
    default: return 'gray';
  }
};

export const ItemHistoryDrawer = ({ opened, onClose, item }) => {
  // Защита от рендера без данных
  if (!item) return null;

  // Достаем историю. Если массив пуст или undefined — подстраховываемся
  const history = item.historyLog || [];

  return (
    <Drawer 
      opened={opened} 
      onClose={onClose} 
      title={<Text fw={600}>История: {item.invoiceName || `Позиция #${item.id}`}</Text>}
      position="right"
      size="md"
      scrollAreaComponent={ScrollArea.Autosize}
    >
      {history.length === 0 ? (
        <Text c="dimmed" ta="center" mt="xl">История пуста</Text>
      ) : (
        <Timeline active={history.length} bulletSize={24} lineWidth={2}>
          {history.map((entry) => (
            <Timeline.Item 
              key={entry.id} 
              title={entry.title || 'Событие'}
              bullet={getHistoryIcon(entry.type)}
              color={getHistoryColor(entry.type)}
            >
              {/* Дата события */}
              <Text c="dimmed" size="xs" mt={4}>
                {new Date(entry.createdAt).toLocaleString('ru-RU', {
                  day: '2-digit', month: '2-digit', year: 'numeric',
                  hour: '2-digit', minute: '2-digit'
                })}
              </Text>
              
              {/* Кто сделал */}
              <Group gap="xs" mt="xs" mb={4}>
                <Badge size="xs" variant="light" color={entry.actor === 'AI' ? 'violet' : 'gray'}>
                  {entry.actor}
                </Badge>
                <Text size="sm" fw={500}>
                  {entry.actorName}
                </Text>
              </Group>

              {/* Само содержимое */}
              <Paper p="xs" withBorder bg="var(--mantine-color-gray-0)" mt="xs">
                <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                  {entry.content}
                </Text>
              </Paper>
            </Timeline.Item>
          ))}
        </Timeline>
      )}
    </Drawer>
  );
};