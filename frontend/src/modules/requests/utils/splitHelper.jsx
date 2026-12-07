import { useState } from 'react';
import { Popover, Tooltip, ActionIcon, NumberInput, Group } from '@mantine/core';
import { IconScissors, IconCheck } from '@tabler/icons-react';// Вспомогательный компонент для ножниц

export const SplitButton = ({ itemId, onSplit }) => {
  const [opened, setOpened] = useState(false);
  const [count, setCount] = useState(1); // Сколько ДОБАВИТЬ позиций (детей)

  const handleSubmit = () => {
    onSplit(itemId, { childCount: count });
    setOpened(false);
    setCount(1); // Сброс
  };

  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      withArrow
      position="bottom"
      trapFocus
    >
      <Popover.Target>
        <Tooltip label="Разделить строку">
          <ActionIcon
            color="orange"
            variant={opened ? "filled" : "light"}
            size="sm"
            onClick={() => setOpened((o) => !o)}
          >
            <IconScissors size={16} />
          </ActionIcon>
        </Tooltip>
      </Popover.Target>

      <Popover.Dropdown p="xs">
        <Group gap="xs">
          <NumberInput
            size="xs"
            w={120}
            min={1}
            max={50}
            label="Сколько добавить?"
            description="Число новых строк"
            value={count}
            onChange={(val) => setCount(Number(val))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSubmit();
            } } />
          <ActionIcon
            variant="filled"
            color="green"
            size="lg"
            mt={18} // отступ под лейбл
            onClick={handleSubmit}
            title="Применить"
          >
            <IconCheck size={18} />
          </ActionIcon>
        </Group>
      </Popover.Dropdown>
    </Popover>
  );
}