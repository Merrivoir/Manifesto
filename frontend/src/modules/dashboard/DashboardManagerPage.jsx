import { useEffect } from 'react';
import { Container, Grid, Paper, Text, Group, Progress, Table, Avatar, Badge, ActionIcon, ThemeIcon } from '@mantine/core';
import { IconDotsVertical, IconUsers, IconAlertTriangle } from '@tabler/icons-react';
import { useHeader } from '../../components/HeaderContext';

const WORKERS_DATA = [
  { id: 1, name: 'Алексей К.', speed: 92, errors: 2, status: 'Active' },
  { id: 2, name: 'Мария С.', speed: 45, errors: 0, status: 'Away' },
  { id: 3, name: 'Иван П.', speed: 78, errors: 5, status: 'Active' },
];

export function DashboardManagerPage() {
  const { updateHeader } = useHeader();

  useEffect(() => {
    updateHeader('📊 Обзор Отдела', <Text c="dimmed">Сводка за сегодня</Text>);
    return () => updateHeader('', null);
  }, [updateHeader]);

  return (
    <Container size="xl" mt="md">
      
      {/* ВЕРХНИЕ МЕТРИКИ */}
      <Grid mb="lg">
         <Grid.Col span={4}>
            <Paper withBorder p="md" radius="md">
               <Text c="dimmed" tt="uppercase" fw={700} size="xs">Заявок в работе</Text>
               <Group align="flex-end" gap="xs">
                  <Text fw={700} size="2xl">8</Text>
                  <Text c="blue" fw={500} size="sm">из 12</Text>
               </Group>
               <Progress mt="md" size="lg" radius="xl" sections={[
                  { value: 40, color: 'blue', tooltip: 'В работе' },
                  { value: 20, color: 'orange', tooltip: 'Проверка' },
                  { value: 15, color: 'green', tooltip: 'Готово' },
               ]} />
            </Paper>
         </Grid.Col>
         
         <Grid.Col span={4}>
            <Paper withBorder p="md" radius="md">
               <Text c="dimmed" tt="uppercase" fw={700} size="xs">Ср. время обработки</Text>
               <Group align="flex-end" gap="xs">
                  <Text fw={700} size="2xl">1.5</Text>
                  <Text c="dimmed" size="sm">дня</Text>
               </Group>
               <Text c="teal" size="xs" mt="xs">▼ на 4 часа быстрее нормы</Text>
            </Paper>
         </Grid.Col>

         <Grid.Col span={4}>
            <Paper withBorder p="md" radius="md" bg="red.0">
               <Group>
                  <ThemeIcon color="red" variant="light"><IconAlertTriangle/></ThemeIcon>
                  <Text c="red.9" fw={700}>Внимание!</Text>
               </Group>
               <Text size="sm" mt="xs">2 заявки висят в статусе СОМНЕНИЕ более 24 часов.</Text>
            </Paper>
         </Grid.Col>
      </Grid>

      {/* ТАБЛИЦА ЭФФЕКТИВНОСТИ */}
      <Paper withBorder radius="md" p="md">
         <Group justify="space-between" mb="md">
            <Group>
               <IconUsers size={20} color="gray"/>
               <Text fw={600}>Производительность команды</Text>
            </Group>
         </Group>

         <Table verticalSpacing="sm">
            <Table.Thead>
               <Table.Tr>
                  <Table.Th>Сотрудник</Table.Th>
                  <Table.Th>Статус</Table.Th>
                  <Table.Th>Скорость (items/hour)</Table.Th>
                  <Table.Th>Ошибки</Table.Th>
                  <Table.Th></Table.Th>
               </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
               {WORKERS_DATA.map(w => (
                  <Table.Tr key={w.id}>
                     <Table.Td>
                        <Group gap="sm">
                           <Avatar radius="xl" color="blue">{w.name.charAt(0)}</Avatar>
                           <Text fw={500} size="sm">{w.name}</Text>
                        </Group>
                     </Table.Td>
                     <Table.Td>
                        <Badge dot color={w.status === 'Active' ? 'green' : 'gray'}>{w.status}</Badge>
                     </Table.Td>
                     <Table.Td>
                        <Group gap="xs">
                           <Text size="sm" w={30}>{w.speed}</Text>
                           <Progress value={w.speed} color={w.speed > 80 ? 'teal' : w.speed > 50 ? 'blue' : 'orange'} size="sm" w={100} />
                        </Group>
                     </Table.Td>
                     <Table.Td>
                        <Text c={w.errors > 3 ? 'red' : 'dimmed'}>{w.errors} шт</Text>
                     </Table.Td>
                     <Table.Td>
                        <ActionIcon variant="subtle" color="gray"><IconDotsVertical size={16}/></ActionIcon>
                     </Table.Td>
                  </Table.Tr>
               ))}
            </Table.Tbody>
         </Table>
      </Paper>
    </Container>
  );
}