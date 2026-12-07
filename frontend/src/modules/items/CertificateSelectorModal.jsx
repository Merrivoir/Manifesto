import { useState, useEffect } from 'react';
import { useDebouncedValue } from '@mantine/hooks';

import {
  Modal, TextInput, Table, Badge, Button, Text,
  ScrollArea, ActionIcon, LoadingOverlay, Box,
  Tooltip, Stack, Title, Loader, CloseButton
} from '@mantine/core';

import { IconSearch, IconCheck, IconX } from '@tabler/icons-react';

import dayjs from 'dayjs';

// Безопасный парсер для извлечения названия из rawProductData
const extractProductName = (rawData) => {
  if (!rawData) return '—';
  try {
    const parsed = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
    return parsed.productName || '—';
  } catch (e) {
    console.error("Ошибка парсинга rawProductData:", e);
    return '—';
  }
};

import { fsaApi } from '../certs/api.fsa'; // Импортируй свой API для работы с ФСА

export function CertificateSelectorModal({ opened, onClose, onSelect, docType, searchNumber }) {
  // 1. Устанавливаем начальное значение, если компонент монтируется с нуля
  const [search, setSearch] = useState(searchNumber || '');
  const [certificates, setCertificates] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectingId, setSelectingId] = useState(null);
  const [debouncedSearch] = useDebouncedValue(search, 500);

  // 2. 🔥 ДОБАВИТЬ ЭТОТ БЛОК: Синхронизируем стейт при открытии окна
  useEffect(() => {
    if (opened) {
      setSearch(searchNumber || '');
    } else {
      // Подчищаем за собой при закрытии
      setSearch('');
      setCertificates([]);
    }
  }, [opened, searchNumber]);

  const fetchCerts = async (searchQuery) => {
    if (searchQuery.length > 0 && searchQuery.length < 3) return;

    setLoading(true);
    try {
      const data = await fsaApi.fetchList({
        search: searchQuery,
        limit: 20,
        type: docType
      });
      setCertificates(data?.items || []);
    } catch (err) {
      console.error("Ошибка загрузки списка:", err);
    } finally {
      setLoading(false);
    }
  };

  // 3. Вызываем поиск. Он сам подхватит свежий debouncedSearch,
  // так как мы обновили search шагом ранее
  useEffect(() => {
    if (opened) {
      fetchCerts(debouncedSearch);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchCerts пересоздаётся каждый рендер; иначе эффект зациклится
  }, [debouncedSearch, opened]);

  const handleSelect = async (cert) => {
    setSelectingId(cert.id);
    try {
      const fullCert = await fsaApi.searchByNumber(cert.number);
      onSelect(fullCert);
      onClose();
    } catch (err) {
      console.error("Ошибка загрузки полного сертификата:", err);
    } finally {
      setSelectingId(null);
    }
  };

  const modalTitle = !docType ? "База данных сертификатов и деклараций" : docType === 'DECLARATION' ? "Привязка декларации из базы" : "Привязка сертификата из базы";

  return (
    // 1. Увеличили размер модалки до 80% ширины экрана (или можно size="1200px")
    <Modal 
      opened={opened} 
      onClose={onClose} 
      size="94%"
      withCloseButton={false} // Скроем стандартную кнопку, чтобы сделать свою в темной шапке
      padding={0} // Убираем паддинги, чтобы шапка прилегала к краям
      styles={{
        content: { height: '90vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
        body: { flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }
      }}
    >
      {/* КАСТОМНАЯ ТЕМНАЯ ШАПКА */}
      <Box 
        px="md" 
        py="sm" 
        bg="gray.9" // Темный оттенок (можно "dark.7" для глубокого черного)
        style={{ display: 'flex', alignItems: 'center', gap: '20px' }}
      >
        <Title order={4} c="white" style={{ flexShrink: 0 }}>
          {modalTitle}
        </Title>

        <TextInput
          placeholder="Поиск по номеру, артикулу или производителю..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ flex: 1 }}
          variant="filled"
          styles={{
            input: { 
              backgroundColor: 'rgba(255,255,255,0.1)', 
              color: 'white',
              border: 'none',
              '&::placeholder': { color: 'rgba(255,255,255,0.5)' }
            }
          }}
          leftSection={<IconSearch size={18} color="white" style={{ opacity: 0.7 }} />}
          rightSection={
            loading ? (
              <Loader size="xs" color="blue" /> 
            ) : search ? (
              <CloseButton 
                size="sm" 
                variant="transparent" 
                onClick={() => setSearch('')} 
                style={{ color: 'white', opacity: 0.7 }} 
              />
            ) : null
          }
        />

        <ActionIcon 
          variant="subtle" 
          color="gray.0" 
          onClick={onClose}
          size="lg"
        >
          <IconX size={20} />
        </ActionIcon>
      </Box>

      {/* КОНТЕНТ МОДАЛКИ */}
      <Box p="md" style={{ flex: 1, display: 'flex', flexDirection: 'column', position: 'relative', overflow: 'auto' }}>
        <LoadingOverlay 
          visible={selectingId !== null} 
          zIndex={1000} 
          overlayProps={{ blur: 2 }} 
        />
        
        <ScrollArea style={{ flex: 1 }} offsetScrollbars scrollbarSize={4}>
          <Table striped highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th w="25%">Номер / Даты</Table.Th>
                {/* 2. Добавили новую широкую колонку */}
                <Table.Th w="30%">Продукция</Table.Th>
                <Table.Th w="25%">Изготовитель</Table.Th>
                <Table.Th w="10%">Товаров</Table.Th>
                <Table.Th w="10%"></Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {certificates.map((cert) => {
                // Извлекаем название один раз для строки
                const productName = extractProductName(cert.rawProductData);

                return (
                  <Table.Tr key={cert.id}>
                    <Table.Td style={{ verticalAlign: 'top' }}>
                      <Stack gap={6} align="flex-start">
                        <Text size="sm" fw={600}>{cert.number}</Text>
                        <Text size="xs" c="dimmed">
                          {dayjs(cert.issueDate).format('DD.MM.YYYY')} - {dayjs(cert.endDate).format('DD.MM.YYYY')}
                        </Text>
                      </Stack>
                    </Table.Td>
                    
                    {/* ЯЧЕЙКА ПРОДУКЦИИ С ОГРАНИЧЕНИЕМ СТРОК И ТУЛТИПОМ */}
                    <Table.Td style={{ verticalAlign: 'top' }}>
                      <Tooltip 
                        label={productName} 
                        multiline 
                        w={400} 
                        withArrow 
                        transitionProps={{ duration: 200 }}
                        disabled={productName === '—'}
                      >
                        <Text size="xs" lineClamp={3} style={{ whiteSpace: 'normal', lineHeight: 1.3 }}>
                          {productName}
                        </Text>
                      </Tooltip>
                    </Table.Td>

                    <Table.Td style={{ verticalAlign: 'top' }}>
                      <Text size="xs" lineClamp={2} title={cert.manufacterName} mt={4}>{cert.manufacterName}</Text>
                    </Table.Td>
                    
                    <Table.Td style={{ verticalAlign: 'top' }}>
                      <Badge size="xs" color="gray">{cert._count?.products || 0} шт.</Badge>
                    </Table.Td>
                    
                    <Table.Td style={{ verticalAlign: 'top' }}>
                      <Button 
                        size="xs" color="green" variant="light" leftSection={<IconCheck size={14} />}
                        onClick={() => handleSelect(cert)}
                        loading={selectingId === cert.id}
                      >
                        Выбрать
                      </Button>
                    </Table.Td>
                  </Table.Tr>
                );
              })}
              {certificates.length === 0 && !loading && (
                <Table.Tr>
                  <Table.Td colSpan={5} align="center"><Text c="dimmed">Ничего не найдено</Text></Table.Td>
                </Table.Tr>
              )}
            </Table.Tbody>
          </Table>
        </ScrollArea>
      </Box>
    </Modal>
  );
}