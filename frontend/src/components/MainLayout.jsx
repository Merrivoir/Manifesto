import { useState, useEffect } from 'react';
import { 
  AppShell, Group, Stack, Burger, Box, Menu, Avatar, Text 
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { Outlet, useNavigate } from 'react-router-dom';
import { IconUser, IconLogout, IconBell, IconFileText } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { io } from 'socket.io-client';

import { Navigation } from './Navigation'; 
import { useAuth } from './AuthContext';
import { HeaderProvider, useHeader } from './HeaderContext';
import { ProductsProvider } from './ProductsContext';
import { getAvatarUrl } from '../utils/imageHelper';

function MainLayoutContent() {
  // Оставили только мобильный бургер, стейт collapsed больше не нужен
  const [mobileOpened, { toggle: toggleMobile }] = useDisclosure();
  
  const { user, logout } = useAuth();
  const [socket, setSocket] = useState(null);
  const navigate = useNavigate();  
  const avatarSrc = user?.photoUrl ? `${getAvatarUrl(user.photoUrl)}` : null;
  const userId = user?.id;

  // 🔥 СТЕЙТ ШАПКИ 🔥
  const { headerState } = useHeader(); 
  const { title, subtitle, icon, stats, search, tools, actions } = headerState || {};

  // =========================================================================
  // 🔥 ЕДИНАЯ ТОЧКА ВХОДА SOCKET.IO
  // =========================================================================
  useEffect(() => {
    const token = localStorage.getItem('token');

    // Нет авторизации — сокет не создаём; подключённый ранее сокет
    // гасится в cleanup предыдущего запуска эффекта
    if (!userId || !token) {
      return undefined;
    }

    const newSocket = io({ 
      auth: { token },
      transports: ['websocket'],  
      reconnectionAttempts: 5     
    });

    // Устанавливаем сокет. Это вызовет ререндер Outlet, 
    // и все дочерние useEffect(..., [socket]) успешно запустятся!
    // Публикация сокета — это и есть синхронизация с внешней системой (socket.io)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- без публикации дети не подпишутся на события
    setSocket(newSocket);

    newSocket.on('connect', () => {
      console.log('🟢 Socket connected:', newSocket.id);
    });
    
    newSocket.on("session_superseded", (data) => {
      alert(data.message);
      newSocket.disconnect();
      setSocket(null);
      logout(); 
      navigate("/login");
    });

    newSocket.on('connect_error', (err) => {
      console.error('🔴 Socket connection error:', err);
    });

    newSocket.on('notification', (data) => {
      notifications.show({
        title: data.title || 'Уведомление',
        message: data.message,
        color: data.type === 'error' ? 'red' : 'violet', // Используем фиолетовый в стиле проекта
        icon: <IconBell size={18} />,
        autoClose: 5000,
        withBorder: true,
      });
    });

    return () => {
      newSocket.disconnect();
      setSocket(prev => (prev === newSocket ? null : prev));
    };
  }, [userId, logout, navigate]); // Зависимости правильные

  return (
    <AppShell
      header={{ height: 64 }} // Сделали чуть тоньше для элегантности
      navbar={{
        width: 80, // Жестко фиксируем 80px, как в Navigation
        breakpoint: 'sm',
        collapsed: { mobile: !mobileOpened },
      }}
      padding="0" 
    >

      <AppShell.Header  
        style={{ 
          backgroundColor: 'rgba(255, 255, 255, 0.85)', 
          backdropFilter: 'saturate(180%) blur(20px)',  
          WebkitBackdropFilter: 'saturate(180%) blur(20px)', 
          borderBottom: '1px solid var(--mantine-color-gray-2)',
          boxShadow: '0 4px 30px rgba(0, 0, 0, 0.02)'
        }}
      >
        {/* 🔥 wrap="nowrap" не даст элементам спрыгнуть на новую строку */}
        <Group h="100%" pl={28} pr="md" justify="space-between" align="center" wrap="nowrap">
          
          {/* =========================================
              ЛЕВАЯ ЧАСТЬ: Бургер и Заголовок
              ========================================= */}
          {/* flexShrink: 0 защищает логотип от сжатия, если поиск слишком длинный */}
          <Group gap="md" align="center" wrap="nowrap" style={{ flexShrink: 0 }}>
            <Burger opened={mobileOpened} onClick={toggleMobile} hiddenFrom="sm" size="sm" />
            
            {/* УМНЫЙ РЕНДЕР ЗАГОЛОВКА: */}
            {typeof title === 'string' ? (
              // 1. НОВЫЙ ФОРМАТ
              <Group gap="sm" wrap="nowrap">
                
                {/* 🔥 Рендерим кастомную иконку, а если ее нет - дефолтную */}
                {icon ? icon : <IconFileText size={24} color="var(--mantine-color-blue-6)" />}
                
                <Stack gap={0} ml={{ base: 0, sm: 16 }}>
                  <Text fw={600} size={{ base: 'lg', sm: 'xl' }} lh={1}>
                    {title || 'Отдел 262'}
                  </Text>
                  {subtitle && (
                    <Text size="xs" c="dimmed" visibleFrom="sm">{subtitle}</Text>
                  )}
                </Stack>
              </Group>
            ) : (
              // 2. СТАРЫЙ ФОРМАТ (остается без изменений)
              <Box ml={{ base: 0, sm: 16 }}>
                {title || <Text fw={600} size="xl">Отдел 262</Text>}
              </Box>
            )}
          </Group>

          {/* =========================================
              ЦЕНТРАЛЬНАЯ ЧАСТЬ: Слоты Инструментов (Поиск, Статистика)
              ========================================= */}
          {/* flex: 1 заставляет этот блок занять всё свободное место по центру */}
          <Group gap="lg" style={{ flex: 1 }} justify="flex-end" wrap="nowrap">
            
            {/* Слот 1: Статистика (прячем на мобилках и планшетах) */}
            {stats && (
              <Box visibleFrom="lg" style={{ maxWidth: 400 }}>
                {stats}
              </Box>
            )}

            {/* Слот 2: Поиск (резиновый, сжимается на мобилках) */}
            {search && (
              <Box style={{ flex: 1, minWidth: 120, maxWidth: 320 }}>
                {search}
              </Box>
            )}

            {/* Слот 3: Инструменты вроде SegmentedControl (прячем на мобилках) */}
            {tools && (
              <Box visibleFrom="sm">
                {tools}
              </Box>
            )}
          </Group>

          {/* =========================================
              ПРАВАЯ ЧАСТЬ: Экшены и Профиль
              ========================================= */}
          <Group gap="md" wrap="nowrap" style={{ flexShrink: 0 }}>
            {/* Кнопки "Создать", "Сохранить" и т.д. */}
            {actions && <Box>{actions}</Box>}

            {/* Профиль (остался без изменений, только добавили скрытие имени) */}
            <Menu shadow="md" width={200} position="bottom-end" radius="md">
              <Menu.Target>
                <Group style={{ cursor: 'pointer' }} gap="sm" wrap="nowrap">
                  <Avatar color="violet" radius="xl" src={avatarSrc} size={36}>
                    {user?.firstName?.[0] || 'U'}
                  </Avatar>
                  <Box visibleFrom="sm"> {/* Скрываем блок с текстом на мобилках */}
                    <Text size="sm" fw={600} lh={1}>
                      {user?.firstName || 'Пользователь'}
                    </Text>
                  </Box>
                </Group>
              </Menu.Target>

              <Menu.Dropdown>
                <Menu.Item leftSection={<IconUser size={16} stroke={1.5} />} onClick={() => navigate('/profile')}>
                  Профиль
                </Menu.Item>
                <Menu.Divider />
                <Menu.Item color="red" leftSection={<IconLogout size={16} stroke={1.5} />} onClick={logout}>
                  Выйти
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>

        </Group>
      </AppShell.Header>

      <AppShell.Navbar p={0} style={{ borderRight: 'none' }}>
        <Navigation onLinkClick={() => mobileOpened && toggleMobile()} />
      </AppShell.Navbar>

      <AppShell.Main 
        bg="gray.0"
        style={{ height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      >
        <Outlet context={{ socket }} />
      </AppShell.Main>

    </AppShell>
  );
}

// Обертка для провайдера
export function MainLayout() {
  return (
    <HeaderProvider>
      <ProductsProvider>
        <MainLayoutContent />
      </ProductsProvider>
    </HeaderProvider>
  );
}