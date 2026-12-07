import { useState, useMemo } from 'react';
import { Table, Group, Popover, ActionIcon, TextInput, Divider, Box, Checkbox, ScrollArea, Stack, Button, Text } from '@mantine/core';
import { IconFilter, IconSearch, IconX } from '@tabler/icons-react';

export const ExcelColumnFilter = ({ data = [], fieldName, onFilter, currentFilter, children, inTable = true }) => {
  const [opened, setOpened] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(currentFilter || []);
  
  // 1. ИЗВЛЕКАЕМ УНИКАЛЬНЫЕ ЗНАЧЕНИЯ (УНИВЕРСАЛЬНАЯ ЛОГИКА)
  const uniqueOptions = useMemo(() => {
    const values = new Set();
    
    if (!Array.isArray(data)) return [];

    data.forEach(item => {
      // Сценарий А: Передали уже готовый массив строк (для сертификатов, дат, объединенных юзеров)
      if (typeof item === 'string' || typeof item === 'number') {
        values.add(String(item).trim());
      } 
      // Сценарий Б: Передали массив объектов, и нужно вытащить поле fieldName
      else if (item && typeof item === 'object' && fieldName) {
        const val = item[fieldName];
        if (val !== null && val !== undefined && val !== '') {
          values.add(String(val).trim());
        }
      }
    });
    return Array.from(values).sort();
  }, [data, fieldName]);

  // 2. ФИЛЬТРАЦИЯ СПИСКА ПО ПОИСКУ
  const visibleOptions = useMemo(() => {
    if (!search) return uniqueOptions;
    const lowerSearch = search.toLowerCase();
    return uniqueOptions.filter(opt => opt.toLowerCase().includes(lowerSearch));
  }, [uniqueOptions, search]);

  // 3. СИНХРОНИЗАЦИЯ
  // Удаляем useEffect и пишем это:
  const handleOpenChange = (nextOpened) => {
    setOpened(nextOpened);
    
    // Как только окно собирается открыться, мы сразу подготавливаем для него данные
    if (nextOpened) {
      setSelected(currentFilter || []);
      setSearch('');
    }
  };

  // ЛОГИКА ВЫДЕЛЕНИЯ
  const isAllSelected = visibleOptions.length > 0 && visibleOptions.every(opt => selected.includes(opt));
  const isIndeterminate = visibleOptions.some(opt => selected.includes(opt)) && !isAllSelected;

  const handleSelectAll = () => {
    if (isAllSelected) {
      const newSelected = selected.filter(s => !visibleOptions.includes(s));
      setSelected(newSelected);
    } else {
      // Добавляем к уже выбранным только те, что сейчас видны в поиске (как в CertificateExcelFilter)
      const newSelected = new Set([...selected, ...visibleOptions]);
      setSelected(Array.from(newSelected));
    }
  };

  const handleApply = () => { onFilter(fieldName, selected.length > 0 ? selected : null); setOpened(false); };
  const handleClear = () => { setSelected([]); onFilter(fieldName, null); setSearch(''); setOpened(false); };

  const renderedOptions = visibleOptions.slice(0, 100); 
  const hasMore = visibleOptions.length > 100;
  const isActive = currentFilter && currentFilter.length > 0;
  const Wrapper = inTable ? Table.Th : Box;

  return (
    <Wrapper>
      <Group justify="space-between" align="center" gap={4} wrap="nowrap" w="100%">
        <span style={{ fontWeight: isActive ? 700 : 600 }}>{children}</span>
        <Popover opened={opened} onChange={handleOpenChange} width={300} position="bottom-end" withArrow shadow="xl" trapFocus>
          <Popover.Target>
            <ActionIcon variant={isActive ? "filled" : "transparent"} color={isActive ? "blue" : "gray"} size="sm" onClick={() => handleOpenChange(!opened)}>
              <IconFilter size={14} />
            </ActionIcon>
          </Popover.Target>
          <Popover.Dropdown p="xs">
            <TextInput placeholder="Поиск..." size="xs" value={search} onChange={(e) => setSearch(e.currentTarget.value)} mb="xs" leftSection={<IconSearch size={12} />} rightSection={search ? <ActionIcon size="xs" variant="transparent" onClick={() => setSearch('')}><IconX size={10}/></ActionIcon> : null} />
            <Divider my={5} />
            {search && visibleOptions.length > 0 && (
              <Box mb="xs" mt={4} p="xs" style={{ backgroundColor: 'var(--mantine-color-gray-0)', borderRadius: '4px' }}>
                <Checkbox label={<Text size="xs" fw={600} c="blue">Выбрать все найденные ({visibleOptions.length})</Text>} checked={isAllSelected} indeterminate={isIndeterminate} onChange={handleSelectAll} size="xs" />
              </Box>
            )}
            <ScrollArea.Autosize mah={220} type="always" offsetScrollbars>
              {visibleOptions.length > 0 ? (
                <Checkbox.Group value={selected} onChange={setSelected}>
                  <Stack gap={6}>
                    {renderedOptions.map(opt => (
                      <Checkbox key={opt} value={opt} label={<Text size="xs" style={{ wordBreak: 'break-word', lineHeight: 1.2 }}>{opt}</Text>} size="xs" styles={{ body: { alignItems: 'flex-start' }, label: { paddingLeft: 8 } }} />
                    ))}
                    {hasMore && <Text size="xs" c="dimmed" ta="center">...и еще {visibleOptions.length - 100}</Text>}
                  </Stack>
                </Checkbox.Group>
              ) : (
                <Text size="xs" c="dimmed" ta="center" py="xs">Нет вариантов</Text>
              )}
            </ScrollArea.Autosize>
            <Divider my={5} />
            <Group grow gap="xs">
              <Button size="xs" variant="default" onClick={handleClear} disabled={selected.length === 0}>Сброс</Button>
              <Button size="xs" onClick={handleApply}>Применить</Button>
            </Group>
          </Popover.Dropdown>
        </Popover>
      </Group>
    </Wrapper>
  );
};