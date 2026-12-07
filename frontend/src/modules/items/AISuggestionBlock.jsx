
import { Paper, Box, Group, ThemeIcon, Text, Badge, Accordion, Alert, Divider, Button } from '@mantine/core';
import { IconEye, IconLanguage, IconSparkles, IconBulb, IconDatabase, IconCheck } from '@tabler/icons-react';

export const AISuggestionBlock = ({ response, onUseCode, onFindInDb }) => {
  if (!response || !response.suggestions || response.suggestions.length === 0) return null;

  const suggestion = response.suggestions[0];
  const analysis = response.analysis;

  return (
    <Paper withBorder radius="md" mt="md" overflow="hidden">
      {/* 1. ШАПКА АНАЛИЗА */}
      <Box bg="gray.0" p="xs">
        <Group gap="xl">
          <Group gap="xs">
            <ThemeIcon variant="light" color="blue" size="sm"><IconEye size={12}/></ThemeIcon>
            <Text size="xs" c="dimmed">Визуально: <b>{analysis.visual_type}</b></Text>
          </Group>
          <Group gap="xs">
            <ThemeIcon variant="light" color="orange" size="sm"><IconLanguage size={12}/></ThemeIcon>
            <Text size="xs" c="dimmed">Перевод: <b>{analysis.chinese_translation}</b></Text>
          </Group>
        </Group>
      </Box>

      {/* 2. ОСНОВНОЕ ПРЕДЛОЖЕНИЕ */}
      <Box p="md">
        <Group justify="space-between" align="flex-start" mb="sm">
            <div>
                <Group gap="xs" align="center">
                     <IconSparkles size={18} color="var(--mantine-color-violet-6)" style={{ marginTop: -2 }} />
                     <Text fw={700} c="violet">ИИ предлагает код:</Text>
                </Group>
                <Text size="xs" c="dimmed" mt={2}>Уверенность: {(suggestion.confidence * 100).toFixed(0)}%</Text>
            </div>
            <Badge size="xl" variant="gradient" gradient={{ from: 'violet', to: 'blue' }}>
                {suggestion.code}
            </Badge>
        </Group>

        <Paper withBorder p="xs" radius="sm" bg="gray.0" mb="sm">
            <Text size="xs" fw={700} c="dimmed" mb={4}>РЕКОМЕНДУЕМОЕ ОПИСАНИЕ (ГР. 31):</Text>
            <Text size="sm" lh={1.4}>{suggestion.box_31}</Text>
        </Paper>
        
        <Accordion variant="separated" radius="md" chevronPosition="left">
          <Accordion.Item value="reasoning" style={{ border: 'none' }}>
            <Accordion.Control style={{ padding: '0', minHeight: 30 }} icon={<IconBulb size={16} color="orange"/>}>
               <Text size="xs" c="dimmed">Почему этот код? (Обоснование)</Text>
            </Accordion.Control>
            <Accordion.Panel>
              <Text size="xs" c="dimmed" fs="italic">{suggestion.reasoning}</Text>
              {suggestion.missing_info && (
                 <Alert color="yellow" variant="light" mt="xs" py="xs" title="Чего не хватает?">
                    <Text size="xs">{suggestion.missing_info}</Text>
                 </Alert>
              )}
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion>

        <Divider my="sm" />

        {/* 3. КНОПКИ ДЕЙСТВИЯ */}
        <Group grow>
            <Button 
                variant="light" color="blue" leftSection={<IconDatabase size={16}/>}
                onClick={() => onFindInDb(suggestion)} 
            >
                Найти похожие в базе
            </Button>
            <Button 
                variant="filled" color="violet" leftSection={<IconCheck size={16}/>}
                onClick={() => onUseCode(suggestion)}
            >
                Применить этот вариант
            </Button>
        </Group>
      </Box>
    </Paper>
  );
};