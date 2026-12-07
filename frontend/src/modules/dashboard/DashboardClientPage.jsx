import { useEffect } from 'react';
import { Container, Grid, Paper, Text, Group, Timeline, ThemeIcon, Button, Stack } from '@mantine/core';
import { IconWallet, IconClock, IconPackage, IconDownload, IconFileInvoice, IconArrowRight, IconCookieMan } from '@tabler/icons-react';
import { useHeader } from '../../components/HeaderContext';

export function DashboardClientPage() {
  const { updateHeader } = useHeader();

  useEffect(() => {
    updateHeader(
      <Group gap="xs">
        <IconCookieMan size={28} />
        <Text size="xl" fw={600}>Кабинет клиента</Text>
      </Group>, null);
    return () => updateHeader('', null);
  }, [updateHeader]);

  return (
    <Container size="xl" mt="md">
      {/* ФИНАНСОВАЯ СВОДКА */}
      <Grid gutter="lg" mb="xl">
        <Grid.Col span={4}>
           <Paper withBorder p="lg" radius="md" bg="blue.6">
              <Group justify="space-between" mb="xl">
                 <Text c="white" fw={700} tt="uppercase" size="xs">Баланс / Расходы</Text>
                 <ThemeIcon color="white" variant="white" size="lg" style={{ opacity: 0.2 }}>
                    <IconWallet size={30} />
                 </ThemeIcon>
              </Group>
              <Text c="white" fw={700} size="3xl">₸ 450,000</Text>
              <Text c="blue.1" size="sm" mt="xs">Расход за текущий месяц</Text>
           </Paper>
        </Grid.Col>
        
        <Grid.Col span={4}>
           <Paper withBorder p="lg" radius="md">
              <Text c="dimmed" fw={700} tt="uppercase" size="xs" mb="md">Среднее время обработки</Text>
              <Group align="flex-end">
                 <Text fw={700} size="3xl">2.1</Text>
                 <Text size="lg" c="dimmed" mb={5}>дня</Text>
              </Group>
              <Group mt="lg" gap="xs">
                 <IconClock size={16} color="gray"/>
                 <Text size="xs" c="dimmed">Быстрее на 10%, чем в прошлом месяце</Text>
              </Group>
           </Paper>
        </Grid.Col>

        <Grid.Col span={4}>
           <Paper withBorder p="lg" radius="md">
              <Text c="dimmed" fw={700} tt="uppercase" size="xs" mb="md">Активных заявок</Text>
              <Group align="flex-end">
                 <Text fw={700} size="3xl" c="blue">3</Text>
                 <Text size="lg" c="dimmed" mb={5}>шт</Text>
              </Group>
              <Button variant="light" size="xs" mt="lg" rightSection={<IconArrowRight size={14}/>}>
                 Перейти к списку
              </Button>
           </Paper>
        </Grid.Col>
      </Grid>

      {/* ПОСЛЕДНЯЯ АКТИВНОСТЬ (Timeline) */}
      <Text fw={700} size="lg" mb="md">Статус текущих грузов</Text>
      <Grid>
         <Grid.Col span={8}>
            <Paper withBorder p="xl" radius="md">
               <Timeline active={1} bulletSize={30} lineWidth={2}>
                  <Timeline.Item bullet={<IconPackage size={16}/>} title="Инвойс #INV-2024-001">
                     <Text c="dimmed" size="sm">Электроника и аксессуары</Text>
                     <Text size="xs" mt={4}>Ожидает выпуска (Таможня)</Text>
                  </Timeline.Item>
                  <Timeline.Item bullet={<IconFileInvoice size={16}/>} title="Инвойс #INV-2024-002">
                     <Text c="dimmed" size="sm">Одежда (Сборный груз)</Text>
                     <Text size="xs" mt={4}>В процессе декларирования</Text>
                  </Timeline.Item>
                  <Timeline.Item title="Заявка #889" color="gray">
                     <Text c="dimmed" size="sm">Создана, ожидает документов</Text>
                  </Timeline.Item>
               </Timeline>
            </Paper>
         </Grid.Col>
         
         {/* БЫСТРЫЕ ДЕЙСТВИЯ */}
         <Grid.Col span={4}>
            <Paper withBorder p="md" radius="md">
               <Text fw={600} mb="md">Документы</Text>
               <Stack>
                  <Button variant="default" fullWidth justify="space-between" leftSection={<IconDownload size={16}/>}>
                     Договор оферты
                  </Button>
                  <Button variant="default" fullWidth justify="space-between" leftSection={<IconDownload size={16}/>}>
                     Прайс-лист услуг
                  </Button>
               </Stack>
            </Paper>
         </Grid.Col>
      </Grid>
    </Container>
  );
}