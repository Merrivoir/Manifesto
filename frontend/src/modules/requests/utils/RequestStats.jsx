// src/modules/requests/components/RequestStats.jsx
import { useMemo } from 'react';
import { Group, Paper, Text, Stack, Divider, Tooltip, ThemeIcon } from '@mantine/core';
import { IconScale, IconBoxModel2, IconCheckbox, IconPackages } from '@tabler/icons-react';

  // Обновленный компонент: добавлены unit (ед. изм.) и isInteger (убираем нули после запятой)
  const StatItem = ({ label, value, color, icon: Icon, tooltip, unit = 'кг', isInteger = false }) => (
    <Tooltip label={tooltip} disabled={!tooltip} withArrow>
      <Group gap={8} wrap="nowrap">
        {Icon && (
          <ThemeIcon variant="light" color={color} size="md" radius="md">
            <Icon size={16} />
          </ThemeIcon>
        )}
        <Stack gap={0}>
          <Text size="10px" c="dimmed" tt="uppercase" fw={700} style={{ lineHeight: 1.2 }}>
            {label}
          </Text>
          <Text size="sm" fw={700} c={color || 'dark'} style={{ lineHeight: 1.2 }}>
            {isInteger ? Math.round(value) : value.toFixed(2)} <span style={{ fontSize: '10px', color: '#868e96' }}>{unit}</span>
          </Text>
        </Stack>
      </Group>
    </Tooltip>
  );


export const RequestStats = ({ items }) => {
  const stats = useMemo(() => {
    return items.reduce((acc, item) => {
      const w = parseFloat(item.weight) || 0;
      const s = parseInt(item.seats, 10) || 0; // Парсим количество мест
      
      // 1. Общий вес (Брутто) и Места - считаем абсолютно всё для контроля
      acc.total += w;
      acc.totalSeats += s; // Добавляем места

      // === ПРИОРИТЕТ 1: СБОРНЫЕ ГРУЗЫ (Считаем вне зависимости от статуса) ===
      
      // А. Уже разделенные (в группе)
      if (item.groupId) {
        acc.divided += w;
        acc.activeTotal += w; // Это часть рабочей массы
        return acc;
      }

      // Б. Помеченные как сборные (но еще не разделенные)
      if (item.isCombined) {
        acc.marked += w;
        acc.activeTotal += w; 
        return acc;
      }

      // === ПРИОРИТЕТ 2: ОДИНОЧНЫЕ ТОВАРЫ ===
      
      // В. Неактивные одиночные
      if (item.status === 'INACTIVE') {
        acc.inactive += w;
        return acc;
      }

      // Г. Активные одиночные
      acc.activeSingle += w;
      acc.activeTotal += w;

      return acc;
    }, { 
        total: 0,       
        totalSeats: 0,  // Новое поле для мест
        activeTotal: 0, 
        inactive: 0,    
        divided: 0,     
        marked: 0,      
        activeSingle: 0 
    });
  }, [items]);

  return (
    <Paper withBorder p={6} px="md" radius="md" bg="white">
      <Group gap="lg">
        
        {/* Блок 1: Общее состояние */}
        <StatItem 
            label="Всего (Брутто)" 
            value={stats.total} 
            color="gray" 
            icon={IconScale}
        />

        <Divider orientation="vertical" />

        <StatItem 
            label="Активные" 
            value={stats.activeTotal} 
            color="blue" 
            tooltip={`Скрыто (неактивных): ${stats.inactive.toFixed(2)} кг`}
        />

        <Divider orientation="vertical" />

        {/* Блок 2: Сборные грузы */}
        <Group gap="md">
            <StatItem 
                label="Сборные (разделены)" 
                value={stats.divided} 
                color="teal" 
                icon={IconBoxModel2}
                tooltip="Позиции, которые уже разделены на части (имеют группу)"
            />
            
            <StatItem 
                label="Сборные (не разделены)" 
                value={stats.marked} 
                color={stats.marked > 0 ? 'orange' : 'gray'} 
                icon={IconCheckbox}
                tooltip="Позиции помечены галочкой, но еще не разделены"
            />
        </Group>

        <Divider orientation="vertical" />

        {/* Блок 3: Места (Новый) */}
        <StatItem 
            label="Кол-во мест" 
            value={stats.totalSeats} 
            color="indigo" 
            icon={IconPackages}
            unit="шт"
            isInteger={true}
        />

      </Group>
    </Paper>
  );
};