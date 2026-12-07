import { useEffect } from 'react';
import { Modal, Stack, Grid, TextInput, NumberInput, Group, Button, Title } from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { useForm } from '@mantine/form';

export function ProductFormModal({ opened, onClose, onSubmit, initialValues }) {
  // Хук формы теперь живет здесь, внутри модалки
  const form = useForm({
    initialValues: {
      chineseName: '', additionalCode: '', article: '', model: '',
      tnvedCode: '', name: '', description31: '', marking: '',
      trademark: '', manufacturer: '',
      ccNumber: '', ccDateFrom: null, ccDateTo: null,
      dcNumber: '', dcDateFrom: null, dcDateTo: null,
      weightPerPiece: 0, 
      // ...остальные поля по умолчанию
    },
  });

  // Следим за изменением входных данных (режим редактирования)
  useEffect(() => {
    if (initialValues) {
      const safeDate = (d) => d ? new Date(d) : null;
      form.setValues({
        ...initialValues,
        ccDateFrom: safeDate(initialValues.ccDateFrom),
        ccDateTo: safeDate(initialValues.ccDateTo),
        dcDateFrom: safeDate(initialValues.dcDateFrom),
        dcDateTo: safeDate(initialValues.dcDateTo),
      });
    } else {
      form.reset();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- объект form пересоздаётся на каждом рендере; иначе эффект зациклится
  }, [initialValues, opened]);

  return (
    <Modal opened={opened} onClose={onClose} title={initialValues ? "Редактирование" : "Создание"} size="xl">
      <form onSubmit={form.onSubmit(onSubmit)}>
        <Stack>
          {/* Блок 1: Основное */}
          <Title order={5}>Основные данные и характеристики</Title>
          <Grid>
            <Grid.Col span={4}><TextInput label="Код ТН ВЭД" {...form.getInputProps('tnvedCode')} /></Grid.Col>
            <Grid.Col span={4}><TextInput label="Доп. код" {...form.getInputProps('additionalCode')} /></Grid.Col>
            <Grid.Col span={4}><TextInput label="Китайское наименование" {...form.getInputProps('chineseName')} /></Grid.Col>
            <Grid.Col span={4}><TextInput label="Краткое наименование" {...form.getInputProps('name')} /></Grid.Col>
            <Grid.Col span={8}><TextInput label="Полное наименование" {...form.getInputProps('description31')} /></Grid.Col>
            <Grid.Col span={4}><TextInput label="Маркировка" {...form.getInputProps('marking')} /></Grid.Col>                
            <Grid.Col span={4}><TextInput label="Торговая марка" {...form.getInputProps('trademark')} /></Grid.Col>
            <Grid.Col span={4}><TextInput label="Производитель" {...form.getInputProps('manufacturer')} /></Grid.Col>
            <Grid.Col span={4}><TextInput label="Артикул" {...form.getInputProps('article')} /></Grid.Col>
            <Grid.Col span={4}><TextInput label="Модель" {...form.getInputProps('model')} /></Grid.Col>
            <Grid.Col span={4}><NumberInput label="Вес 1 шт" {...form.getInputProps('weightPerPiece')} decimalScale={3} /></Grid.Col>
          </Grid>
        
          {/* Блок 2: Сертификаты */}
          <Title order={5} mt="md">Сертификаты и декларации</Title>
          <Grid>
            <Grid.Col span={4}><TextInput label="№ Сертификата (СС)" {...form.getInputProps('ccNumber')} /></Grid.Col>
            <Grid.Col span={4}><DateInput label="СС от" {...form.getInputProps('ccDateFrom')} valueFormat="DD.MM.YYYY" /></Grid.Col>
            <Grid.Col span={4}><DateInput label="СС до" {...form.getInputProps('ccDateTo')} valueFormat="DD.MM.YYYY" /></Grid.Col>
            <Grid.Col span={4}><TextInput label="№ Декларации (ДС)" {...form.getInputProps('dcNumber')} /></Grid.Col>
            <Grid.Col span={4}><DateInput label="ДС от" {...form.getInputProps('dcDateFrom')} valueFormat="DD.MM.YYYY" /></Grid.Col>
            <Grid.Col span={4}><DateInput label="ДС до" {...form.getInputProps('dcDateTo')} valueFormat="DD.MM.YYYY" /></Grid.Col>
          </Grid>
          <Group justify="flex-end" mt="xl">
            <Button variant="default" onClick={onClose}>Отмена</Button>
            <Button type="submit">Сохранить</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}