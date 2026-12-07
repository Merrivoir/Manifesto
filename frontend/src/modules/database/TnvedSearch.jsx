import { useState, useEffect } from 'react';
import { 
  Text, Badge, Group, Stack, 
  Textarea, Card, ThemeIcon, ScrollArea, ActionIcon, Tooltip
} from '@mantine/core';
import { IconSearch, IconBook, IconHistory, IconCheck } from '@tabler/icons-react';
import { productApi } from './api';
import { notifications } from '@mantine/notifications';

/**
 * @param {Function} onSelect - коллбек при выборе кода (item) => void
 * @param {string} initialQuery - начальный текст для поиска (опционально)
 * @param {number} maxHeight - максимальная высота списка результатов (для скролла)
 */
const TnvedSearch = ({ onSelect, initialQuery = '', maxHeight = 500 }) => {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);

  // Если передали начальный запрос — ищем сразу при монтировании
  useEffect(() => {
    if (initialQuery) {
        handleSearch(initialQuery);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- handleSearch пересоздаётся каждый рендер; иначе эффект зациклится
  }, [initialQuery]);

  const handleSearch = async (text = query) => {
    if (!text.trim()) return;
    setLoading(true);
    try {
      const res = await productApi.search(text);
      setResults(res.data);
    } catch {
      notifications.show({ 
        title: 'Ошибка', 
        message: 'Не удалось выполнить поиск', 
        color: 'red' 
      });
    } finally {
      setLoading(false);
    }
  };

  const getScoreColor = (score) => {
    if (score > 0.88) return 'green';
    if (score > 0.78) return 'yellow';
    return 'gray';
  };

  return (
    <Stack gap="md">
      {/* 1. Поле ввода */}
      <Stack gap="xs">
        <Textarea
          placeholder="Опишите товар (напр: 'Винты стальные оцинкованные')"
          minRows={2}
          autosize
          maxRows={4}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSearch();
            }
          }}
          rightSection={
            <ActionIcon 
              variant="filled" color="violet" 
              size="lg" loading={loading} 
              onClick={() => handleSearch()}
            >
              <IconSearch size={18} />
            </ActionIcon>
          }
        />
        <Text size="xs" c="dimmed">
          Чем подробнее описание, тем точнее результат.
        </Text>
      </Stack>

      {/* 2. Результаты со скроллом */}
      {results.length > 0 && (
        <ScrollArea.Autosize mah={maxHeight} type="auto" offsetScrollbars>
          <Stack gap="sm">
            {results.map((item) => {
               const percent = Math.round(item.similarity * 100);
               const isHistory = item.source === 'HISTORY';

               return (
                 <Card key={item.id} shadow="sm" padding="sm" radius="md" withBorder>
                   <Group justify="space-between" align="flex-start" wrap="nowrap">
                     
                     {/* Левая часть: Иконка и контент */}
                     <Group align="flex-start" wrap="nowrap" style={{ flex: 1 }}>
                       <ThemeIcon 
                          variant="light" 
                          color={isHistory ? 'blue' : 'gray'} 
                          size="lg"
                          mt={4}
                       >
                          {isHistory ? <IconHistory size={20}/> : <IconBook size={20}/>}
                       </ThemeIcon>
                       
                       <div style={{ flex: 1 }}>
                         <Group gap="xs" mb={4}>
                            <Text fw={700} c="blue">{item.code}</Text>
                            <Badge size="xs" variant="dot" color={isHistory ? 'blue' : 'gray'}>
                                {isHistory ? 'История' : 'ТН ВЭД'}
                            </Badge>
                            <Badge size="xs" color={getScoreColor(item.similarity)} variant="outline">
                                {percent}%
                            </Badge>
                         </Group>
                         
                         <Text size="sm" lh={1.4}>
                           {item.description}
                         </Text>
                       </div>
                     </Group>

                     {/* Правая часть: Кнопка выбора (если передан onSelect) */}
                     {onSelect && (
                         <Tooltip label="Выбрать этот код">
                             <ActionIcon 
                                variant="light" color="green" size="xl"
                                onClick={() => onSelect(item)}
                             >
                                <IconCheck size={24} />
                             </ActionIcon>
                         </Tooltip>
                     )}
                   </Group>
                 </Card>
               );
            })}
          </Stack>
        </ScrollArea.Autosize>
      )}

      {!loading && results.length === 0 && query && (
        <Text c="dimmed" size="sm" ta="center" py="xl">
            Ничего не найдено. Попробуйте перефразировать.
        </Text>
      )}
    </Stack>
  );
};

export default TnvedSearch;