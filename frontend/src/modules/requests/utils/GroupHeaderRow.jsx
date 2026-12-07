// src/modules/requests/components/GroupHeaderRow.jsx

import { Table, Group, Text, Badge, ActionIcon } from '@mantine/core';
import { IconChevronDown, IconChevronRight, IconBoxModel2 } from '@tabler/icons-react';

export const GroupHeaderRow = ({ 
  items, 
  isCollapsed, 
  onToggle, 
  groupColor,
  isValid,
  targetWeight 
}) => {
  const currentWeight = items.reduce((sum, i) => sum + (parseFloat(i.weight) || 0), 0);
  
  return (
    <Table.Tr bg="gray.0" style={{ borderLeft: `4px solid ${groupColor}` }}>
      <Table.Td colSpan={7} p={0}>
        <Group 
            p="xs" 
            style={{ cursor: 'pointer' }} 
            onClick={onToggle}
            justify="space-between"
        >
          <Group gap="xs">
            <ActionIcon variant="subtle" size="sm" color="dark">
               {isCollapsed ? <IconChevronRight size={16} /> : <IconChevronDown size={16} />}
            </ActionIcon>
            <IconBoxModel2 size={20} color={groupColor} />
            <Text fw={600} size="sm">Сборная группа</Text>
            <Badge size="sm" variant="outline" color="gray">{items.length} поз.</Badge>
          </Group>

          <Group gap="md" mr="md">
             <Text size="sm" c="dimmed">
               Вес группы: <Text span fw={700} c={isValid ? 'dark' : 'red'}>{currentWeight.toFixed(3)}</Text> / {targetWeight.toFixed(3)} кг
             </Text>
             {!isValid && <Badge color="red" size="xs">Ошибка веса</Badge>}
          </Group>
        </Group>
      </Table.Td>
    </Table.Tr>
  );
};