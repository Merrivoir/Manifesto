
import { Stepper, Group, rem } from '@mantine/core';
import { 
  IconFileUpload, 
  IconTableAlias, 
  IconBoxSeam, 
  IconDatabaseImport 
} from '@tabler/icons-react';

export function ImportSteps({ active }) {
  // active: 0, 1, 2 или 3
  
  return (
    <Group w="100%" justify="center">
        <Stepper 
            active={active} 
            size="xs" 
            allowNextStepsSelect={false} 
            iconSize={28} // Чуть поменьше для шапки
            styles={{
                root: { width: '600px', maxWidth: '100%' }, // Ограничиваем ширину, чтобы было красиво
                separator: { marginLeft: 5, marginRight: 5 },
                content: { paddingTop: 0 } // Убираем отступ текста
            }}
        >
        <Stepper.Step label="Файл" icon={<IconFileUpload style={{ width: rem(16), height: rem(16) }} />} />
        <Stepper.Step label="Маппинг" icon={<IconTableAlias style={{ width: rem(16), height: rem(16) }} />} />
        <Stepper.Step label="Проверка" icon={<IconBoxSeam style={{ width: rem(16), height: rem(16) }} />} />
        <Stepper.Step label="Финиш" icon={<IconDatabaseImport style={{ width: rem(16), height: rem(16) }} />} />
        </Stepper>
    </Group>
  );
}