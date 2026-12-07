import { useState, useEffect, useCallback } from 'react';
import { 
  Container, Title, Text, Paper, TextInput, NumberInput, 
  Stack, Group, Image, Button, Center
} from '@mantine/core';
import { Dropzone, IMAGE_MIME_TYPE } from '@mantine/dropzone';
import { IconLink, IconUpload, IconPhoto, IconX } from '@tabler/icons-react';

export default function ImportXMiniApp() {
  const [url, setUrl] = useState('');
  const [weight, setWeight] = useState('');
  const [volume, setVolume] = useState('');
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  // 1. Инициализация Telegram SDK
  const tg = window.Telegram?.WebApp;

  useEffect(() => {
    if (tg) {
      tg.ready(); // Сообщаем ТГ, что приложение загрузилось
      tg.expand(); // Разворачиваем окно на всю высоту экрана
      tg.MainButton.text = "РАССЧИТАТЬ СТОИМОСТЬ";
      tg.MainButton.color = "#228be6"; // Синий цвет под стиль Mantine
    }
  }, [tg]);

  // 2. Управление нативной кнопкой Telegram (MainButton)
  // Кнопка появляется только тогда, когда есть фото или ссылка
  useEffect(() => {
    if (tg) {
      if (file || url) {
        tg.MainButton.show();
      } else {
        tg.MainButton.hide();
      }
    }
  }, [file, url, tg]);

  // 3. Обработка загрузки файла
  const handleFileChange = (newFile) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(newFile);
    setPreviewUrl(newFile ? URL.createObjectURL(newFile) : null);
  };

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // 4. Логика отправки данных на бэкенд
  const handleCalculate = useCallback(async () => {
    if (!tg) return;

    try {
      setIsLoading(true);
      tg.MainButton.showProgress(); // Показываем крутилку загрузки на кнопке ТГ

      // Так как мы отправляем файл, используем FormData
      const formData = new FormData();
      if (file) formData.append('photo', file);
      if (url) formData.append('url', url);
      if (weight) formData.append('weight', weight);
      if (volume) formData.append('volume', volume);

      // Отправляем запрос на наш защищенный эндпоинт
      const response = await fetch('https://твой-домен.ru/api/tma/calculate', {
        method: 'POST',
        headers: {
          // 🔥 ПЕРЕДАЕМ ТОКЕН АВТОРИЗАЦИИ ТЕЛЕГРАМА
          'Authorization': `tma ${tg.initData}` 
        },
        body: formData
      });

      const data = await response.json();

      if (response.ok) {
        // Успех! Можно закрыть окно и прислать результат в чат бота
        tg.close(); 
      } else {
        tg.showAlert(`Ошибка: ${data.error}`);
      }

    } catch (error) {
      console.error(error);
      tg.showAlert("Произошла ошибка при отправке данных.");
    } finally {
      setIsLoading(false);
      tg.MainButton.hideProgress();
    }
  }, [file, url, weight, volume, tg]);

  // Подписываемся на клик по нативной кнопке ТГ
  useEffect(() => {
    if (tg) {
      tg.onEvent('mainButtonClicked', handleCalculate);
      return () => tg.offEvent('mainButtonClicked', handleCalculate);
    }
  }, [handleCalculate, tg]);

  return (
    // Убираем огромные отступы, делаем компактный мобильный вид
    <Container size="sm" py="md" px="sm"> 
      <Paper radius="lg" p="md" bg="transparent">
        <Title order={3} ta="center" mb="xs">
          Детали груза
        </Title>
        <Text ta="center" size="sm" c="dimmed" mb="xl">
          Загрузите фото товара или ссылку, чтобы ИИ определил код ТН ВЭД
        </Text>
        
        <Stack gap="md">
          {/* Dropzone для мобилок отлично работает с камерой и галереей */}
          <Dropzone
            onDrop={(files) => {
              handleFileChange(files[0]);
              setUrl(''); 
            }}
            maxSize={5 * 1024 ** 2}
            accept={IMAGE_MIME_TYPE}
            radius="md"
            className={file ? "border-transparent bg-gray-50" : ""}
          >
            <Group justify="center" gap="md" mih={100} style={{ pointerEvents: 'none' }}>
              {previewUrl ? (
                <Image
                  src={previewUrl}
                  alt="Превью"
                  h={100}
                  w="auto"
                  fit="contain"
                  radius="sm"
                />
              ) : (
                <Stack align="center" gap={5}>
                  <Dropzone.Accept>
                    <IconUpload size={40} color="var(--mantine-color-blue-6)" stroke={1.5} />
                  </Dropzone.Accept>
                  <Dropzone.Reject>
                    <IconX size={40} color="var(--mantine-color-red-6)" stroke={1.5} />
                  </Dropzone.Reject>
                  <Dropzone.Idle>
                    <IconPhoto size={40} color="var(--mantine-color-dimmed)" stroke={1.5} />
                  </Dropzone.Idle>
                  <Text size="sm" inline fw={500}>Сделать фото или выбрать</Text>
                  <Text size="xs" c="dimmed" inline mt={4}>До 5 MB (PNG, JPG)</Text>
                </Stack>
              )}
            </Group>
          </Dropzone>

          <Center>
            <Text size="xs" c="dimmed" fw={500} tt="uppercase">или</Text>
          </Center>

          <TextInput 
            placeholder="Ссылка на 1688 или Taobao..." 
            size="md"
            radius="md"
            value={url}
            onChange={(e) => {
              setUrl(e.currentTarget.value);
              if (file) handleFileChange(null);
            }}
            leftSection={<IconLink size={18} stroke={1.5} />}
          />
          
          <Group grow mt="sm">
            <NumberInput 
              label="Вес (кг)" 
              placeholder="250" 
              size="md"
              radius="md"
              min={0}
              value={weight}
              onChange={setWeight}
            />
            <NumberInput 
              label="Объем (м³)" 
              placeholder="1.5" 
              size="md"
              radius="md"
              min={0}
              decimalScale={2}
              value={volume}
              onChange={setVolume}
            />
          </Group>

          {/* Резервная кнопка для тестов в браузере (вне Телеграма) */}
          {!tg?.initData && (
             <Button mt="xl" size="md" onClick={handleCalculate} loading={isLoading}>
               [Тест] Рассчитать
             </Button>
          )}

        </Stack>
      </Paper>
    </Container>
  );
}