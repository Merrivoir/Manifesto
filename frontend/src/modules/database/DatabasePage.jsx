// frontend/src/modules/database/DatabasePage.jsx

import { useState, useEffect, useMemo, useCallback  } from 'react';
import { 
  Paper, Group, Button, FileButton, Table, 
  LoadingOverlay, Box, Badge, Text, ActionIcon, Tooltip,
  Progress, Pagination, Stack
} from '@mantine/core';

import { 
  IconUpload, IconPencil, IconTrash, IconDatabase,
  IconCertificate, IconFileCheck, IconPlus, IconCopy, IconFiles,
  IconCheck, IconX, IconBrain
} from '@tabler/icons-react';

import { notifications } from '@mantine/notifications';
import dayjs from 'dayjs';

import { useAuth } from '../../components/AuthContext';
import { useHeader } from '../../components/HeaderContext';
import { useProducts } from '../../components/ProductsContext'; 
import { ExcelColumnFilter } from '../../components/ExcelFilter';
import { productApi } from './api'; 
import { ProductFormModal } from './ProductFormModal'; 
import { useTitle } from '../../utils/useTitle';

const translitMap = {
  'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'yo', 'ж': 'zh', 'з': 'z',
  'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r',
  'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'kh', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh',
  'щ': 'shch', 'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ia'
};

const stopKeywords = ['нет', 'новый', 'новая'];

function createLink(docString) {
  if (!docString) return null;
  let slug = docString.trim().toLowerCase();
  slug = slug.split('').map(c => translitMap[c] || c).join('');
  slug = slug.replace(/[./]/g, '').replace(/\s+/g, '-').replace(/[^a-z0-9-_]/g, '');
  slug = slug.replace(/-+/g, '-').replace(/^-|-$/g, '');
  return `/${slug}/`;
}

function getCertificateUrl(number, type) {
  
  if (!number) return null;
  const normalized = number.toLowerCase().trim();
  
  if (stopKeywords.some(w => normalized.includes(w))) return null;
  const path = createLink(number);
  
  if (!path) return null;
  
  if (type === 'CC') {
    return `https://сертификаты-соответствия.рус${path}`;
  }
  
  if (type === 'DC') {
    return `https://декларации-соответствия.рус${path}`;
  }
  
  return null;
}

const CertificateBadge = ({ number, dateFrom, dateTo, type }) => {
  if (!number) return null;
  const start = dayjs(dateFrom); const end = dayjs(dateTo); const now = dayjs();
  const isExpired = dateTo && end.isBefore(now);
  const color = isExpired ? 'red' : (type === 'CC' ? 'green' : 'blue');
  const Icon = type === 'CC' ? IconCertificate : IconFileCheck;
  const label = type === 'CC' ? 'Сертификат (СС)' : 'Декларация (ДС)';
  const linkUrl = getCertificateUrl(number, type);
  let percent = 0;
  if (dateFrom && dateTo) {
    const totalDays = end.diff(start, 'day'); const daysPassed = now.diff(start, 'day');
    if (totalDays > 0) percent = Math.max(0, Math.min(100, (daysPassed / totalDays) * 100));
  }
  return (
    <Tooltip 
      label={
        <Stack gap="xs" p={5} w={220}>
          <Group justify="space-between"><Text size="sm" fw={700}>{label}</Text><Text size="xs" c="dimmed">{number}</Text>{linkUrl && <Text size="xs" c="blue">Нажмите, чтобы открыть реестр ↗</Text>}{isExpired && <Badge color="red" size="xs">Истек</Badge>}</Group>
          <Group justify="space-between" align="center" gap="xs" wrap="nowrap" w="100%"><Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>{dateFrom ? start.format('DD.MM.YY') : '?'}</Text>{dateTo && (<Progress value={percent} size="sm" radius="xl" style={{ flex: 1 }} color={percent > 90 ? 'red' : percent > 50 ? 'orange' : 'teal'} bg="rgba(255,255,255, 0.1)" />)}<Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>{dateTo ? end.format('DD.MM.YY') : '∞'}</Text></Group>
        </Stack>
      } color="dark" withArrow transitionProps={{ duration: 200, transition: 'pop' }}
    >
      <Box style={{ position: 'relative', display: 'inline-block' }}>
        <ActionIcon variant="light" color={color} size="sm" radius="xl" component={linkUrl ? 'a' : 'div'} href={linkUrl || undefined} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} style={{ cursor: linkUrl ? 'pointer' : 'default' }}><Icon size={14} /></ActionIcon>
        {dateTo && percent > 80 && !isExpired && (<Box style={{ position: 'absolute', bottom: -2, left: 0, right: 0, height: 2, background: 'orange', borderRadius: 2 }}/>)}
      </Box>
    </Tooltip>
  );
};

// Копирование в буфер обмена (для браузеров без поддержки Clipboard API)
const unsecuredCopyToClipboard = (text) => {
  const textArea = document.createElement("textarea");
  textArea.value = text;
  textArea.style.position = "fixed";
  textArea.style.left = "-9999px";
  textArea.style.top = "0";
  document.body.appendChild(textArea);
  textArea.focus();
  textArea.select();
  try { 
    document.execCommand('copy');
    notifications.show({ title: 'Скопировано (HTTP)', message: 'Текст скопирован.', color: 'yellow', icon: <IconCheck size={18} />, autoClose: 3000, });
  } catch (e) {
    console.error(e);
    notifications.show({ title: 'Ошибка', message: 'Не удалось скопировать', color: 'red', icon: <IconX size={18} />, });
  }
  
  document.body.removeChild(textArea);
};

// Копирование данных позиции в буфер обмена
const handleCopy = (item) => {
  const fmtDate = (d) => d ? dayjs(d).format('DD.MM.YYYY') : '';
  const arr = [
    item.tnvedCode || '',
    item.additionalCode || '',
    item.name || '',
    item.description31 || '',
    item.marking || '',
    item.trademark || '',
    item.manufacturer || '',
    item.ccNumber || '',
    fmtDate(item.ccDateFrom), 
    fmtDate(item.ccDateTo),
    item.dcNumber || '',
    fmtDate(item.dcDateFrom),
    fmtDate(item.dcDateTo)
  ];
  
  const plainText = arr.join("\t");
  const html = `
  <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta http-equiv=Content-Type content="text/html; charset=utf-8">
      <style> td { font-family: Calibri, sans-serif; font-size: 10pt; vertical-align: top; white-space: pre-wrap; mso-number-format:"@"; }</style>
    </head>
    <body>
      <table border=1>
        <tr> ${arr.map(val => `<td>${val ? String(val).replace(/\n/g, '<br>') : ''}</td>`).join('')} </tr>
      </table>
    </body>
  </html>
  `;
  if (navigator.clipboard && navigator.clipboard.write) {
    const clipboardItem = new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([plainText], { type: "text/plain" }) });
    navigator.clipboard.write([clipboardItem])
      .then(() => {
        notifications.show({ title: 'Скопировано', message: `${item.tnvedCode} - ${item.name}`, color: 'teal', icon: <IconCheck size={18} />, autoClose: 2000, });
      })
      .catch(() => { unsecuredCopyToClipboard(plainText); });
  } else {
    unsecuredCopyToClipboard(plainText);
  }
};

// --- ОСНОВНАЯ СТРАНИЦА ---
export function DatabasePage() {
  
  const { items: allItems, loading, loadProducts } = useProducts();
  const [columnFilters, setColumnFilters] = useState({});
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 500; 

  // Модалка
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null); 
  const [saving, setSaving] = useState(false);

  const { updateHeader } = useHeader();
  useTitle('База товаров');
  
  const hasActiveFilters = Object.values(columnFilters).some(
    filter => filter && filter.length > 0
  )

  // === 1. ФИЛЬТРАЦИЯ ДЛЯ ТАБЛИЦЫ ===
  const filteredItems = useMemo(() => {
    if (!hasActiveFilters) return allItems;

    return allItems.filter(item => {
      return Object.entries(columnFilters).every(([key, filterValue]) => {
        if (!filterValue || filterValue.length === 0) return true;

        if (key === 'certificates') {
          const matchCC = item.ccNumber && filterValue.includes(item.ccNumber.trim());
          const matchDC = item.dcNumber && filterValue.includes(item.dcNumber.trim());
          return matchCC || matchDC;
        }

        const itemValue = String(item[key] || '').trim();
        return filterValue.includes(itemValue);
      });
    });
  }, [allItems, columnFilters, hasActiveFilters]);

  // === 2. КАСКАДНЫЕ ДАННЫЕ ДЛЯ ВЫПАДАЮЩИХ СПИСКОВ (Быстрые) ===
  const filterDropdownData = useMemo(() => {
    const result = {};
    const filterKeys = [
      'tnvedCode', 'name', 'description31', 'trademark',
      'manufacturer', 'weightPerPiece', 'certificates'
    ];

    filterKeys.forEach(currentCol => {
      const hasOtherFilters = Object.entries(columnFilters).some(
        ([key, val]) => key !== currentCol && val && val.length > 0
      );

      // ШАГ 1: Просеиваем товары через фильтры ДРУГИХ колонок
      let baseData = allItems;
      if (hasOtherFilters) {
        baseData = allItems.filter(item => {
          return Object.entries(columnFilters).every(([key, filterValue]) => {
            if (key === currentCol) return true; // Игнорируем себя
            if (!filterValue || filterValue.length === 0) return true;

            if (key === 'certificates') {
              const matchCC = item.ccNumber && filterValue.includes(item.ccNumber.trim());
              const matchDC = item.dcNumber && filterValue.includes(item.dcNumber.trim());
              return matchCC || matchDC;
            }

            const itemValue = String(item[key] || '').trim();
            return filterValue.includes(itemValue);
          });
        });
      }

      // ШАГ 2: Собираем уникальные ЗНАЧЕНИЯ (строки) из отфильтрованной базы
      const uniqueSet = new Set();
      
      baseData.forEach(item => {
        if (currentCol === 'certificates') {
          if (item.ccNumber) uniqueSet.add(item.ccNumber.trim());
          if (item.dcNumber) uniqueSet.add(item.dcNumber.trim());
        } else {
          // Для обычных колонок
          const val = item[currentCol];
          if (val !== null && val !== undefined && val !== '') {
            uniqueSet.add(String(val).trim());
          }
        }
      });

      // Сортируем и сохраняем массив готовых строк
      result[currentCol] = Array.from(uniqueSet).sort();
    });

    return result;
  }, [allItems, columnFilters]);

  // 3. СБРОС СТРАНИЦЫ
  useEffect(() => {
    setPage(1);
  }, [columnFilters]);

  // 4. НАРЕЗКА ДАННЫХ
  const itemsToRender = useMemo(() => {
    const from = (page - 1) * PAGE_SIZE;
    const to = from + PAGE_SIZE;
    return filteredItems.slice(from, to);
  }, [page, filteredItems]);

  const totalPages = Math.ceil(filteredItems.length / PAGE_SIZE);

  // Оборачиваем в useCallback, чтобы избежать лишних перерисовок компонентов-фильтров
  const handleColumnFilter = useCallback((field, value) => {
    setColumnFilters(prev => {
      // Если пришел null (или пустой массив) — полностью удаляем этот ключ из стейта
      if (value === null || (Array.isArray(value) && value.length === 0)) {
        const next = { ...prev };
        delete next[field];
        return next;
      }
      
      // Иначе записываем новые выбранные значения
      return { ...prev, [field]: value };
    });
  }, []);

  // 5. ДЕЙСТВИЯ (CRUD)
  
  // Хендлер для импорта из Excel
  const handleImport = async (file) => {
    if (!file) return;
    try {
  
      await productApi.importExcel(file);
      notifications.show({ title: 'Успех', message: 'Импорт завершен', color: 'green' });
      
      loadProducts(true); 
    } catch { 
        notifications.show({ title: 'Ошибка', message: 'Не удалось импортировать', color: 'red' });
    }
  };

  // Хендлер для векторизации
  const handleVectorImport = async (file) => {
      if (!file) return;
      
      // Показываем лоадер (векторизация идет долго!)
      const id = notifications.show({ 
          title: 'Обработка...', 
          message: 'Генерация векторов через AI. Это может занять время.', 
          loading: true, 
          autoClose: false 
      });

      try {
        const res = await productApi.importVectors(file);
        
        notifications.update({ 
            id, 
            title: 'Готово!', 
            message: `Векторизовано записей: ${res.data.count}`, 
            color: 'green', 
            loading: false,
            autoClose: 5000
        });
        
      } catch { 
          notifications.update({ 
              id, 
              title: 'Ошибка', 
              message: 'Сбой при векторизации', 
              color: 'red', 
              loading: false,
              autoClose: 5000
          });
      }
  };

  // Сохранение
  const handleSave = async (values) => {
    setSaving(true);
    try {
      await productApi.save(values, editingItem?.id);
      setEditModalOpen(false);
      notifications.show({ title: 'Сохранено', message: 'Товар обновлен', color: 'green' });
      
      loadProducts(true);
    } catch { 
        notifications.show({ title: 'Ошибка', message: 'Сбой сохранения', color: 'red' });
    } finally {
      setSaving(false);
    }
  };

  // СОЗДАНИЕ новой записи
  const handleCreate = () => {
      setEditingItem(null); 
      setEditModalOpen(true);
  };

  // РЕДАКТИРОВАНИЕ записи
  const handleEdit = (item) => {
      setEditingItem(item);
      setEditModalOpen(true);
  };

  // УДАЛЕНИЕ записи
  const handleDelete = async (id) => {
    if(window.confirm('Удалить запись?')) {
      try {
          await productApi.delete(id);
          notifications.show({ title: 'Удалено', color: 'blue' });
          loadProducts(true);
      } catch {
          notifications.show({ title: 'Ошибка', message: 'Не удалось удалить', color: 'red' });
      }
    }
  };

  // КЛОНИРОВАНИЕ ЗАПИСИ
  const handleClone = (item) => {
      // Копия без служебных полей БД (id/createdAt/updatedAt назначит сервер)
      const rest = { ...item };
      delete rest.id;
      delete rest.createdAt;
      delete rest.updatedAt;
      setEditingItem(rest); 
      setEditModalOpen(true);
  };
  
  const { user } = useAuth();

  // ПРАВА ПОЛЬЗОВАТЕЛЯ
  const canImport = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const canAdd = canImport;
  const canEdit = canImport;
  const canDelete = canImport;
  const canClone = canImport;
  const canCopy = true; 

  // 4. ШАПКА
  useEffect(() => {
      updateHeader({
        // === ЛЕВАЯ ЧАСТЬ ===
        title: 'Справочник товаров',
        icon: <IconDatabase size={24} color="var(--mantine-color-blue-6)" />,
  
        // === СЛОТ ИНСТРУМЕНТОВ (По центру/слева от кнопок) ===
        // В MainLayout слот tools имеет visibleFrom="sm", так что на мобилках 
        // этот бейдж аккуратно спрячется и не сломает верстку.
        tools: (
          <Badge variant="light" size="lg" color="gray" radius="md">
            Всего: {filteredItems.length}
          </Badge>
        ),
  
        // === ПРАВАЯ ЧАСТЬ (Кнопки действий) ===
        actions: (
          <Group gap="sm" wrap="nowrap">
            
            {canImport && (
              <FileButton onChange={handleImport} accept=".xlsx">
                {(props) => (
                  <Button 
                    {...props} 
                    leftSection={<IconUpload size={16} />} 
                    variant="default"
                    // На мобилках можно убрать слово "товаров" для экономии места
                    px={{ base: 'xs', sm: 'md' }}
                  >
                    <Text span visibleFrom="sm">Импорт товаров</Text>
                    <Text span hiddenFrom="sm">Импорт</Text>
                  </Button>
                )}
              </FileButton>
            )}
  
            {canImport && (
              <FileButton onChange={handleVectorImport} accept=".xlsx">
                {(props) => (
                  <Button 
                    {...props} 
                    leftSection={<IconBrain size={16} />} 
                    variant="light" 
                    color="violet"
                  >
                    Векторизовать ТН ВЭД
                  </Button>
                )}
              </FileButton>
            )}
  
            {canAdd && (
              <Button 
                leftSection={<IconPlus size={16} />} 
                onClick={handleCreate} 
                variant="filled"
              >
                Добавить
              </Button>
            )}
          </Group>
        )
      });
  
      // Очистка при размонтировании
      return () => updateHeader(null);
  
      // eslint-disable-next-line react-hooks/exhaustive-deps -- обработчики импорта пересоздаются каждый рендер; иначе эффект зациклится
    }, [filteredItems.length, canAdd, canImport, updateHeader]);

  return (
    <Paper p="0" shadow="xs" radius="md" h="100%" display="flex" style={{ flexDirection: 'column', overflow: 'hidden' }}>
      <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ radius: "sm", blur: 2 }} />
       
      <style>{`
        .row-hover-actions .actions-group { opacity: 0; transition: opacity 0.2s; pointer-events: none; }
        .row-hover-actions:hover .actions-group { opacity: 1; pointer-events: auto; }
        /* Центрируем заголовки и добавляем фон */
        thead tr th { 
          background-color: #f8f9fa !important; 
          z-index: 2; 
          position: sticky; 
          top: 0; 
          text-align: center !important; 
        }
      `}</style>

      <Box style={{ flex: 1, overflow: 'auto' }}>
        {/* Добавлен withColumnBorders для вертикальных границ */}
        <Table striped highlightOnHover stickyHeader verticalSpacing="xs" withColumnBorders>
          
          {/* 🔥 ЖЕСТКАЯ ФИКСАЦИЯ ШИРИНЫ КОЛОНОК */}
          <colgroup>
            <col style={{ width: 140, minWidth: 140 }} /> {/* ТН ВЭД */}
            <col style={{ width: 250 }} /> {/* Название*/}
            <col /> {/* Описание растягивается */}
            <col style={{ width: 160 }} /> {/* ТМ + Маркировка */}
            <col style={{ width: 120 }} /> {/* Производитель */}
            <col style={{ width: 100 }} /> {/* Вес */}
            <col style={{ width: 100 }} /> {/* Сертификаты */}
            <col style={{ width: 140 }} /> {/* Действия */}
          </colgroup>

          <Table.Thead>
            <Table.Tr>
              <ExcelColumnFilter
                data={filterDropdownData.tnvedCode}
                fieldName="tnvedCode"
                currentFilter={columnFilters.tnvedCode}
                onFilter={handleColumnFilter}>Код ТН ВЭД / доп код
              </ExcelColumnFilter>
              <ExcelColumnFilter
                data={filterDropdownData.name} 
                fieldName="name"
                currentFilter={columnFilters.name}
                onFilter={handleColumnFilter}>Краткое наименование
              </ExcelColumnFilter>
              <ExcelColumnFilter
                data={filterDropdownData.description31}
                fieldName="description31"
                currentFilter={columnFilters.description31}
                onFilter={handleColumnFilter}>Описание (31 гр)
              </ExcelColumnFilter>
              <ExcelColumnFilter
                data={filterDropdownData.trademark}
                fieldName="trademark"
                currentFilter={columnFilters.trademark}
                onFilter={handleColumnFilter}>ТМ / Маркировка
              </ExcelColumnFilter>
              <ExcelColumnFilter
                data={filterDropdownData.manufacturer}
                fieldName="manufacturer"
                currentFilter={columnFilters.manufacturer}
                onFilter={handleColumnFilter}>Производитель
              </ExcelColumnFilter>
              <ExcelColumnFilter
                data={filterDropdownData.weightPerPiece}
                fieldName="weightPerPiece"
                currentFilter={columnFilters.weightPerPiece}
                onFilter={handleColumnFilter}>Вес шт (кг)
              </ExcelColumnFilter>
              <ExcelColumnFilter
                data={filterDropdownData.certificates}
                fieldName="certificates"
                currentFilter={columnFilters.certificates}
                onFilter={handleColumnFilter}>Сертификаты
              </ExcelColumnFilter>
              <Table.Th w={140} ta="center">Действия</Table.Th>
            </Table.Tr>
          </Table.Thead>
            
          <Table.Tbody>
            {itemsToRender.length > 0 ? (
              itemsToRender.map((item) => (
                <Table.Tr key={item.id} className="row-hover-actions">
                  
                  {/* 🔥 ТН ВЭД: Добавлено whiteSpace: nowrap */}
                  <Table.Td style={{ whiteSpace: 'nowrap' }}>
                    <Box style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
                      <Badge 
                        variant="outline" 
                        color="gray" 
                        size="lg" 
                        radius="sm"
                        styles={{
                          root: { textTransform: 'none' }, // Убираем капс
                          label: { 
                            fontFamily: 'monospace',
                            fontSize: 14,            
                            fontWeight: 700
                          }
                        }}
                      >
                        {item.tnvedCode}
                      </Badge>
                      <Text fz="xs" c="dimmed" lh={1.2} style={{ wordBreak: 'break-all' }}>
                        {item.additionalCode || ''}
                      </Text>
                    </Box>
                  </Table.Td>

                  <Table.Td fw={500} fz="0.9rem">{item.name || item.chineseName || '-'}</Table.Td>
                  
                  <Table.Td maw={300}>
                      <Text size="xs" lineClamp={2} title={item.description31}>{item.description31 || '-'}</Text>
                  </Table.Td>
                  
                  {/* 🔥 ОБЪЕДИНЕННАЯ ЯЧЕЙКА: ТМ (сверху) + Маркировка (снизу) */}
                  <Table.Td>
                    <Box style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {/* Верхний этаж: Торговая марка (Жирным) */}
                      <Text fz="xs" fw={700} lh={1.2}>
                        {item.trademark || '-'}
                      </Text>
                      {/* Нижний этаж: Маркировка (Мелким серым) */}
                      <Text fz="xs" c="dimmed" lh={1.2} style={{ wordBreak: 'break-all' }}>
                        {item.marking || ''}
                      </Text>
                    </Box>
                  </Table.Td>

                  <Table.Td fz="xs">{item.manufacturer}</Table.Td>
                  <Table.Td fz="xs">{item.weightPerPiece ? parseFloat(item.weightPerPiece).toFixed(3) : '-'}</Table.Td>
                      
                  <Table.Td>
                    <Group gap={4}>
                      <CertificateBadge type="CC" number={item.ccNumber} dateFrom={item.ccDateFrom} dateTo={item.ccDateTo} />
                      <CertificateBadge type="DC" number={item.dcNumber} dateFrom={item.dcDateFrom} dateTo={item.dcDateTo} />
                    </Group>
                  </Table.Td>

                  <Table.Td>
                    {/* Кнопки действий (без изменений) */}
                    <Group gap={2} className="actions-group" justify="center" wrap="nowrap">
                      {canCopy && (
                        <Tooltip label="Копировать в буфер" withArrow>
                          <ActionIcon variant="subtle" color="gray" onClick={() => handleCopy(item)}>
                            <IconCopy size={16} />
                          </ActionIcon>
                        </Tooltip>
                      )}
                      {canClone && (
                        <Tooltip label="Клонировать" withArrow>
                          <ActionIcon variant="subtle" color="green" onClick={() => handleClone(item)}>
                            <IconFiles size={16} />
                          </ActionIcon>
                        </Tooltip>
                      )}
                      {canEdit && (
                        <Tooltip label="Редактировать" withArrow>
                          <ActionIcon variant="subtle" color="blue" onClick={() => handleEdit(item)}>
                            <IconPencil size={16} />
                          </ActionIcon>
                        </Tooltip>
                      )}
                      {canDelete && (
                        <Tooltip label="Удалить" color="red" withArrow>
                          <ActionIcon variant="subtle" color="red" onClick={() => handleDelete(item.id)}>
                            <IconTrash size={16} />
                          </ActionIcon>
                        </Tooltip>
                      )}
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ))
            ) : (
              <Table.Tr>
                <Table.Td colSpan={8} align="center" py="xl">
                  <Text c="dimmed">Ничего не найдено</Text>
                </Table.Td>
             </Table.Tr>
            )}
          </Table.Tbody>
        </Table>
      </Box>
      
      {totalPages > 1 && (
        <Box p="md" style={{ borderTop: '1px solid #dee2e6' }}>
          <Group justify="center">
            <Pagination total={totalPages} value={page} onChange={setPage} />
          </Group>
        </Box>
      )}

      <ProductFormModal 
        opened={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        onSubmit={handleSave}
        initialValues={editingItem}
        loading={saving}
      />
    </Paper>
  );
}