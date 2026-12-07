

import {
  IconListDetails, IconFileText, IconDatabase, IconChartBar, IconTruck,
  IconUsers, IconSettings, IconCertificate
} from '@tabler/icons-react';

import { ScrollArea, NavLink, Tooltip, rem, Stack } from '@mantine/core';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';

// Роли
const ROLES = {
  ADMIN: 'ADMIN',
  MANAGER: 'MANAGER',
  WORKER: 'WORKER',
  CLIENT: 'CLIENT',
};

// Конфигурация меню
const NAV_CONFIG = {
  ADMIN: [
    { label: 'Все заявки', icon: IconListDetails, path: '/requests' },
    { label: 'Поток задач', icon: IconFileText, path: '/workplace' },
    { label: 'База Знаний', icon: IconDatabase, path: '/database' },
    { label: 'Сертификаты', icon: IconCertificate, path: '/certs' },
    { label: 'Пользователи', icon: IconUsers, path: '/users' },
    { label: 'Настройки', icon: IconSettings, path: '/settings' },
  ], 
  MANAGER: [
    { label: 'Заявки', icon: IconListDetails, path: '/requests' },
    { label: 'Позиции', icon: IconFileText, path: '/workplace' },
    { label: 'База Знаний', icon: IconDatabase, path: '/database' },
    { label: 'Сертификаты', icon: IconCertificate, path: '/certs' },
  ],
  WORKER: [
    { label: 'Заявки', icon: IconListDetails, path: '/requests' },
    { label: 'Мои задачи', icon: IconFileText, path: '/workplace' },
    { label: 'База Знаний', icon: IconDatabase, path: '/database' },
    { label: 'Сертификаты', icon: IconCertificate, path: '/certs' },
  ],
  CLIENT: [
    { label: 'Мои грузы', icon: IconTruck, path: '/dashboard' },
    { label: 'Финансы', icon: IconChartBar, path: '/finance' },
  ],
};

export function Navigation({ onLinkClick }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();

  if (!user) return null;

  const role = user?.role || ROLES.CLIENT;
  const navItems = NAV_CONFIG[role] || [];

  return (
    <ScrollArea
      style={{
        flex: 1,
        width: rem(80), // Фиксированная ширина панели
        borderRight: '1px solid var(--mantine-color-gray-2)',
        backgroundColor: 'var(--mantine-color-white)',
      }}
      pt="xl" // Отступ сверху, чтобы иконки не прилипали к самому краю
      pb="md"
    >
      <Stack gap="sm" align="center">
        {navItems.map((item) => {
          // Проверка активности
          const isActive = location.pathname.startsWith(item.path);
          const Icon = item.icon;

          return (
            <Tooltip
              key={item.path}
              label={item.label}
              position="right"
              withArrow
              transitionProps={{ duration: 200 }}
              openDelay={150} // Небольшая задержка, чтобы тултипы не мельтешили при быстром движении мыши
            >
              <NavLink
                onClick={() => {
                  navigate(item.path);
                  if (onLinkClick) onLinkClick();
                }}
                leftSection={<Icon size="1.6rem" stroke={1.5} />}
                active={isActive}
                // Выделяем активный пункт легким фоном, неактивные оставляем прозрачными
                variant={isActive ? 'light' : 'subtle'}
                color="violet"
                
                styles={(theme) => ({
                  root: {
                    borderRadius: theme.radius.md,
                    width: rem(48), // Делаем кнопку идеально квадратной
                    height: rem(48),
                    padding: 0, // Убираем стандартные отступы
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                  },
                  section: {
                    margin: 0, // Убираем отступ от иконки (раньше он отодвигал текст)
                  },
                  body: {
                    display: 'none', // Жестко скрываем текстовый блок навсегда
                  }
                })}
              />
            </Tooltip>
          );
        })}
      </Stack>
    </ScrollArea>
  );
}