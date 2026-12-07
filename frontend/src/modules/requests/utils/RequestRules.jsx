// src/modules/requests/components/RequestRules.jsx

import { Popover, ActionIcon, Stack, NumberInput, Text, Button, Divider } from '@mantine/core';
import { IconFilter, IconEyeOff } from '@tabler/icons-react';

export const RequestRules = ({ rules, onChange, onApply, loading }) => {
  return (
    <Popover width={320} position="bottom-end" withArrow shadow="md" trapFocus>
      <Popover.Target>
        <ActionIcon variant="light" color="gray" size="lg" loading={loading}>
          <IconFilter size={20} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="sm">
          <Text size="sm" fw={700}>Настройки фильтрации</Text>
          
          <NumberInput
            label="Порог общего веса"
            description="Считать 'Тяжелым' если вес больше (кг)"
            value={rules.heavyTotal}
            onChange={(v) => onChange('heavyTotal', v)}
            min={0}
            size="xs"
          />
          
          <NumberInput
            label="Порог веса единицы"
            description="Считать 'Крупным' если вес 1 шт больше"
            value={rules.heavyUnit}
            onChange={(v) => onChange('heavyUnit', v)}
            min={0}
            size="xs"
          />

          <Divider my={4} />

          <Button 
            color="red" 
            variant="light" 
            size="xs" 
            leftSection={<IconEyeOff size={16} />}
            onClick={onApply}
            loading={loading}
          >
            Применить правила
          </Button>
          <Text size="xs" c="dimmed" lh={1.2}>
            Позиции, не подходящие под правила, будут скрыты. Скрытые позиции, подходящие под правила — восстановлены. Сборные грузы всегда активны.
          </Text>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
};