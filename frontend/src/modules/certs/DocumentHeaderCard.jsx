import { useState } from 'react';
import {
  Card, Stack, Group, Text, Badge, Title, ActionIcon, Button,
  Divider, Grid, Box, Progress, Tooltip, Loader, Modal, TagsInput
} from '@mantine/core';

import { 
  IconDatabase, IconCloudDownload, IconFileTypePdf, IconUser, 
  IconBuildingFactory2, IconCode, IconWorld, IconCertificate, 
  IconFileText, IconShieldCheck, IconAlertTriangle, IconCheck, IconX 
} from '@tabler/icons-react';

import dayjs from 'dayjs';

export function DocumentHeaderCard({ document, dataSource, handleDownload, downloading, onOpenRaw, liveStatus, fsaApi }) {
  
  // Состояния для модального окна проверки Роспатента
  const [modalOpened, setModalOpened] = useState(false);
  const [checkingStep, setCheckingStep] = useState(1); // 1 - настройка, 2 - загрузка, 3 - результат
  const [brands, setBrands] = useState([]);
  const [applicants, setApplicants] = useState([]);
  const [checkResults, setCheckResults] = useState(null);

  if (!document) return null;

  const isDB = dataSource === 'DB';
  const isDeclaration = document.type === 'DECLARATION' || document.number?.includes(' Д-');

  const currentStatusId = liveStatus?.data?.id ?? document.statusId;
  const currentStatusName = liveStatus?.data?.name ?? document.statusName ?? 'Статус';

  // Сбор данных и открытие модалки
  const handleInitRospatentCheck = () => {
    // Собираем уникальные бренды из всех productGroups
    const extractedBrands = new Set();
    if (Array.isArray(document.productGroups)) {
      document.productGroups.forEach(group => {
        if (group.brand) {
          // Разделяем по запятым, убираем кавычки и пробелы
          group.brand.split(',').forEach(b => {
            const clean = b.replace(/["']/g, '').trim();
            if (clean) extractedBrands.add(clean);
          });
        }

        if (group.marking) {
          // Разделяем по запятым, убираем кавычки и пробелы
          group.marking.split(',').forEach(b => {
            const clean = b.replace(/["']/g, '').trim();
            if (clean) extractedBrands.add(clean);
          });
        }
      });
    }

    // Собираем массив заявителей (минимум сам заявитель из шапки)
    const extractedApplicants = new Set();
    if (document.applicant) {
      extractedApplicants.add(document.applicant.trim());
    }

    setBrands(Array.from(extractedBrands));
    setApplicants(Array.from(extractedApplicants));
    setCheckingStep(1);
    setModalOpened(true);
  };

  // Отправка данных на бэкенд-анализ
  const handleRunVerification = async () => {
    setCheckingStep(2);
    try {
      // Вызов метода API для массовой проверки
      const response = await fsaApi.validateRospatent({
        trademarks: brands,
        applicants: applicants
      });

      if (response && response.success) {
        setCheckResults(response);
        setCheckingStep(3);
      } else {
        throw new Error(response?.error || 'Неизвестная ошибка при проверке');
      }
    } catch (error) {
      console.error(error);
      setCheckResults({
        success: false,
        error: error.message || 'Ошибка соединения с сервером проверки'
      });
      setCheckingStep(3);
    }
  };

  // Расчет прогресс-бара сроков
  const hasDates = document.regDate && document.expiryDate;
  let percent = 0, isExpired = false, start, end;
  
  if (hasDates) {
    start = dayjs(document.regDate);
    end = dayjs(document.expiryDate);
    const now = dayjs();
    const totalDays = end.diff(start, 'day');
    const daysPassed = now.diff(start, 'day');
    isExpired = end.isBefore(now);
    percent = totalDays > 0 ? Math.max(0, Math.min(100, (daysPassed / totalDays) * 100)) : 0;
  }

  const techRegs = Array.isArray(document.techReglaments) 
    ? document.techReglaments 
    : (document.techReglaments ? document.techReglaments.split('; ') : []);

  return (
    <>
      <Card withBorder radius="md" p="md" shadow="xs">
        <Stack gap="md">
          
          {/* 1. ШАПКА: Вид в 3 колонки */}
          <Grid gutter="md" align="center">
            
            {/* ЛЕВАЯ КОЛОНКА */}
            <Grid.Col span={{ base: 12, md: 4 }}>
              <Group gap="md" align="center" wrap="nowrap">
                <Stack gap={2}>
                  <Group gap="xs" align="center">
                    <Text size="xs" c="dimmed" fw={700} tt="uppercase" lts={1}>
                      {isDeclaration ? 'Декларация' : 'Сертификат'}
                    </Text>
                    
                    {isDB ? (
                      <Badge size="xs" color="green" variant="light" leftSection={<IconDatabase size={10} />}>
                        БД
                      </Badge>
                    ) : (
                      <Badge size="xs" color="orange" variant="light" leftSection={<IconCloudDownload size={10} />}>
                        ФСА
                      </Badge>
                    )}
                  </Group>

                  <Title order={4} lh={1.2}>{document.number}</Title>
                  <Text size="xs" c="dimmed">FSA ID: {document.fsaId}</Text>
                </Stack>
                
                <Group gap="xs">
                  <Tooltip label="Посмотреть RAW JSON">
                    <ActionIcon variant="light" size="md" color="gray" onClick={onOpenRaw}>
                      <IconCode size={20} />
                    </ActionIcon>
                  </Tooltip>
                  <ActionIcon variant="light" size="md" color="blue" onClick={handleDownload} loading={downloading}>
                    <IconFileTypePdf size={20} />
                  </ActionIcon>
                </Group>
              </Group>
            </Grid.Col>

            {/* ЦЕНТРАЛЬНАЯ КОЛОНКА */}
            <Grid.Col span={{ base: 12, md: 5 }}>
              <Stack gap="xs">
                <Group align="flex-start" wrap="nowrap" gap="xs">
                  <IconUser size={24} color="gray" style={{ marginTop: 2 }} />
                  <Box style={{ width: '100%' }}>
                    <Text size="xs" c="dimmed" lh={1}>Заявитель</Text>
                    <Text size="sm" fw={500} lineClamp={1}>{document.applicant}</Text>
                  </Box>
                </Group>

                <Group align="flex-start" wrap="nowrap" gap="xs">
                  <IconBuildingFactory2 size={24} color="gray" style={{ marginTop: 2 }} />
                  <Box style={{ width: '100%' }}>
                    <Text size="xs" c="dimmed" lh={1}>Изготовитель</Text>
                    <Text size="sm" fw={500} lineClamp={1}>{document.manufacturer}</Text>
                  </Box>
                </Group>
              </Stack>
            </Grid.Col>

            {/* ПРАВАЯ КОЛОНКА */}
            <Grid.Col span={{ base: 12, md: 3 }}>
              <Stack align="flex-end" gap="xs">
                {liveStatus?.loading ? (
                  <Badge size="lg" variant="light" color="gray" leftSection={<Loader size={12} color="gray" />}>
                    Уточнение в ФСА...
                  </Badge>
                ) : (
                  <Badge 
                    size="lg"               
                    variant="filled"
                    color={currentStatusId === 6 ? 'green' : 'orange'}
                    c="white"              
                    fw={700}                
                    style={{ letterSpacing: 'normal' }}
                  >
                    {currentStatusName}
                  </Badge>
                )}

                {/* 🔥 Динамическая Кнопка проверки в Роспатенте (только если из БД) */}
                {isDB && (
                  <Button 
                    size="xs" 
                    variant="light" 
                    color="indigo" 
                    leftSection={<IconShieldCheck size={14} />}
                    onClick={handleInitRospatentCheck}
                  >
                    Проверить в Роспатенте
                  </Button>
                )}
              </Stack>
            </Grid.Col>

          </Grid>

          {/* 2. ИНФОРМАЦИЯ О ПРОДУКЦИИ */}
          <Box bg="gray.0" p="sm" style={{ borderRadius: '8px' }}>
            <Stack gap="xs">
              <Text size="sm" fw={600} lh={1.3} lineClamp={3}>
                {document.productionName || document.rawProductData?.productionName}
              </Text>
              
              <Group gap="xs">
                {document.productOriginCountry || document.rawProductData?.productOriginCountry ? (
                  <Badge size="sm" variant="outline" color="gray" leftSection={<IconWorld size={12} />}>
                    {document.productOriginCountry || document.rawProductData?.productOriginCountry}
                  </Badge>
                ) : null}
                
                {document.rawProductData?.type === 'CERTIFICATE' ? (
                  <Badge size="sm" variant="outline" color="indigo" leftSection={<IconCertificate size={12} />}>
                    {document.validationType || document.rawProductData?.validationType}
                  </Badge>
                ) : null}

                {techRegs.length > 0 && (
                  <Tooltip 
                    multiline 
                    w={400} 
                    withArrow 
                    label={
                      <Stack gap={4} p={4}>
                        <Text size="xs" fw={700}>Технические регламенты:</Text>
                        {techRegs.map((tr, idx) => (
                          <Text size="xs" key={idx}>• {tr}</Text>
                        ))}
                      </Stack>
                    }
                  >
                    <Badge size="sm" variant="outline" color="violet" style={{ cursor: 'help' }} leftSection={<IconFileText size={12} />}>
                      ТР ТС: {techRegs.length}
                    </Badge>
                  </Tooltip>
                )}
              </Group>
            </Stack>
          </Box>

          <Divider variant="dashed" />

          {/* 4. ФУТЕР */}
          {hasDates && (
            <Box pt="xs">
              <Stack gap={6}>
                <Group justify="space-between" align="flex-end">
                  <Text size="xs" c="dimmed">Срок действия: <b>{start.format('DD.MM.YYYY')} — {end.format('DD.MM.YYYY')}</b></Text>
                  {isExpired && <Badge color="red" size="xs" variant="filled">Истек</Badge>}
                </Group>
                
                <Progress 
                  value={percent} 
                  size="sm" 
                  radius="xl" 
                  color={isExpired ? 'red' : percent > 85 ? 'orange' : 'blue'} 
                  striped={!isExpired && percent > 85}
                  animated={!isExpired && percent > 85}
                />
              </Stack>
            </Box>
          )}
        </Stack>
      </Card>

      {/* 🔥 МОДАЛЬНОЕ ОКНО ДВУХЭТАПНОГО КОМПЛАЕНС-АНАЛИЗА */}
      <Modal 
        opened={modalOpened} 
        onClose={() => setModalOpened(false)} 
        title={<Text fw={700} size="md">Комплаенс проверка брендов в Роспатенте</Text>}
        size="lg"
        centered
      >
        {/* ЭТАП 1: Настройка списков перед отправкой */}
        {checkingStep === 1 && (
          <Stack gap="md" pt="xs">
            <Text size="sm" c="dimmed">
              Система автоматически извлекла торговые марки и заявителей из структуры документа. Вы можете скорректировать их перед запуском анализа в режиме реального времени.
            </Text>

            <TagsInput
              label="Торговые марки для проверки"
              placeholder="Введите бренд и нажмите Enter"
              value={brands}
              onChange={setBrands}
              clearable
            />

            <TagsInput
              label="Доверенные заявители / Правообладатели"
              placeholder="Введите наименование юрлица"
              value={applicants}
              onChange={setApplicants}
              clearable
            />

            <Group justify="flex-end" mt="md">
              <Button variant="default" onClick={() => setModalOpened(false)}>Отмена</Button>
              <Button color="indigo" onClick={handleRunVerification} disabled={brands.length === 0 || applicants.length === 0}>
                Запустить анализ
              </Button>
            </Group>
          </Stack>
        )}

        {/* ЭТАП 2: Анимация ожидания ответов сокетов */}
        {checkingStep === 2 && (
          <Box py="xl">
            <Stack align="center" gap="md">
              <Loader size="xl" variant="bars" color="indigo" />
              <Text size="sm" fw={500} animated>Опрашиваем WebSocket-шлюз Роспатента...</Text>
              <Text size="xs" c="dimmed">Это может занять несколько секунд, проверяем каждую комбинацию.</Text>
            </Stack>
          </Box>
        )}

        {/* ЭТАП 3: Отображение результатов анализа */}
        {checkingStep === 3 && checkResults && (
          <Stack gap="md" pt="xs">
            {checkResults.success ? (
              <>
                {/* Сводная аналитика */}
                <Group justify="space-between" bg="gray.0" p="sm" style={{ borderRadius: '6px' }}>
                  <Text size="xs" fw={700} c="dimmed" tt="uppercase">Сводка:</Text>
                  <Group gap="xs">
                    <Badge color="green" variant="light">{checkResults.summary.allowedCount} разрешено</Badge>
                    <Badge color="red" variant="light">{checkResults.summary.deniedCount} запрещено</Badge>
                  </Group>
                </Group>

                {/* Список проверенных марок */}
                <Stack gap="xs" style={{ maxHeight: '350px', overflowY: 'auto' }}>
                  {checkResults.report.map((item, index) => {
                    const isAllowed = item.status === 'ALLOWED';
                    return (
                      <Box 
                        key={index} 
                        p="sm" 
                        style={{ 
                          border: '1px solid', 
                          borderColor: isAllowed ? 'var(--mantine-color-green-1)' : 'var(--mantine-color-red-1)',
                          backgroundColor: isAllowed ? 'var(--mantine-color-green-0)' : 'var(--mantine-color-red-0)',
                          borderRadius: '8px'
                        }}
                      >
                        <Grid align="center" gutter="xs">
                          <Grid.Col span={8}>
                            <Group gap="xs">
                              {isAllowed ? (
                                <IconCheck size={18} color="var(--mantine-color-green-6)" />
                              ) : (
                                <IconX size={18} color="var(--mantine-color-red-6)" />
                              )}
                              <Stack gap={2}>
                                <Text size="sm" fw={600}>{item.trademark}</Text>
                                <Text size="xs" c="gray.7" lh={1.2}>{item.reason}</Text>
                              </Stack>
                            </Group>
                          </Grid.Col>
                          <Grid.Col span={4} style={{ textAlign: 'right' }}>
                            <Badge color={isAllowed ? 'green' : 'red'} variant="filled" size="sm">
                              {isAllowed ? 'Можно' : 'Нельзя'}
                            </Badge>
                          </Grid.Col>
                        </Grid>
                      </Box>
                    );
                  })}
                </Stack>
              </>
            ) : (
              // Обработка критических ошибок API
              <Group p="md" bg="red.0" style={{ borderRadius: '8px', border: '1px solid var(--mantine-color-red-2)' }}>
                <IconAlertTriangle color="var(--mantine-color-red-6)" size={24} />
                <Box>
                  <Text size="sm" fw={600} c="red.9">Ошибка сканирования</Text>
                  <Text size="xs" c="red.7">{checkResults.error}</Text>
                </Box>
              </Group>
            )}

            <Group justify="flex-end" mt="md">
              <Button variant="light" color="indigo" onClick={() => setCheckingStep(1)}>
                Проверить снова
              </Button>
              <Button variant="default" onClick={() => setModalOpened(false)}>
                Закрыть
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </>
  );
}