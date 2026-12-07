import { useState, useMemo } from 'react';
import { 
  Modal, TextInput, Table, Button, Group, Text, Badge, ScrollArea, 
  Loader, Grid, Stack, Tooltip, Paper
} from '@mantine/core';
import { IconSearch, IconCertificate, IconFileCheck, IconX } from '@tabler/icons-react';
import { useDebouncedValue } from '@mantine/hooks';

// ИМПОРТИРУЕМ ХУК
import { useProducts } from './ProductsContext'; // Проверьте путь

// Мини-компонент для отображения документа (локальный)
const MiniDocBadge = ({ type, number }) => {
  if (!number) return null;
  const color = type === 'CC' ? 'green' : 'blue';
  return (
    <Tooltip label={number} withArrow>
      <Badge 
        size="xs" variant="light" color={color} 
        leftSection={type === 'CC' ? <IconCertificate size={10}/> : <IconFileCheck size={10}/>}
      >
        {type}
      </Badge>
    </Tooltip>
  )
}

export const ProductSelectorModal = ({ opened, onClose, onSelect, initialFilters = {} }) => {
  const { items: allProducts, loading: globalLoading } = useProducts();
  
  // --- STATE ФИЛЬТРОВ ---
  const [filters, setFilters] = useState({
    code: initialFilters?.code || '', // Сюда сразу попадет переданное значение поиска
    name: initialFilters?.name || '',
    desc: initialFilters?.desc || ''
  });

  // Дебаунс для оптимизации (чтобы не фризило при вводе)
  const [debouncedFilters] = useDebouncedValue(filters, 300);

  // Хендлер изменения фильтров
  const handleFilterChange = (field, value) => {
    setFilters(prev => ({ ...prev, [field]: value }));
  };

  // Сброс фильтров
  const clearFilters = () => setFilters({ code: '', name: '', desc: '' });

  // === 🔥 ФИЛЬТРАЦИЯ НА ЛЕТУ ===
  const filteredProducts = useMemo(() => {
    // 1. Добавлено поле updatedAt в проверку на пустоту
    const isFilterEmpty = !debouncedFilters.code && !debouncedFilters.name && !debouncedFilters.desc && !debouncedFilters.updatedAt;
    
    let result = allProducts;

    if (!isFilterEmpty) {
      // Для безопасности используем optional chaining
      const nameQ = debouncedFilters.name?.toLowerCase() || '';
      const descQ = debouncedFilters.desc?.toLowerCase() || '';
      const dateQ = debouncedFilters.updatedAt?.trim() || ''; // Получаем строку даты
      
      // --- МАГИЯ ТН ВЭД: Подготовка ---
      const codeRaw = (debouncedFilters.code || '').trim();
      
      // Проверяем, есть ли в запросе спецсимволы регулярных выражений
      const isCodeRegex = /[\\^$.*+?()[\]{}|]/.test(codeRaw);
      let codeRegex = null;
      
      if (isCodeRegex) {
        try {
          // Компилируем 1 раз до цикла! Флаг 'i' для игнорирования регистра
          codeRegex = new RegExp(codeRaw, 'i'); 
        } catch (e) {
          console.error("Ошибка компиляции регулярного выражения для кода ТН ВЭД:", e);
        }
      }
      
      // Чистый запрос без пробелов для обычного поиска
      const cleanCodeQuery = codeRaw.replace(/\s+/g, '').toLowerCase();

      // --- ЦИКЛ ФИЛЬТРАЦИИ ---
      result = result.filter(p => {
        
        // 1. Фильтр кода ТН ВЭД
        let matchCode = true;
        if (codeRaw) {
          if (!p.tnvedCode) {
            matchCode = false; 
          } else {
            const cleanTarget = p.tnvedCode.replace(/\s+/g, '').toLowerCase();
            
            if (codeRegex) {
              matchCode = codeRegex.test(p.tnvedCode) || codeRegex.test(cleanTarget);
            } else {
              matchCode = cleanTarget.startsWith(cleanCodeQuery);
            }
          }
        }
            
        // 2. Фильтр Названия
        const matchName = !nameQ || (
          (p.name && p.name.toLowerCase().includes(nameQ)) || 
          (p.chineseName && p.chineseName.toLowerCase().includes(nameQ))
        );

        // 3. Фильтр Описания
        const matchDesc = !descQ || (p.description31 && p.description31.toLowerCase().includes(descQ));

        // 4. Фильтр Даты обновления (ищет совпадение подстроки, например "2026-05-24")
        const matchDate = !dateQ || (p.updatedAt && p.updatedAt.includes(dateQ));

        // Объединяем все условия
        return matchCode && matchName && matchDesc && matchDate;
      });
    }

    return result.slice(0, 50); // Лимит рендера
  }, [allProducts, debouncedFilters]);


  return (
    <Modal 
      opened={opened} 
      onClose={onClose} 
      title="Подбор товара из Базы Знаний" 
      size="96%" // 🔥 Делаем широким
      padding="md"
    >
      
      {/* --- ПАНЕЛЬ ФИЛЬТРОВ --- */}
    <Paper mb="md" p="xs" bg="gray.0" radius="md">
      <Grid align="end">
        <Grid.Col span={2}>
          <TextInput 
            label="Код ТН ВЭД" placeholder="Например: 8471" size="xs"
            value={filters.code}
            onChange={(e) => handleFilterChange('code', e.currentTarget.value)}
          />
        </Grid.Col>
        <Grid.Col span={4}>
          <TextInput 
            label="Название (Краткое/Полное)" placeholder="Поиск по наименованию..." size="xs"
            value={filters.name}
            onChange={(e) => handleFilterChange('name', e.currentTarget.value)}
            leftSection={<IconSearch size={14}/>}
            data-autofocus // Фокус сюда при открытии
          />
        </Grid.Col>
        <Grid.Col span={4}>
          <TextInput 
            label="Описание (31 гр)" placeholder="Поиск по описанию..." size="xs"
            value={filters.desc}
            onChange={(e) => handleFilterChange('desc', e.currentTarget.value)}
          />
        </Grid.Col>
        <Grid.Col span={2}>
          <Button 
            fullWidth variant="light" color="gray" size="xs" 
            onClick={clearFilters} disabled={!filters.code && !filters.name && !filters.desc}
            leftSection={<IconX size={14}/>}
          >
            Сброс
          </Button>
        </Grid.Col>
      </Grid>
    </Paper>

    {/* --- ТАБЛИЦА --- */}
    <ScrollArea h="60vh" type="auto" offsetScrollbars>
      <Table highlightOnHover stickyHeader verticalSpacing="xs">
        <Table.Thead>
          <Table.Tr>
            <Table.Th w={100}>Код</Table.Th>
            <Table.Th w={150}>Наименование</Table.Th>
            <Table.Th w={300}>Описание (31 гр)</Table.Th>
            <Table.Th w={200}>Инфо</Table.Th>
            <Table.Th w={120}>Документы</Table.Th>
            <Table.Th w={80}></Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          
        {globalLoading && allProducts.length === 0 ? (
          <Table.Tr><Table.Td colSpan={6} align="center" py="xl"><Loader size="md" /></Table.Td></Table.Tr>
        ) : filteredProducts.length === 0 ? (
          <Table.Tr><Table.Td colSpan={6} align="center" py="xl" c="dimmed">Ничего не найдено</Table.Td></Table.Tr>
        ) : (
          filteredProducts.map((p) => (
            <Table.Tr key={p.id}>
              {/* 1. КОД */}
              <Table.Td>
                <Badge variant="light" size="sm" radius="sm" color="blue">
                  {p.tnvedCode}
                </Badge>
              </Table.Td>

                  {/* 2. НАИМЕНОВАНИЕ */}
                  <Table.Td>
                    <Stack gap={2}>
                        <Text size="sm" fw={600} lh={1.2}>{p.name}</Text>
                        {p.chineseName && <Text size="xs" c="dimmed">{p.chineseName}</Text>}
                    </Stack>
                  </Table.Td>

                  {/* 3. ОПИСАНИЕ 31 */}
                  <Table.Td>
                      <Tooltip label={p.description31} multiline w={300} openDelay={500}>
                        <Text size="xs" lineClamp={3} style={{ cursor: 'help' }}>
                            {p.description31 || '-'}
                        </Text>
                      </Tooltip>
                  </Table.Td>

                  {/* 4. ИНФО (Производитель, ТМ, Маркировка) */}
                  <Table.Td>
                    <Stack gap={6}> {/* Слегка увеличили отступ между строками для "воздуха" */}
                          
                      {p.manufacturer && (
                        <Group gap={8} wrap="nowrap" align="center">
                          {/* w={85} дает ровную колонку, flexShrink: 0 защищает от сплющивания */}
                          <Text size="10px" c="dimmed" w={85} style={{ flexShrink: 0 }}>Производитель:</Text>
                          <Text size="xs" fw={500} lineClamp={1} title={p.manufacturer}>
                            {p.manufacturer}
                          </Text>
                        </Group>
                      )}
                          
                      {p.trademark && (
                        <Group gap={8} wrap="nowrap" align="center">
                          <Text size="10px" c="dimmed" w={85} style={{ flexShrink: 0 }}>ТМ:</Text>
                          <Text size="xs" lineClamp={1} title={p.trademark}>
                            {p.trademark}
                          </Text>
                        </Group>
                      )}
                         
                      {p.marking && (
                        <Group gap={8} wrap="nowrap" align="center">
                          <Text size="10px" c="dimmed" w={85} style={{ flexShrink: 0 }}>Маркировка:</Text>
                          <Text size="xs" lineClamp={1} title={p.marking}>
                            {p.marking}
                          </Text>
                        </Group>
                      )}
                          
                    </Stack>
                  </Table.Td>

                  {/* 5. ДОКУМЕНТЫ */}
                  <Table.Td>
                      <Group gap={4}>
                          <MiniDocBadge type="CC" number={p.ccNumber} />
                          <MiniDocBadge type="DC" number={p.dcNumber} />
                          {!p.ccNumber && !p.dcNumber && <Text size="xs" c="dimmed">-</Text>}
                      </Group>
                  </Table.Td>

                  {/* 6. КНОПКА ВЫБОРА */}
                  <Table.Td>
                    <Button size="xs" color="green" variant="light" onClick={() => onSelect(p)}>
                        Выбрать
                    </Button>
                  </Table.Td>
                </Table.Tr>
              ))
            )}
          </Table.Tbody>
        </Table>
      </ScrollArea>
      
      <Group justify="space-between" mt="md">
         <Text size="xs" c="dimmed">
             Показано {filteredProducts.length} из {allProducts.length} (фильтр работает локально)
         </Text>
         <Button variant="default" onClick={onClose}>Закрыть</Button>
      </Group>
    </Modal>
  );
};