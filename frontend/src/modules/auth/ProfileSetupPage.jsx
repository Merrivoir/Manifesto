import { useState, useEffect } from 'react';
import { TextInput, PasswordInput, Button, Paper, Title, Container, FileInput, Avatar, Group, Text, Divider, LoadingOverlay } from '@mantine/core';
import { useNavigate } from 'react-router-dom';
import { IconEye, IconEyeOff } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { useAuth } from '../../components/AuthContext';
import { usersApi } from './api.users'; // <-- Импортируем наш модуль

export function ProfileSetupPage() {
  const navigate = useNavigate();
  const { user, updateUser } = useAuth();
  const [loading, setLoading] = useState(false);

  // Данные формы
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  
  // Green API
  const [idInstance, setIdInstance] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [apiUrl, setApiUrl] = useState('');
  const [apiMediaUrl, setapiMediaUrl] = useState('');
  
  const [avatar, setAvatar] = useState(null); 
  const [avatarPreview, setAvatarPreview] = useState(null);

  // Инициализация данных
  useEffect(() => {
    if (user) {
      setFirstName(user.firstName || '');
      setLastName(user.lastName || '');
      
      if (user.photoUrl) {
        setAvatarPreview(
          user.photoUrl.startsWith('http') 
            ? user.photoUrl 
            : `${window.location.origin}${user.photoUrl}`
        );
      }
      
      if (user.whatsappConfig) {
          setIdInstance(user.whatsappConfig.idInstance || '');
          setApiToken(user.whatsappConfig.apiTokenInstance || '');
          setApiUrl(user.whatsappConfig.apiUrl || '');
          setapiMediaUrl(user.whatsappConfig.apiMediaUrl || '');
      }
    }
  }, [user]);

  const handleFileChange = (file) => {
    setAvatar(file);
    if (file) {
        setAvatarPreview(URL.createObjectURL(file));
    }
  };

  const handleSubmit = async () => {
    setLoading(true);

    try {
        // 1. Собираем объект с данными (без FormData, просто JS объект)
        const profileData = {
            firstName,
            lastName,
            // Добавляем поля Green API только если они не пустые
            ...(idInstance && { idInstance }),
            ...(apiToken && { apiTokenInstance: apiToken }),
            ...(apiUrl && { apiUrl }),
            ...(apiMediaUrl && { apiMediaUrl }),
        };

        // 2. Вызываем метод API (данные + файл отдельно)
        // ВАЖНО: responseData - это уже payload от сервера (благодаря usersApi)
        const responseData = await usersApi.updateProfile(profileData, avatar);

        // Иногда бэкенд возвращает { user: ... }, а иногда сразу объект юзера
        // Добавим проверку для надежности
        const updatedUser = responseData.user || responseData;

        if (!updatedUser) {
           throw new Error('Сервер не вернул данные пользователя');
        }

        // 3. Обновляем контекст
        updateUser(updatedUser);

        setTimeout(() => {
            notifications.show({
                title: "Профиль сохранен!",
                message: "Ваши данные успешно обновлены.",
                color: "green",
            });
            navigate('/dashboard');
        }, 500);

    } catch (error) {
        console.error(error);
        const errorMsg = error.response?.data?.error || error.message || "Ошибка сохранения";
        notifications.show({
            title: "Ошибка",
            message: errorMsg,
            color: "red"
        });
    } finally {
        setLoading(false);
    }
  };

  return (
    <Container size={500} my={40}>
      <Paper withBorder shadow="md" p={30} radius="md" style={{ position: 'relative' }}>
        <LoadingOverlay visible={loading} />

        <Title order={2} ta="center" mb="lg">Заполнение профиля</Title>

        {(!firstName || !lastName) && (
          <Text c="dimmed" size="sm" ta="center" mb="xl">
            Пожалуйста, укажите ваши данные перед началом работы.
          </Text>
        )}

        {/* Аватарка */}
        <Group justify="center" mb="md" style={{ flexDirection: 'column', alignItems: 'center' }}>
          <Avatar
            src={avatarPreview}
            size={120}
            radius={120}
            color="blue"
            style={{ border: '3px solid #4dabf7', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
          >
            {firstName ? firstName.slice(0, 2).toUpperCase() : '?'}
          </Avatar>

          <FileInput
            placeholder="Изменить фото"
            accept="image/png,image/jpeg"
            value={avatar}
            onChange={handleFileChange}
            mt="sm"
            styles={{
              input: {
                textAlign: 'center',
                cursor: 'pointer',
                borderRadius: '20px',
                backgroundColor: '#f8f9fa',
              },
            }}
          />
        </Group>

        {/* Поля ввода */}
        <TextInput
          label="Имя"
          placeholder="Иван"
          required
          error={!firstName ? 'Введите имя' : null}
          value={firstName}
          onChange={(e) => setFirstName(e.currentTarget.value)}
          mb="sm"
        />

        <TextInput
          label="Фамилия"
          placeholder="Иванов"
          error={!lastName ? 'Введите фамилию' : null}
          value={lastName}
          onChange={(e) => setLastName(e.currentTarget.value)}
          mb="md"
        />

        {/* Green API (для админов) */}
        {(user?.role === 'ADMIN' || user?.role === 'MANAGER') && (
          <>
            <Divider my="lg" label="Настройки WhatsApp (Green API)" labelPosition="center" />

            <TextInput
              label="idInstance"
              placeholder="1101..."
              value={idInstance}
              onChange={(e) => setIdInstance(e.currentTarget.value)}
              mb="sm"
            />

            <PasswordInput
              label="apiTokenInstance"
              placeholder="Токен доступа"
              value={apiToken}
              onChange={(e) => setApiToken(e.currentTarget.value)}
              mb="md"
              visibilityToggleIcon={({ reveal }) =>
                reveal ? <IconEyeOff size={16} /> : <IconEye size={16} />
              }
            />

            <TextInput
              label="apiUrl"
              placeholder="URL API"
              description="Берите из кабинета Green API"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.currentTarget.value)}
              mb="md"
            />

            <TextInput
              label="apiMediaUrl"
              placeholder="URL медиафайлов"
              value={apiMediaUrl}
              onChange={(e) => setapiMediaUrl(e.currentTarget.value)}
              mb="md"
            />
          </>
        )}

        <Divider my="lg" />

        <Button
          fullWidth
          mt="xl"
          size="md"
          variant="gradient"
          gradient={{ from: 'blue', to: 'cyan' }}
          onClick={handleSubmit}
          loading={loading}
        >
          Сохранить и продолжить
        </Button>
      </Paper>
    </Container>
  );
}