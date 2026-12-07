import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { 
  Paper, Tabs, Group, Text, Button, Badge, Stack, 
  ActionIcon, Tooltip, Loader, Switch, PasswordInput, 
  Textarea, Alert, Box, Select, Card, Grid, TextInput
} from '@mantine/core';
import { 
  IconBrain, IconSettings, IconKey, IconInfoCircle, IconAlertCircle,
  IconCheck, IconX, IconWifi, IconShieldLock, IconDatabase, IconHandStop
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';

import { useHeader } from '../../components/HeaderContext';
import { useAuth } from '../../components/AuthContext';
import { usersApi } from '../auth/api.users';
import { DatabaseDashboard } from './DatabaseDashboard';

// =====================================================================
// 1. КОНСТАНТЫ И ДАННЫЕ О МОДЕЛЯХ (Цены за 1 млн токенов в USD)
// =====================================================================
const AI_MODELS = {
  // === ЛИНЕЙКА OPENAI ===
  'gpt-5.2': {
    id: 'gpt-5.2',
    name: 'GPT-5.2',
    provider: 'OpenAI',
    costIn: 1.75,
    costOut: 14.00,
    speed: '🧠 Вдумчивая',
    recommendedFor: 'Сложный анализ инвойсов и чертежей',
    color: 'grape'
  },
  'gpt-5': {
    id: 'gpt-5',
    name: 'GPT-5',
    provider: 'OpenAI',
    costIn: 1.25,
    costOut: 10.00,
    speed: '🏃 Нормальная',
    recommendedFor: 'Баланс цены и качества для Vision',
    color: 'green'
  },
  'o3-mini': {
    id: 'o3-mini',
    name: 'o3-mini (Reasoning)',
    provider: 'OpenAI',
    costIn: 1.10,
    costOut: 4.40,
    speed: '🤔 Рассуждающая',
    recommendedFor: 'Идеально для логики ТН ВЭД (умеет думать перед ответом)',
    color: 'violet'
  },
  'gpt-5-mini': {
    id: 'gpt-5-mini',
    name: 'GPT-5 Mini',
    provider: 'OpenAI',
    costIn: 0.25,
    costOut: 2.00,
    speed: '⚡ Быстрая',
    recommendedFor: 'Универсальная модель для текста',
    color: 'teal'
  },
  'gpt-5-nano': {
    id: 'gpt-5-nano',
    name: 'GPT-5 Nano',
    provider: 'OpenAI',
    costIn: 0.05,
    costOut: 0.40,
    speed: '🚀 Сверхбыстрая',
    recommendedFor: 'Массовая нормализация текста, копеечная стоимость',
    color: 'gray'
  },
  'gpt-4o-mini': {
    id: 'gpt-4o-mini',
    name: 'GPT-4o Mini',
    provider: 'OpenAI',
    costIn: 0.15,
    costOut: 0.60,
    speed: '⚡ Быстрая',
    recommendedFor: 'Простые текстовые задачи',
    color: 'lime'
  },

  // === ЛИНЕЙКА GOOGLE GEMINI ===
  'gemini-3.1-pro-preview': {
    id: 'gemini-3.1-pro-preview',
    name: 'Gemini 3.1 Pro',
    provider: 'Google',
    costIn: 2.00,
    costOut: 12.00,
    speed: '🧠 Вдумчивая',
    recommendedFor: 'Сложная классификация, глубокий контекст',
    color: 'indigo'
  },
  'gemini-3-flash-preview': {
    id: 'gemini-3-flash-preview',
    name: 'Gemini 3 Flash',
    provider: 'Google',
    costIn: 0.50,
    costOut: 3.00,
    speed: '🏃 Быстрая',
    recommendedFor: 'Отличный баланс для анализа документов',
    color: 'blue'
  },
  'gemini-2.5-flash': {
    id: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    provider: 'Google',
    costIn: 0.30,
    costOut: 2.50,
    speed: '⚡ Очень быстрая',
    recommendedFor: 'Распознавание фото инвойсов',
    color: 'cyan'
  },
  'gemini-2.5-flash-lite': {
    id: 'gemini-2.5-flash-lite',
    name: 'Gemini 2.5 Flash-Lite',
    provider: 'Google',
    costIn: 0.10,
    costOut: 0.40,
    speed: '🚀 Сверхбыстрая',
    recommendedFor: 'Массовая чистка текста',
    color: 'gray'
  }
};

// 1. Сначала получаем плоский массив
const flatOptions = Object.values(AI_MODELS).map(m => ({
  value: m.id,
  label: m.name,
  provider: m.provider
}));

// 2. Группируем его для Mantine Select: [{ group: 'OpenAI', items: [...] }, ...]
const modelSelectOptions = [
  {
    group: 'OpenAI',
    items: flatOptions.filter(opt => opt.provider === 'OpenAI')
  },
  {
    group: 'Google',
    items: flatOptions.filter(opt => opt.provider === 'Google')
  }
];

// =====================================================================
// 2. ВСПОМОГАТЕЛЬНЫЙ КОМПОНЕНТ ДЛЯ БЛОКА ПРОМПТА
// =====================================================================
const PromptSettingsBlock = ({ 
  title, description, 
  modelValue, onModelChange, 
  promptValue, onPromptChange, 
  placeholder, advancedMode 
}) => {
  const selectedModel = AI_MODELS[modelValue] || AI_MODELS['gpt-4o-mini'];

  return (
    <Card withBorder shadow="sm" radius="md" p="md">
      <Text fw={600} mb="xs">{title}</Text>
      <Text size="sm" c="dimmed" mb="md">{description}</Text>

      <Grid align="flex-end" mb="md">
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Select
            label="Выбор AI модели"
            data={modelSelectOptions}
            value={modelValue}
            onChange={onModelChange}
            allowDeselect={false}
          />
        </Grid.Col>
        
        <Grid.Col span={{ base: 12, sm: 6 }}>
          <Box p="xs" bg="gray.0" style={{ borderRadius: 8, border: '1px solid #e9ecef' }}>
            <Group justify="space-between" mb={4}>
              <Text size="xs" fw={500}>Стоимость (за 1 млн. токенов):</Text>
              <Badge size="xs" color={selectedModel.color} variant="light">{selectedModel.speed}</Badge>
            </Group>
            <Group gap="md">
              <Text size="xs">Вход: <b>${selectedModel.costIn.toFixed(3)}</b></Text>
              <Text size="xs">Выход: <b>${selectedModel.costOut.toFixed(2)}</b></Text>
            </Group>
            <Text size="xs" c="dimmed" mt={4}>💡 {selectedModel.recommendedFor}</Text>
          </Box>
        </Grid.Col>
      </Grid>

      {advancedMode && (
        <Textarea
          label="Системный промпт (Инструкция)"
          placeholder={placeholder}
          minRows={5}
          autosize
          value={promptValue}
          onChange={(e) => onPromptChange(e.currentTarget.value)}
          mt="md"
        />
      )}
    </Card>
  );
};

// =====================================================================
// 3. ОСНОВНОЙ КОМПОНЕНТ СТРАНИЦЫ
// =====================================================================
export function SettingsPage() {
  const { updateHeader } = useHeader();
  const { user } = useAuth();
  const { socket } = useOutletContext();
  
  const isAuthorized = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [settings, setSettings] = useState({
    apiKeys: {
      openai: '',
      gemini: '',
      anthropic: '', // Задел на будущее
    },
    
    // ЭТАП 1: ГЛАЗА. Нам нужна дешевая мультимодальность.
    promptVision: '',
    modelVision: 'gemini-2.5-flash',
    
    // ЭТАП 2: ФИЛЬТР. Нам нужна максимальная дешевизна и скорость.
    promptNormalization: '',
    modelNormalization: 'gpt-5-nano',
    // ЭТАП 3: МОЗГ. Нам нужна железная логика.
    promptClassification: '',
    modelClassification: 'o3-mini',
  });
  
  // Состояния UI
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [advancedMode, setAdvancedMode] = useState(false);
  const [useGateway, setUseGateway] = useState(false); // Состояние слайдера шлюза

  const [keyStatus, setKeyStatus] = useState({
    openai: 'idle',
    gemini: 'idle'
  });

  // 🔥 ПОДКЛЮЧЕНИЕ К КОМНАТЕ WEBSOCKET ПРИ ОТКРЫТИИ СТРАНИЦЫ
  useEffect(() => {
    if (!isAuthorized || !socket) return;

    // Функция входа в комнату
    const joinSettingsRoom = () => {
      console.log('🚪 [Socket] Отправляем запрос на вход в комнату settings...');
      socket.emit('join_room', 'settings');
    };

    // Если сокет УЖЕ успел подключиться (например, мы перешли с другой страницы)
    if (socket.connected) {
      joinSettingsRoom();
    }

    // Если сокет еще в процессе подключения ИЛИ переподключается после обрыва связи
    socket.on('connect', joinSettingsRoom);

    return () => {
      // При уходе со страницы покидаем комнату и удаляем слушатель
      if (socket.connected) {
        socket.emit('leave_room', 'settings');
      }
      socket.off('connect', joinSettingsRoom);
    };
  }, [isAuthorized, socket]);

  useEffect(() => {
    updateHeader({
      title: 'Настройки платформы',
      icon: <IconSettings size={24} color="var(--mantine-color-gray-7)" />
    });
    
    return () => updateHeader(null);
  }, [updateHeader]);

  // Загрузка данных с сервера
  useEffect(() => {
    if (!isAuthorized) {
      setLoading(false);
      return;
    }
    
    const fetchSettings = async () => {
      try {
        const res = await usersApi.getSettings();
        if (res) {
          setSettings(prev => ({ ...prev, ...res }));
          // Включаем слайдер шлюза, если URL уже сохранен
          setUseGateway(!!res.gatewayUrl); 
        }
      } catch (e) {
        notifications.show({ title: `Ошибка ${e.message}`, message: 'Не удалось загрузить настройки', color: 'red' });
      } finally {
        setLoading(false);
      }
    };
    fetchSettings();
  }, [isAuthorized]);

  // Сохранение данных
  const handleSave = async () => {
    setSaving(true);
    //console.log('💾 Сохраняем настройки...', settings);
    try {
      await usersApi.saveSettings(settings);
      notifications.show({ title: 'Сохранено', message: 'Настройки успешно применены', color: 'green' });
    } catch (e) {
      notifications.show({ title: `Ошибка ${e.message}`, message: 'Попробуйте позже', color: 'red' });
    } finally {
      setSaving(false);
    }
  };

  // Проверка API Ключа
  const verifyKey = async (provider, key) => {
    if (!key) return;
    setKeyStatus(prev => ({ ...prev, [provider]: 'loading' }));
    
    try {
      
      const res = await usersApi.verifyKeys({ [provider]: key });
      const isSuccess = res[provider];

      if (isSuccess) {
        setKeyStatus(prev => ({ ...prev, [provider]: 'success' }));
        notifications.show({ title: 'Успех', message: `${provider.toUpperCase()} API ключ работает`, color: 'green' });
      } else {
        setKeyStatus(prev => ({ ...prev, [provider]: 'error' }));
        notifications.show({ title: `Ошибка`, message: 'Недействительный API ключ', color: 'red' });
      }
    } catch (e) {
      setKeyStatus(prev => ({ ...prev, [provider]: 'error' }));
      notifications.show({ title: `Ошибка ${e.message}`, message: 'Сбой соединения с сервером', color: 'red' });
    }
  };

  // Сброс статуса проверки при изменении ключа юзером
  // 2. Универсальный обработчик изменения любого ключа
  const handleKeyChange = (provider, value) => {
    setSettings(prev => ({
      ...prev,
      apiKeys: {
        ...prev.apiKeys,
        [provider]: value
      }
    }));
    // Сбрасываем статус проверки для этого ключа
    setKeyStatus(prev => ({ ...prev, [provider]: 'idle' }));
  };

  // Отрисовка иконки проверки в поле PasswordInput
  const renderVerificationIcon = (provider, key) => {
    const status = keyStatus[provider];
    if (status === 'loading') return <Loader size="xs" color="blue" />;
    if (status === 'success') return <IconCheck size={18} color="green" />;
    if (status === 'error') return <IconX size={18} color="red" />;
    
    return (
      <Tooltip label="Проверить соединение" withArrow position="left">
        <ActionIcon 
          variant="subtle" 
          color="blue" 
          onClick={() => verifyKey(provider, key)}
          disabled={!key} 
        >
          <IconWifi size={18} />
        </ActionIcon>
      </Tooltip>
    );
  };

  // Если нет прав
  if (!isAuthorized) {
    return (
      <Alert icon={<IconShieldLock size={16} />} title="Доступ запрещен" color="red" m="md">
        У вас нет прав для просмотра этого раздела. Требуется роль MANAGER или ADMIN.
      </Alert>
    );
  }

  if (loading) return <Loader m="md" />;
  
  return (
    <Paper p="md" radius="md" shadow="sm" h="100%" style={{ display: 'flex', flexDirection: 'column', overflow: 'auto' }}>
      
      <Tabs defaultValue="restrictions" style={{ flex: 1 }}>
        <Tabs.List mb="md">
          <Tabs.Tab value="restrictions" leftSection={<IconHandStop size={16} />}>Запрещенные позиции</Tabs.Tab>
          <Tabs.Tab value="keys" leftSection={<IconKey size={16} />}>API Ключи</Tabs.Tab>
          <Tabs.Tab value="prompts" leftSection={<IconBrain size={16} />}>Пайплайн AI</Tabs.Tab>
          <Tabs.Tab value="database" leftSection={<IconDatabase size={16} />}>База данных</Tabs.Tab>
        </Tabs.List>
        
        {/* ================= ВКЛАДКА ЗАПРЕЩЕННЫХ ПОЗИЦИЙ ================= */}
        <Tabs.Panel value="restrictions">
          <Alert icon={<IconAlertCircle size={16} />} color="yellow" variant="light">
            Здесь вы можете указать позиции ТН ВЭД, которые ИИ будет игнорировать при классификации. Это полезно для исключения часто ошибочных кодов или позиций, которые не относятся к вашей продукции.
          </Alert>
        </Tabs.Panel>

        {/* ================= ВКЛАДКА КЛЮЧЕЙ ================= */}
        <Tabs.Panel value="keys">
          <Stack maw={600} gap="lg">
            <Alert icon={<IconInfoCircle size={16} />} color="blue" variant="light">
              Введите ваши личные ключи для использования AI. Если поля оставлены пустыми, система будет использовать общие корпоративные лимиты.
            </Alert>
            
            <PasswordInput
              label="OpenAI API Key"
              placeholder="sk-..."
              description="Используется для подбора кодов ТНВЭД."
              value={settings.apiKeys.openai || ''}
              onChange={(e) => handleKeyChange('openai', e.target.value)}
              rightSection={renderVerificationIcon('openai', settings.apiKeys.openai)}
            />
            
            <PasswordInput
              label="Google Gemini API Key (Vision Анализ)"
              placeholder="AIza..."
              description="Используется для мультимодального распознавания изображений."
              value={settings.apiKeys.gemini || ''}
              onChange={(e) => handleKeyChange('gemini', e.target.value)}
              rightSection={renderVerificationIcon('gemini', settings.apiKeys.gemini)}
            />
          </Stack>
          <Box maw={600} mt="md" p="md" bg="gray.0" style={{ borderRadius: 8, border: '1px solid #e9ecef' }}>
            <Group justify="space-between" align="flex-start" mb={useGateway ? 'md' : 0}>
              <Text fw={600} size="sm">Использовать AI Шлюз</Text>
              <Switch
                checked={useGateway}
                onChange={(e) => {
                  const checked = e.currentTarget.checked;
                  setUseGateway(checked);
                  // Если пользователь выключил шлюз - стираем URL
                  if (!checked) {
                    setSettings(prev => ({ ...prev, gatewayURL: '' }));
                  }
                }}
                color="blue"
                label=""
              />
            </Group>

            {useGateway && (
              <TextInput
                label="Базовый URL адрес шлюза"
                placeholder="https://gateway.ai.cloudflare.com/v1/ACCOUNT/GATEWAY"
                description="Введенный адрес автоматически применится ко всем активным провайдерам."
                value={settings.gatewayURL || ''}
                onChange={(e) => setSettings(prev => ({ ...prev, gatewayURL: e.target.value }))}
              />
            )}
          </Box>
          <Box mt="xl" pt="md" style={{ borderTop: '1px solid #eee' }}>
            <Button onClick={handleSave} loading={saving}>
              Сохранить настройки
            </Button>
          </Box>
        </Tabs.Panel>

        {/* ================= ВКЛАДКА ПРОМПТОВ ================= */}
        <Tabs.Panel value="prompts">
          <Stack maw={900} gap="md">
            <Group justify="space-between" align="center" p="xs" bg="gray.0" style={{ borderRadius: 8 }}>
              <Box>
                <Text fw={500} size="sm">Режим тонкой настройки (Промпты)</Text>
                <Text size="xs" c="dimmed">Включите, чтобы переопределить системные инструкции для нейросетей</Text>
              </Box>
              <Switch 
                checked={advancedMode} 
                onChange={(event) => setAdvancedMode(event.currentTarget.checked)} 
                color="blue"
              />
            </Group>

            <Stack gap="lg">
              <PromptSettingsBlock
                title="1. Глаза: Анализ изображений (Vision)"
                description="Извлечение физических характеристик (материал, форма) по фото инвойса."
                modelValue={settings.modelVision}
                onModelChange={(val) => setSettings({ ...settings, modelVision: val })}
                promptValue={settings.promptVision}
                onPromptChange={(val) => setSettings({ ...settings, promptVision: val })}
                placeholder="Оставьте пустым для использования протестированного системного промпта..."
                advancedMode={advancedMode}
              />

              <PromptSettingsBlock
                title="2. Фильтр: Очистка описания (Нормализация)"
                description="Приведение сырого текста из инвойса к стандарту для эффективного поиска в базе."
                modelValue={settings.modelNormalization}
                onModelChange={(val) => setSettings({ ...settings, modelNormalization: val })}
                promptValue={settings.promptNormalization}
                onPromptChange={(val) => setSettings({ ...settings, promptNormalization: val })}
                placeholder="Оставьте пустым для использования протестированного системного промпта..."
                advancedMode={advancedMode}
              />

              <PromptSettingsBlock
                title="3. Мозг: Таможенный Классификатор (ТН ВЭД)"
                description="Анализ кандидатов из базы и выбор итогового кода ТН ВЭД с учетом правил (ОПИ)."
                modelValue={settings.modelClassification}
                onModelChange={(val) => setSettings({ ...settings, modelClassification: val })}
                promptValue={settings.promptClassification}
                onPromptChange={(val) => setSettings({ ...settings, promptClassification: val })}
                placeholder="Оставьте пустым для использования протестированного системного промпта..."
                advancedMode={advancedMode}
              />
            </Stack>
          </Stack>
          <Box mt="xl" pt="md" style={{ borderTop: '1px solid #eee' }}>
            <Button onClick={handleSave} loading={saving}>
              Сохранить настройки
            </Button>
          </Box>
        </Tabs.Panel>
        {/* ================= ВКЛАДКА БАЗ ДАННЫХ ================= */}
        <Tabs.Panel value="database">
          <Stack maw={900} gap="lg">
            <Alert icon={<IconInfoCircle size={16} />} color="blue" variant="light">
              Управление эталонной базой товаров и истории деклараций. Все операции здесь напрямую влияют на качество распознавания ТН ВЭД.
            </Alert>
            
            {/* Вставляем наш компонент очистки */}
            <DatabaseDashboard socket={socket} />
            
          </Stack>
        </Tabs.Panel>
      </Tabs>
    </Paper>
  );
}