import { useEffect } from 'react';
import { 
  Container, Grid, Paper, Group, Text, RingProgress, 
  SimpleGrid, ThemeIcon, Stack, Badge, Progress, Timeline, 
  ActionIcon
} from '@mantine/core';
import { 
  IconArrowUpRight, IconArrowDownRight, IconBoxSeam, 
  IconUsers, IconActivity, IconServer, IconBrain, 
  IconFileCheck, IconTruckDelivery 
} from '@tabler/icons-react';
import { useHeader } from '../../components/HeaderContext';

// --- КОМПОНЕНТ КАРТОЧКИ СТАТИСТИКИ ---
function StatCard({ title, value, diff, icon: Icon }) {
  const isPositive = diff > 0;
  return (
    <Paper withBorder p="md" radius="md">
      <Group justify="space-between">
        <Text size="xs" c="dimmed" fw={700} tt="uppercase">
          {title}
        </Text>
        <ThemeIcon color="gray" variant="light" size="sm">
          <Icon size={16} />
        </ThemeIcon>
      </Group>

      <Group align="flex-end" gap="xs" mt={25}>
        <Text fw={700} size="xl">{value}</Text>
        <Text c={isPositive ? 'teal' : 'red'} size="sm" fw={500} style={{ display: 'flex', alignItems: 'center' }}>
          <span>{diff}%</span>
          {isPositive ? <IconArrowUpRight size={16} stroke={1.5} /> : <IconArrowDownRight size={16} stroke={1.5} />}
        </Text>
      </Group>

      <Text fz="xs" c="dimmed" mt={7}>
        По сравнению с прошлой неделей
      </Text>
    </Paper>
  );
}

export function DashboardAdminPage() {
  const { updateHeader } = useHeader();

  // Устанавливаем заголовок при монтировании
  useEffect(() => {
    updateHeader(
      '🚀 Центр Управления',
      <Group gap="xs">
        <Badge variant="dot" color="green" size="lg">Система в норме</Badge>
        <Text size="sm" c="dimmed">v.2.0.1 (Alpha)</Text>
      </Group>
    );
    // Очистка при размонтировании
    return () => updateHeader('', null);
  }, [updateHeader]);

  return (
    <Container size="xl" mt="md" pb="xl">
      
      {/* 1. ВЕРХНИЙ РЯД: ОСНОВНЫЕ МЕТРИКИ */}
      <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md" mb="lg">
        <StatCard 
          title="Активные заявки" 
          value="42" 
          diff={18} 
          icon={IconBoxSeam} 
        />
        <StatCard 
          title="Обработано товаров" 
          value="1,893" 
          diff={-5} 
          icon={IconFileCheck} 
        />
        <StatCard 
          title="Новые клиенты" 
          value="12" 
          diff={32} 
          icon={IconUsers} 
        />
      </SimpleGrid>

      <Grid gutter="md">
        
        {/* 2. ЛЕВАЯ КОЛОНКА: СТАТУС СИСТЕМЫ */}
        <Grid.Col span={{ base: 12, md: 8 }}>
          <Stack>
            {/* Блок ИИ и Сервера */}
            <Paper withBorder p="md" radius="md">
              <Group justify="space-between" mb="md">
                <Group>
                   <ThemeIcon variant="light" size="lg" color="violet"><IconBrain size={22}/></ThemeIcon>
                   <Text fw={600}>Gemini AI Status</Text>
                </Group>
                <Badge color="violet">ONLINE</Badge>
              </Group>
              
              <Grid>
                 <Grid.Col span={6}>
                    <Group>
                       <RingProgress
                        size={80}
                        roundCaps
                        thickness={8}
                        sections={[{ value: 65, color: 'violet' }]}
                        label={
                          <Text c="violet" fw={700} ta="center" size="sm">
                            65%
                          </Text>
                        }
                      />
                      <div>
                        <Text c="dimmed" size="xs" tt="uppercase" fw={700}>Точность подбора</Text>
                        <Text fw={700} size="lg">Высокая</Text>
                      </div>
                    </Group>
                 </Grid.Col>
                 <Grid.Col span={6} style={{ borderLeft: '1px solid #eee' }}>
                    <Stack justify="center" h="100%" pl="md">
                       <Text size="xs" c="dimmed">API Latency</Text>
                       <Group align="baseline" gap={5}>
                          <Text fw={700} size="xl">142</Text>
                          <Text size="xs" c="dimmed">ms</Text>
                       </Group>
                       <Progress value={40} color="violet" size="sm" mt={5}/>
                    </Stack>
                 </Grid.Col>
              </Grid>
            </Paper>

            {/* График загрузки (Имитация) */}
            <Paper withBorder p="md" radius="md">
               <Text fw={600} mb="md">Загрузка отдела декларирования</Text>
               <Stack gap="xs">
                  <Group justify="space-between">
                     <Text size="sm">Иван П.</Text>
                     <Text size="sm" fw={700}>85%</Text>
                  </Group>
                  <Progress value={85} color="blue" animated />
                  
                  <Group justify="space-between" mt="xs">
                     <Text size="sm">Мария С.</Text>
                     <Text size="sm" fw={700}>45%</Text>
                  </Group>
                  <Progress value={45} color="cyan" />
                  
                  <Group justify="space-between" mt="xs">
                     <Text size="sm">Алексей К.</Text>
                     <Text size="sm" fw={700}>62%</Text>
                  </Group>
                  <Progress value={62} color="teal" />
               </Stack>
            </Paper>
          </Stack>
        </Grid.Col>

        {/* 3. ПРАВАЯ КОЛОНКА: ЛЕНТА СОБЫТИЙ */}
        <Grid.Col span={{ base: 12, md: 4 }}>
           <Paper withBorder p="md" radius="md" h="100%">
              <Group justify="space-between" mb="lg">
                 <Text fw={600}>Лента событий</Text>
                 <ActionIcon variant="subtle" color="gray"><IconActivity size={16}/></ActionIcon>
              </Group>

              <Timeline active={1} bulletSize={24} lineWidth={2}>
                <Timeline.Item bullet={<IconTruckDelivery size={12} />} title="Груз прибыл">
                  <Text c="dimmed" size="xs">Заявка #1024 от Apple Inc.</Text>
                  <Text size="xs" mt={4}>2 часа назад</Text>
                </Timeline.Item>

                <Timeline.Item bullet={<IconBrain size={12} />} title="Авто-классификация" color="violet">
                  <Text c="dimmed" size="xs">AI распознал 150 позиций</Text>
                  <Text size="xs" mt={4}>4 часа назад</Text>
                </Timeline.Item>

                <Timeline.Item bullet={<IconUsers size={12} />} title="Новый клиент" color="green">
                  <Text c="dimmed" size="xs">ООО ТехноИмпорт зарегистрирован</Text>
                  <Text size="xs" mt={4}>Вчера</Text>
                </Timeline.Item>

                <Timeline.Item title="Обновление системы" bullet={<IconServer size={12} />} color="blue">
                  <Text c="dimmed" size="xs">Бэкенд обновлен до v1.4</Text>
                  <Text size="xs" mt={4}>2 дня назад</Text>
                </Timeline.Item>
              </Timeline>
           </Paper>
        </Grid.Col>

      </Grid>
    </Container>
  );
}