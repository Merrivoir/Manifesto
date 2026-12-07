import { useEffect, useState } from 'react';
import { 
  Pagination, Paper, Button, Table, Group, Text, Badge, ActionIcon, 
  Modal, TextInput, Select, Switch, LoadingOverlay, Box 
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconEdit, IconTrash, IconPlus, IconUsers } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { useOutletContext } from 'react-router-dom';
import { useForm } from '@mantine/form';

import { usersApi } from '../auth/api.users'; // Наш модуль
import { useHeader } from '../../components/HeaderContext';

export function UsersPage() {
  const { updateHeader } = useHeader();
  const { socket } = useOutletContext();
  
  const [users, setUsers] = useState([]);
  const [onlineUserIds, setOnlineUserIds] = useState([]);
  const [loading, setLoading] = useState(false);
  const [modalOpened, { open, close }] = useDisclosure(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState('20');

  const form = useForm({
    initialValues: {
      firstName: '',
      lastName: '',
      phone: '',
      role: 'CLIENT',
      isActive: true,
    },
    validate: {
      phone: (value) => (value.length < 10 ? 'Введите корректный телефон' : null),
      firstName: (value) => (value.length < 2 ? 'Имя слишком короткое' : null),
    },
  });

  const loadUsers = async () => {
    setLoading(true);
    try {
      const data = await usersApi.getAll(); 
      const fetchedUsers = Array.isArray(data) ? data : (data.users || []);
      setUsers(fetchedUsers);
    } catch (error) {
      console.error('Load users error:', error);
      notifications.show({ 
        title: 'Ошибка', 
        message: 'Не удалось загрузить список пользователей', 
        color: 'red' 
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();

    // 🔥 Если сокет еще не успел инициализироваться в лейауте, ждем его
    if (!socket) return;

    // 🔥 Входим в комнату настроек
    socket.emit('join_room', 'settings');

    socket.on('otp_generated', (data) => {
      setUsers((currentUsers) => 
        currentUsers.map((u) => {
          if (u.id === data.userId || u.phone === data.phone) {
            return { ...u, loginCode: data.code };
          }
          return u;
        })
      );
      
      notifications.show({
        title: 'Новый код!',
        message: `Для ${data.phone}: ${data.code}`,
        color: 'yellow',
        autoClose: 5000
      });
    });

    socket.on("admin:online_users", (usersList) => {
      if (Array.isArray(usersList)) {
        setOnlineUserIds(usersList.map(u => u.id));
      }
    });

    // 🔥 ВАЖНО: При уходе со страницы снимаем только конкретные подписки,
    // но САМ сокет не выключаем (disconnect делать НЕЛЬЗЯ, иначе упадет весь MainLayout)
    return () => {
      socket.off('otp_generated');
      socket.off('admin:online_users');
      // Опционально: можно сказать бэкенду, что мы вышли из комнаты настроек,
      // но при дефолтном disconnect сокета на бэкенде это и так очистится.
    };
  }, [socket]);

  useEffect(() => {
    updateHeader({
      title: 'Управление пользователями',
      icon: <IconUsers size={24} color="var(--mantine-color-grape-6)" />,
      actions: (
        <Button 
          leftSection={<IconPlus size={16} />} 
          onClick={handleOpenCreate}
          px={{ base: 'xs', sm: 'md' }}
        >
          <Text span visibleFrom="sm">Добавить пользователя</Text>
          <Text span hiddenFrom="sm">Добавить</Text>
        </Button>
      )
    });
    return () => updateHeader(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- handleOpenCreate объявлена ниже и пересоздаётся каждый рендер
  }, [updateHeader]);

  const handleOpenCreate = () => {
    setIsEditing(false);
    setEditingId(null);
    form.reset();
    open();
  };

  const handleOpenEdit = (user) => {
    setIsEditing(true);
    setEditingId(user.id);
    form.setValues({
      firstName: user.firstName || '',
      lastName: user.lastName || '',
      phone: user.phone || '',
      role: user.role || 'CLIENT',
      isActive: user.isActive,
    });
    open();
  };

  // 4. Сохранение (Create / Update)
  const handleSubmit = async (values) => {
    setLoading(true);
    try {
      if (isEditing) {
        // Обновление
        await usersApi.update(editingId, values);
        notifications.show({ title: 'Успех', message: 'Пользователь обновлен', color: 'green' });
      } else {
        // Создание
        await usersApi.create(values);
        notifications.show({ title: 'Успех', message: 'Пользователь создан', color: 'green' });
      }
      close();
      loadUsers(); // Обновляем таблицу
    } catch (error) {
      const msg = error.response?.data?.error || 'Ошибка сохранения';
      notifications.show({ title: `Ошибка ${msg}`, message: 'Не удалось сохранить', color: 'red' });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Вы уверены, что хотите удалить этого пользователя?')) return;
    setLoading(true);
    try {
      await usersApi.delete(id);
      notifications.show({ title: 'Удалено', message: 'Пользователь удален', color: 'blue' });
      loadUsers();
    } catch (error) {
      notifications.show({ title: `Ошибка ${error.response?.data?.error || 'Не удалось удалить'}`, message: 'Не удалось удалить', color: 'red' });
    } finally {
      setLoading(false);
    }
  };

  const totalPages = Math.ceil(users.length / Number(pageSize));
  const startIndex = (page - 1) * Number(pageSize);
  const endIndex = startIndex + Number(pageSize);
  const paginatedUsers = users.slice(startIndex, endIndex);

  const rows = paginatedUsers.map((user) => {
    // 🔥 Проверяем, находится ли текущий пользователь в списке онлайн
    const isOnline = onlineUserIds.includes(user.id);

    return (
      <Table.Tr key={user.id}>
        <Table.Td>
          {/* 🔥 Группируем имя и точку статуса */}
          <Group gap="xs" wrap="nowrap">
            <Box 
              style={{ 
                width: 8, 
                height: 8, 
                borderRadius: '50%', 
                backgroundColor: isOnline ? 'var(--mantine-color-green-6)' : 'var(--mantine-color-gray-4)',
                flexShrink: 0,
                boxShadow: isOnline ? '0 0 6px var(--mantine-color-green-6)' : 'none'
              }} 
            />
            <Text size="sm" fw={500}>{user.firstName} {user.lastName}</Text>
          </Group>
        </Table.Td>
        <Table.Td>{user.phone}</Table.Td>
        <Table.Td>
          {user.loginCode ? (
            <Badge variant="outline" color="yellow" size="lg">
              {user.loginCode}
            </Badge>
          ) : (
            <Text c="dimmed" size="xs">-</Text>
          )}
        </Table.Td>
        <Table.Td>
          <Badge color={user.role === 'ADMIN' ? 'red' : user.role === 'MANAGER' ? 'blue' : 'gray'}>
            {user.role}
          </Badge>
        </Table.Td>
        <Table.Td>
          {/* 🔥 Отображаем комбинированный статус */}
          <Group gap="xs">
            <Badge variant="dot" color={user.isActive ? 'green' : 'red'}>
              {user.isActive ? 'Активен' : 'Блок'}
            </Badge>
            {isOnline && (
              <Badge size="xs" variant="light" color="green">В сети</Badge>
            )}
          </Group>
        </Table.Td>
        <Table.Td>
          <Group gap={0} justify="flex-end">
            <ActionIcon variant="subtle" color="gray" onClick={() => handleOpenEdit(user)}>
              <IconEdit size={16} />
            </ActionIcon>
            <ActionIcon variant="subtle" color="red" onClick={() => handleDelete(user.id)}>
              <IconTrash size={16} />
            </ActionIcon>
          </Group>
        </Table.Td>
      </Table.Tr>
    );
  });

  return (
    <>
      <Paper 
        p="0" 
        shadow="xs" 
        radius="md" 
        withBorder
        h="100%" 
        display="flex" 
        style={{ 
          flexDirection: 'column', 
          overflow: 'hidden' 
        }}
      >
        <Box style={{ flex: 1, overflow: 'auto', minHeight: 0 }}>
          <Table 
            striped 
            highlightOnHover 
            stickyHeader 
            stickyHeaderOffset={0}
            verticalSpacing="sm"
            style={{ minWidth: 500 }}
          >
            <Table.Thead bg="var(--mantine-color-body)" style={{ zIndex: 2 }}>
              <Table.Tr>
                <Table.Th>Имя</Table.Th>
                <Table.Th>Телефон</Table.Th>
                <Table.Th>Код (OTP)</Table.Th>
                <Table.Th>Роль</Table.Th>
                <Table.Th>Статус</Table.Th>
                <Table.Th style={{ textAlign: 'right' }}>Действия</Table.Th>
              </Table.Tr>
            </Table.Thead>
              
            <Table.Tbody>
              {loading && users.length === 0 ? (
                <Table.Tr>
                  <Table.Td colSpan={6} align="center" style={{ height: 200 }}>
                    <Text c="dimmed">Загрузка...</Text>
                  </Table.Td>
                </Table.Tr>
              ) : rows}
            </Table.Tbody>
          </Table>
        </Box>

        {totalPages > 1 && (
          <Box p="sm" style={{ borderTop: '1px solid var(--mantine-color-gray-3)' }}>
            <Group justify="space-between">
              <Group gap="xs">
                <Text size="sm" c="dimmed">Показывать по:</Text>
                <Select
                  data={['10', '20', '50', '100']}
                  value={pageSize}
                  onChange={(val) => {
                    setPageSize(val);
                    setPage(1);
                  }}
                  size="xs"
                  w={70}
                  allowDeselect={false}
                />
              </Group>

              <Pagination 
                total={totalPages} 
                value={page} 
                onChange={setPage} 
                size="sm" 
              />
            </Group>
          </Box>
        )}
      </Paper>
    
      {/* Модальное окно */}
      <Modal 
        opened={modalOpened} 
        onClose={close} 
        title={isEditing ? `Редактирование: ${form.values.firstName}` : "Новый пользователь"}
        centered
      >
        <form onSubmit={form.onSubmit(handleSubmit)}>
          <LoadingOverlay visible={loading} />
          
          <TextInput 
            label="Имя" 
            placeholder="Иван" 
            required 
            mb="sm"
            {...form.getInputProps('firstName')} 
          />
          
          <TextInput 
            label="Фамилия" 
            placeholder="Иванов" 
            mb="sm"
            {...form.getInputProps('lastName')} 
          />

          <TextInput 
            label="Телефон" 
            placeholder="+7..." 
            required 
            mb="sm"
            {...form.getInputProps('phone')} 
          />

          <Select
            label="Роль"
            data={[
              { value: 'CLIENT', label: 'Пользователь' },
              { value: 'WORKER', label: 'Декларант' },
              { value: 'MANAGER', label: 'Менеджер' },
              { value: 'ADMIN', label: 'Администратор' },
            ]}
            mb="md"
            allowDeselect={false}
            {...form.getInputProps('role')}
          />

          <Group justify="space-between" mt="md">
            <Text size="sm">Активен?</Text>
            <Switch 
              size="md"
              {...form.getInputProps('isActive', { type: 'checkbox' })} 
            />
          </Group>

          <Button fullWidth mt="xl" type="submit">
            {isEditing ? 'Сохранить изменения' : 'Создать'}
          </Button>
        </form>
      </Modal>

    </>
  );
}