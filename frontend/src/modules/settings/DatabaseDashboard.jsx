import { useEffect, useState } from 'react';

import {
  Card, Group, Text, RingProgress, Stack,
  ThemeIcon, Skeleton, Button, Badge,
  Progress, Divider, Grid, Center
} from '@mantine/core';

import {
  IconDatabase, IconVectorBezierArc, IconDatabaseExport,
  IconArrowUpRight, IconPolaroid
} from '@tabler/icons-react';

import { productApi } from '../database/api';
import { notifications } from '@mantine/notifications';

export function DatabaseDashboard({ socket }) {
  const [stats, setStats] = useState(null);
  const [loadingStats, setLoadingStats] = useState(true);

  // --- Стейты для процесса Нормализации ---
  const [isNormalizing, setIsNormalizing] = useState(false);
  const [normProgress, setNormProgress] = useState({ current: 0, total: 0 });
  const [isVectorizing, setIsVectorizing] = useState(false);
  const [vectorProgress, setVectorProgress] = useState({ current: 0, total: 0 });

  const fetchStats = async () => {
    try {
      const data = await productApi.getDatabaseStats();
      setStats(data);
    } catch {
      notifications.show({ title: 'Ошибка', message: 'Не удалось загрузить дашборд', color: 'red' });
    } finally {
      setLoadingStats(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  // --- Подписка на сокеты ---
  useEffect(() => {
    
    if (!socket) {
      console.log('🟡 [Socket] Сокет не передан в DatabaseDashboard');
      return;
    }

    console.log('🟢 [Socket] DatabaseDashboard успешно получил сокет:', socket.id);

    // 1. ОБРАБОТЧИКИ НОРМАЛИЗАЦИИ
    const handleNormStart = (data) => {
      console.log('📥 [Socket Event] db_normalization:start', data);
      setIsNormalizing(true);
      setNormProgress({ current: 0, total: data.total });
    };
    
    const handleNormProgress = (data) => {
      console.log('📥 [Socket Event] db_normalization:progress', data);
      setIsNormalizing(true);
      setNormProgress({ current: data.current, total: data.total });
    };
    
    const handleNormDone = (data) => {
      console.log('📥 [Socket Event] db_normalization:done', data);
      setIsNormalizing(false);
      notifications.show({ title: 'Готово!', message: 'База данных успешно нормализована', color: 'green' });
      fetchStats(); 
    };
    
    const handleNormError = (data) => {
      console.error('📥 [Socket Event] db_normalization:error', data);
      setIsNormalizing(false);
      notifications.show({ title: 'Ошибка ИИ', message: data.message, color: 'red' });
    };

    // 2. ОБРАБОТЧИКИ ВЕКТОРИЗАЦИИ
    const handleVecStart = (data) => {
      console.log('📥 [Socket Event] db_vectorization:start', data);
      setIsVectorizing(true);
      setVectorProgress({ current: 0, total: data.total });
    };
    
    const handleVecProgress = (data) => {
      console.log('📥 [Socket Event] db_vectorization:progress', data);
      setIsVectorizing(true);
      setVectorProgress({ current: data.current, total: data.total });
    };
    
    const handleVecDone = (data) => {
      console.log('📥 [Socket Event] db_vectorization:done', data);
      setIsVectorizing(false);
      notifications.show({ title: 'Векторизация завершена', message: 'Новые векторы добавлены в базу', color: 'blue' });
      fetchStats(); 
    };
    
    const handleVecError = (data) => {
      console.error('📥 [Socket Event] db_vectorization:error', data);
      setIsVectorizing(false);
      notifications.show({ title: 'Ошибка', message: data.message, color: 'red' });
    };

    // ПОДПИСКИ
    socket.on('db_normalization:start', handleNormStart);
    socket.on('db_normalization:progress', handleNormProgress);
    socket.on('db_normalization:done', handleNormDone);
    socket.on('db_normalization:error', handleNormError);

    socket.on('db_vectorization:start', handleVecStart);
    socket.on('db_vectorization:progress', handleVecProgress);
    socket.on('db_vectorization:done', handleVecDone);
    socket.on('db_vectorization:error', handleVecError);

    return () => {
      console.log('🧹 [Socket] Отписка от событий базы данных');
      socket.off('db_normalization:start', handleNormStart);
      socket.off('db_normalization:progress', handleNormProgress);
      socket.off('db_normalization:done', handleNormDone);
      socket.off('db_normalization:error', handleNormError);

      socket.off('db_vectorization:start', handleVecStart);
      socket.off('db_vectorization:progress', handleVecProgress);
      socket.off('db_vectorization:done', handleVecDone);
      socket.off('db_vectorization:error', handleVecError);
    };
  }, [socket]);

  // --- Запуск нормализации ---
  const handleStartNormalization = async () => {
    try {
      const res = await productApi.normalizeHistory();
      if (res.total === 0) {
        notifications.show({ title: 'Отлично', message: res.message, color: 'blue' });
      } else {
        notifications.show({ title: 'Процесс пошел', message: res.message, color: 'teal' });
      }
    } catch (e) {
      notifications.show({ title: 'Ошибка запуска', message: e.response?.data?.error || e.message, color: 'red' });
    }
  };

  // Заглушка для запуска (потом подключишь реальный эндпоинт и сокеты, как с нормализацией)
  // --- Запуск векторизации ---
  const handleStartVectorization = async () => {
    try {
      const res = await productApi.vectorizeHistory(); // Вызов твоего API
      if (res.total === 0) {
        notifications.show({ title: 'Отлично', message: res.message, color: 'blue' });
      } else {
        notifications.show({ title: 'Процесс пошел', message: res.message, color: 'teal' });
      }
    } catch (e) {
      notifications.show({ title: 'Ошибка запуска', message: e.response?.data?.error || e.message, color: 'red' });
    }
  };

  if (loadingStats) {
    return (
      <Stack gap="md">
        <Skeleton height={200} radius="md" />
        <Skeleton height={200} radius="md" />
        <Skeleton height={200} radius="md" />
      </Stack>
    );
  }

  if (!stats) return null;

  const calcPercent = (part, total) => (total > 0 ? Math.round((part / total) * 100) : 0);
  const productsNormPercent = calcPercent(stats.products.normalized, stats.products.total);
  const currentProcessPercent = normProgress.total > 0 ? Math.round((normProgress.current / normProgress.total) * 100) : 0;

  const historyPercent = calcPercent(stats.vectors.history, stats.vectors.total);
  // 🔥 Считаем сколько нормализованных товаров ждут своего вектора
  const pendingVectorization = stats.products.normalized - stats.vectors.historyLinked;
  // Если вдруг база разъехалась и векторов больше, чем нормализованных, ставим 0
  const vectorsNeeded = pendingVectorization > 0 ? pendingVectorization : 0; 
  const currentVectorProcessPercent = vectorProgress.total > 0 ? Math.round((vectorProgress.current / vectorProgress.total) * 100) : 0;

  // Вычисляем проценты для Визуального Кэша (чтобы секции не накладывались друг на друга)
  const totalCache = stats.visualCache.total;
  const linkedCache = stats.visualCache.linked;
  const vectorizedCache = stats.visualCache.vectorized;

  // Абсолютные значения для каждого "слоя" (защита от отрицательных чисел, если база неконсистентна)
  const pureLinked = linkedCache;
  const pureVectorizedOnly = Math.max(0, vectorizedCache - linkedCache);
  const pureRaw = Math.max(0, totalCache - pureLinked - pureVectorizedOnly);

  // Проценты для кольца
  const linkedPct = calcPercent(pureLinked, totalCache);
  const vectorizedPct = calcPercent(pureVectorizedOnly, totalCache);
  const rawPct = Math.max(0, 100 - linkedPct - vectorizedPct); // Остаток до 100%

  return (
    <Stack gap="xl" mb="xl">
      
      {/* =======================================================
          1. КАРТОЧКА: БАЗА ТОВАРНЫХ ЭТАЛОНОВ
      ======================================================= */}
      <Card withBorder radius="md" p="lg" shadow="sm">
        <Grid align="center" gutter="xl">
          {/* ЛЕВАЯ ЧАСТЬ: СТАТИСТИКА */}
          <Grid.Col span={{ base: 12, sm: 6, md: 5 }}>
            <Group wrap="nowrap">
              <RingProgress
                size={100}
                roundCaps
                thickness={10}
                sections={[{ value: productsNormPercent, color: 'grape' }]}
                label={
                  <Center>
                    <ThemeIcon color="grape" variant="light" radius="xl" size="xl">
                      <IconDatabase size={24} />
                    </ThemeIcon>
                  </Center>
                }
              />
              <Stack gap={0} style={{ flex: 1 }}>
                <Group justify="flex-start" align="center" mb={4}>
                  <Text size="sm" c="dimmed" tt="uppercase" fw={700}>Товарные эталоны</Text>
                </Group>
                <Text fw={700} size="2xl">{stats.products.total.toLocaleString()}</Text>
                <Text size="sm" c="dimmed">
                  Очищено: <Text span c="grape" fw={600}>{stats.products.normalized.toLocaleString()}</Text>
                </Text>
                <Text size="sm" c="dimmed">Сырые: {stats.products.pending.toLocaleString()}</Text>
              </Stack>
            </Group>
          </Grid.Col>

          {/* ЦЕНТР: РАЗДЕЛИТЕЛЬ (визуальный) */}
          <Grid.Col span="content" visibleFrom="sm">
            <Divider orientation="vertical" />
          </Grid.Col>

          {/* ПРАВАЯ ЧАСТЬ: ДЕЙСТВИЯ */}
          <Grid.Col span={{ base: 12, sm: 'auto' }}>
            <Stack justify="center" h="100%">
              <Group justify="space-between" mb="xs">
                <div>
                  <Text weight={600}>AI-Нормализация описаний</Text>
                  <Text size="xs" color="dimmed">Приводит тексты гр. 31 к единому стандарту для поиска.</Text>
                </div>
                {isNormalizing ? (
                  <Badge color="blue" variant="filled" className="animate-pulse">В процессе</Badge>
                ) : (
                  <Badge color="gray" variant="light">Ожидание</Badge>
                )}
              </Group>

              {isNormalizing && (
                <Stack gap="xs">
                  <Group justify="space-between">
                    <Text size="xs" fw={500}>{currentProcessPercent}%</Text>
                    <Text size="xs" c="dimmed">{normProgress.current} из {normProgress.total}</Text>
                  </Group>
                  <Progress value={currentProcessPercent} size="md" radius="xl" color="grape" striped animated />
                </Stack>
              )}

              <Button 
                variant="light" 
                color="grape" 
                leftSection={<IconDatabaseExport size={16} />}
                onClick={handleStartNormalization}
                loading={isNormalizing}
                disabled={isNormalizing || stats.products.pending === 0}
              >
                {stats.products.pending === 0 ? 'База полностью нормализована' : 'Запустить очистку'}
              </Button>
            </Stack>
          </Grid.Col>
        </Grid>
      </Card>

      {/* =======================================================
          2. КАРТОЧКА: ВЕКТОРНАЯ БАЗА (СЕМАНТИКА)
      ======================================================= */}
      <Card withBorder radius="md" p="lg" shadow="sm">
        <Grid align="center" gutter="xl">
          <Grid.Col span={{ base: 12, sm: 6, md: 5 }}>
            <Group wrap="nowrap">
              <RingProgress
                size={100}
                roundCaps
                thickness={10}
                sections={[
                  { value: historyPercent, color: 'blue', tooltip: 'История деклараций' },
                  { value: 100 - historyPercent, color: 'teal', tooltip: 'Официальный ТН ВЭД' }
                ]}
                label={
                  <Center>
                    <ThemeIcon variant="light" color="blue" radius="xl" size="xl">
                      <IconArrowUpRight size={24} />
                    </ThemeIcon>
                  </Center>
                }
              />
              <Stack gap={0} style={{ flex: 1 }}>
                <Group justify="flex-start" align="center" mb={4}>
                  <Text size="sm" c="dimmed" tt="uppercase" fw={700}>Семантика (Векторы)</Text>
                </Group>
                <Text fw={700} size="2xl">{stats.vectors.total.toLocaleString()}</Text>
                <Text size="sm" c="dimmed">
                  Синхронизировано: <Text span c="blue" fw={600}>{stats.vectors.historyLinked.toLocaleString()}</Text>
                </Text>
                <Text size="sm" c="dimmed">
                  Ожидают ИИ: <Text span c={vectorsNeeded > 0 ? 'red' : 'dimmed'} fw={600}>{vectorsNeeded.toLocaleString()}</Text>
                </Text>
              </Stack>
            </Group>
          </Grid.Col>

          <Grid.Col span="content" visibleFrom="sm">
            <Divider orientation="vertical" />
          </Grid.Col>

          <Grid.Col span={{ base: 12, sm: 'auto' }}>
            <Stack justify="center" h="100%">
              <Group justify="space-between" mb="xs">
                <div>
                  <Text weight={600}>AI-Векторизация</Text>
                  <Text size="xs" color="dimmed">Преобразует нормализованный текст в 1536-мерные векторы.</Text>
                </div>
                {isVectorizing ? (
                  <Badge color="blue" variant="filled" className="animate-pulse">В процессе</Badge>
                ) : (
                  <Badge color="gray" variant="light">Ожидание</Badge>
                )}
              </Group>

              {isVectorizing && (
                <Stack gap="xs">
                  <Group justify="space-between">
                    <Text size="xs" fw={500}>{currentVectorProcessPercent}%</Text>
                    <Text size="xs" c="dimmed">{vectorProgress.current} из {vectorProgress.total}</Text>
                  </Group>
                  <Progress value={currentVectorProcessPercent} size="md" radius="xl" color="blue" striped animated />
                </Stack>
              )}

              <Button 
                variant="light" 
                color="blue" 
                leftSection={<IconVectorBezierArc size={16} />}
                onClick={handleStartVectorization}
                loading={isVectorizing}
                disabled={isVectorizing || vectorsNeeded === 0}
              >
                {vectorsNeeded === 0 ? 'Векторы актуальны' : `Векторизовать новые (${vectorsNeeded})`}
              </Button>
            </Stack>
          </Grid.Col>
        </Grid>
      </Card>

      {/* =======================================================
          3. КАРТОЧКА: ВИЗУАЛЬНЫЙ КЭШ
      ======================================================= */}
      <Card withBorder radius="md" p="lg" shadow="sm">
        <Grid align="center" gutter="xl">
          <Grid.Col span={{ base: 12, sm: 6, md: 5 }}>
            <Group wrap="nowrap">
              <RingProgress
                size={100}
                roundCaps
                thickness={10}
                sections={[
                  { value: linkedPct, color: 'orange', tooltip: `Связано с ТН ВЭД: ${pureLinked}` },
                  { value: vectorizedPct, color: 'yellow', tooltip: `Только вектор: ${pureVectorizedOnly}` },
                  { value: rawPct, color: 'gray.2', tooltip: `Сырые фото: ${pureRaw}` }
                ]}
                label={
                  <Center>
                    <ThemeIcon variant="light" color="orange" size="xl" radius="xl">
                      <IconPolaroid size={24} />
                    </ThemeIcon>
                  </Center>
                }
              />
              <Stack gap={0} style={{ flex: 1 }}>
                <Group justify="flex-start" align="center" mb={4}>
                  <Text size="sm" c="dimmed" tt="uppercase" fw={700}>Память (Изображения)</Text>
                </Group>
                <Text fw={700} size="2xl">{totalCache.toLocaleString()}</Text>
                
                <Text size="sm" c="dimmed">
                  Векторизовано: <Text span c="yellow.7" fw={600}>{pureVectorizedOnly.toLocaleString()}</Text>
                </Text>
                <Text size="sm" c="dimmed">
                  Связано с ТН ВЭД: <Text span c="orange" fw={600}>{pureLinked.toLocaleString()}</Text>
                </Text>
              </Stack>
            </Group>
          </Grid.Col>

          <Grid.Col span="content" visibleFrom="sm">
            <Divider orientation="vertical" />
          </Grid.Col>

          <Grid.Col span={{ base: 12, sm: 'auto' }}>
            <Stack justify="center" align="flex-start" h="100%">
              <div>
                <Text weight={600}>Управление кэшем</Text>
                <Text size="xs" color="dimmed" mb="sm">Очистка устаревших изображений, не связанных с эталонными товарами.</Text>
              </div>
              <Button variant="default" disabled>Сбросить сиротский кэш</Button>
            </Stack>
          </Grid.Col>
        </Grid>
      </Card>

    </Stack>
  );
}