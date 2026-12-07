/* eslint-disable react-refresh/only-export-components */
// frontend/src/router.jsx
import { createBrowserRouter, Navigate, Outlet, useRouteError } from 'react-router-dom';
import { Button, Container, Title, Text, Group, Stack, Box, Center, Loader } from '@mantine/core';
import { IconHome } from '@tabler/icons-react';
import { AuthProvider, useAuth } from './components/AuthContext';
import { MainLayout } from './components/MainLayout';

// Импорт страниц
import { LoginPage } from './modules/auth/LoginPage';
import { ProfileSetupPage } from './modules/auth/ProfileSetupPage';
import { DashboardAdminPage } from './modules/dashboard/DashboardAdminPage';
import { CertificatesPage } from './modules/certs/CertificatesPage';
import { DashboardClientPage } from './modules/dashboard/DashboardClientPage';
import { DashboardWorkerPage } from './modules/dashboard/DashboardWorkerPage';
import { DashboardManagerPage } from './modules/dashboard/DashboardManagerPage';
import { DatabasePage } from './modules/database/DatabasePage';
import { RequestListPage } from './modules/requests/RequestListPage';
import { RequestEditForm } from './modules/requests/RequestEditForm';
import { RequestItemsPage } from './modules/items/RequestItemsPage';
import { CalculationPage } from './modules/requests/CalculationPage';
import { SettingsPage } from './modules/settings/SettingsPage';
import { UsersPage } from './modules/settings/UserListPage';

import LandingPage from './modules/landing/LandingPage';


// --- КОМПОНЕНТ ОШИБКИ ---
function ErrorPage() {
  const error = useRouteError();
  console.error(error);

  return (
    <Container size="xl" style={{ position: 'relative', overflow: 'hidden' }}>
      <Stack align="center" justify="center" gap={0} h="100vh" py={60} style={{ textAlign: 'center' }}>
        
        {/* === КРЕАТИВНАЯ ЧАСТЬ С ИЛЛЮСТРАЦИЕЙ === */}
        {/* Мы используем готовую иллюстрацию, которая визуализирует "приунывший ИИ" в стиле Отдела 262 */}
        <Box style={{ position: 'relative', marginBottom: -40 }}>
          <img 
            src="/errorPage.jpg" // 🔥 Сюда вставьте путь к сгенерированной картинке (image_0.png)
            alt="Креативная ошибка Отдела 262"
            style={{ 
              maxWidth: '40%', 
              height: 'auto', 
              display: 'block', 
              marginLeft: 'auto', 
              marginRight: 'auto',
              filter: 'drop-shadow(0 10px 30px rgba(92, 124, 250, 0.1))', // Добавим мягкую indigo-тень
            }} 
          />
        </Box>

        {/* === ТЕКСТОВАЯ ЧАСТЬ (Она стала частью дизайна) === */}
        <Stack gap="xs" align="center" style={{ zIndex: 2 }}>
          <Title order={1} fw={900} size={48} style={{ letterSpacing: '-1.5px', color: 'var(--mantine-color-indigo-7)' }}>
            УПС! ЧТО-ТО ПОШЛО НЕ ТАК
          </Title>
          
          <Text c="dimmed" size="lg" fw={500} maw={500}>
            Произошла ошибка при загрузке страницы.
          </Text>
          
          {/* Добавляем "креативный" подзаголовок в стиле ИИ-системы */}
          <Stack gap={2} mt="xs">
            <Text size="xs" c="dimmed" fw={700}>Данные затерялись в потоке.</Text>
            <Text size="xs" c="dimmed">Мы отправили ИИ на поиски.</Text>
          </Stack>

          {/* === НАВИГАЦИЯ (Кнопка стала более премиальной) === */}
          <Group justify="center" mt={40}>
            <Button 
              size="lg"
              radius="xl"
              variant="filled"
              color="indigo"
              leftSection={<IconHome size={18} />}
              onClick={() => window.location.href = '/'}
              style={{
                boxShadow: '0 4px 15px rgba(92, 124, 250, 0.25)',
                transition: 'transform 0.2s ease',
              }}
              // Небольшая интерактивность при наведении
              styles={{ root: { '&:hover': { transform: 'translateY(-2px)' }}}}
            >
              На главную
            </Button>
          </Group>
        </Stack>
      </Stack>
    </Container>
  );
}

const DashboardDispatcher = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return <Center h="100%"><Loader /></Center>;
  }

  if (!user) return null; // Или редирект на логин, но это делает роутер

  switch (user.role) {
    case 'ADMIN':
      return <DashboardAdminPage />;
    
    case 'MANAGER':
      return <DashboardManagerPage />;
    
    case 'CLIENT':
      return <DashboardClientPage />;
    
    case 'WORKER':
      return <DashboardWorkerPage />;
    
    default:
      return <div>Роль не определена: {user.role}</div>;
  }
};

// --- УМНЫЙ РЕДИРЕКТ ---
const RootRedirector = () => {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  
  // Исполнителя -> сразу в рабочее место
  if (user.role === 'WORKER') {
      return <Navigate to="/workplace" replace />;
  }
  
  // Остальных -> к списку заявок
  return <Navigate to="/dashboard" replace />;
};

// --- ЗАЩИТА ---
const Protect = ({ roles, children }) => {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;

  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }
  return children;
};

// --- РОУТЕР ---
export const router = createBrowserRouter([
  {
    path: '/',
    element: (
      <AuthProvider>
        <Outlet />
      </AuthProvider>
    ),
    errorElement: <ErrorPage />,
    children: [
      
      { index: true, element: <RootRedirector /> },
      { path: 'login', element: <LoginPage /> },
      
      {
        path: 'profile',
        element: <Protect>
          <ProfileSetupPage />
        </Protect>
      },

      // ОСНОВНОЙ ЛЕЙАУТ (МЕНЮ + ШАПКА)
      {
        element: <MainLayout />, 
        errorElement: <ErrorPage />,
        children: [
          {
            path: 'dashboard',
            element: (
              <Protect> {/* Доступно всем залогиненным */}
                <DashboardDispatcher />
              </Protect>
            )
          },
          
          // 1. ЗАЯВКИ (Админ, Менеджер, Клиент)
          {
            path: 'requests',
            element: (
              <Protect roles={['ADMIN', 'MANAGER', 'WORKER']}>
                <RequestListPage />
              </Protect>
            )
          },
          
          // 2. РЕДАКТИРОВАНИЕ ЗАЯВКИ
          {
            path: 'requests/:id',
            element: (
              <Protect roles={['ADMIN', 'MANAGER', 'WORKER']}>
                <RequestEditForm />
              </Protect>
            )
          },

          // 2А. РЕДАКТИРОВАНИЕ ЗАЯВКИ
          {
            path: 'requests/:id/calc',
            element: (
              <Protect roles={['ADMIN', 'MANAGER', 'WORKER']}>
                <CalculationPage />
              </Protect>
            )
          },

          // 3. 🔥 РАБОЧЕЕ МЕСТО (Поток задач)
          {
            path: 'workplace', 
            element: (
              <Protect roles={['WORKER', 'MANAGER', 'ADMIN']}>
                <RequestItemsPage />
              </Protect>
            ),
          },

          // 4. БАЗА ЗНАНИЙ
          {
            path: 'database',
            element: (
              <Protect roles={['ADMIN', 'MANAGER', 'WORKER']}>
                <DatabasePage />
              </Protect>
            )
          },
          
          // 4A. СЕРТИФИКАТЫ (Только Админ)
          {
            path: 'certs',
            element: (
              <Protect roles={['ADMIN', 'MANAGER', 'WORKER']}>
                <CertificatesPage />
              </Protect>
            )
          },

          // 5. НАСТРОЙКИ
          {
            path: 'settings',
            element: (
              <Protect roles={['ADMIN']}>
                <SettingsPage />
              </Protect>
            )
          },
          
          // 6. ПОЛЬЗОВАТЕЛИ
          {
            path: 'users',
            element: (
              <Protect roles={['ADMIN']}>
                <UsersPage />
              </Protect>
            )
          },

          // 6. ПОЛЬЗОВАТЕЛИ
          {
            path: 'landing',
            element: (
              <Protect roles={['ADMIN']}>
                <LandingPage />
              </Protect>
            )
          }
        ]
      },

      { path: '*', element: <Navigate to="/" replace /> }
    ]
  }
]);