import { useEffect } from 'react';
import { Container, Grid, Paper, Text, Group, RingProgress, Stack, Button, ThemeIcon, Progress, SimpleGrid, Badge } from '@mantine/core';
import { IconCheck, IconTrophy, IconArrowRight, IconBolt } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { useHeader } from '../../components/HeaderContext';
//import { useAuth } from '../../components/AuthContext';

export function DashboardWorkerPage() {
  const { updateHeader } = useHeader();
  //const { user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    updateHeader('⚡ Моя Статистика', <Badge color="yellow" variant="light">Pro account</Badge>);
    return () => updateHeader('', null);
  }, [updateHeader]);

  return (
    <Container size="xl" mt="md">
      <Grid gutter="md">
        
        {/* ЛЕВАЯ КОЛОНКА: KPI И ТОЧНОСТЬ */}
        <Grid.Col span={{ base: 12, md: 8 }}>
           <SimpleGrid cols={2} spacing="md" mb="md">
              <Paper withBorder p="md" radius="md" bg="blue.0">
                 <Group>
                    <ThemeIcon size="xl" radius="md" color="blue"><IconCheck size={28}/></ThemeIcon>
                    <div>
                       <Text c="dimmed" size="xs" tt="uppercase" fw={700}>Обработано сегодня</Text>
                       <Text fw={700} size="2xl">142</Text>
                    </div>
                 </Group>
              </Paper>
              <Paper withBorder p="md" radius="md">
                 <Group>
                    <ThemeIcon size="xl" radius="md" color="orange"><IconBolt size={28}/></ThemeIcon>
                    <div>
                       <Text c="dimmed" size="xs" tt="uppercase" fw={700}>Текущая серия</Text>
                       <Text fw={700} size="2xl">45 мин</Text>
                    </div>
                 </Group>
              </Paper>
           </SimpleGrid>

           <Paper withBorder p="xl" radius="md">
              <Group justify="space-between" mb="lg">
                 <div>
                    <Text fw={700} size="lg">Точность кодирования</Text>
                    <Text c="dimmed" size="sm">На основе проверок менеджера</Text>
                 </div>
                 <Badge size="lg" color="green">Отлично</Badge>
              </Group>
              
              <Group justify="center" gap={50}>
                 <Stack align="center" gap={0}>
                    <RingProgress 
                       size={140} thickness={12} roundCaps 
                       sections={[{ value: 98, color: 'green' }]} 
                       label={<Text ta="center" fw={700} size="xl">98%</Text>} 
                    />
                    <Text fw={500} mt="xs">Общая точность</Text>
                 </Stack>

                 <Stack align="center" gap={0}>
                    <RingProgress 
                       size={140} thickness={12} roundCaps 
                       sections={[{ value: 12, color: 'red' }, { value: 88, color: 'gray.3' }]} 
                       label={<Text ta="center" fw={700} size="xl" c="red">12%</Text>} 
                    />
                    <Text fw={500} mt="xs">Возвратов (Doubt)</Text>
                 </Stack>
              </Group>
           </Paper>
        </Grid.Col>

        {/* ПРАВАЯ КОЛОНКА: МОТИВАЦИЯ И ДЕЙСТВИЕ */}
        <Grid.Col span={{ base: 12, md: 4 }}>
           <Paper withBorder p="md" radius="md" h="100%" style={{ display: 'flex', flexDirection: 'column' }}>
              <Stack align="center" mt="xl">
                 <ThemeIcon size={80} radius={100} variant="light" color="indigo">
                    <IconTrophy size={40} />
                 </ThemeIcon>
                 <Text fw={700} size="xl">Лидер дня</Text>
                 <Text c="dimmed" ta="center">Вы входите в топ-3 исполнителей сегодня. Так держать!</Text>
              </Stack>

              <div style={{ flex: 1 }}></div>

              <Paper bg="gray.1" p="md" radius="md" mt="xl">
                 <Group justify="space-between" mb={5}>
                    <Text size="sm" fw={600}>Очередь задач</Text>
                    <Text size="sm">15 шт</Text>
                 </Group>
                 <Progress value={60} color="indigo" size="sm" mb="md"/>
                 
                 <Button 
                    fullWidth size="md" color="indigo" 
                    rightSection={<IconArrowRight size={18}/>}
                    onClick={() => navigate('/workplace')}
                 >
                    Продолжить работу
                 </Button>
              </Paper>
           </Paper>
        </Grid.Col>
      </Grid>
    </Container>
  );
}