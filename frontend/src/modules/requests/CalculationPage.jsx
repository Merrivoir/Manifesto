// CalculationPage.jsx
import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Container, Tooltip, Button, Group, Loader, Text, ActionIcon } from '@mantine/core';
import { IconDeviceFloppy, IconArrowLeft } from '@tabler/icons-react';
import { CalculationGrid } from './CalculationGrid';

import { useHeader } from '../../components/HeaderContext';
import { requestsApi } from './api.requests';
//import { useAuth } from '../../components/AuthContext';

export function CalculationPage() {
  
  const { id } = useParams(); // Берем ID заявки из адресной строки
  const navigate = useNavigate();
  const { updateHeader } = useHeader();
  //const { user } = useAuth();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentTotals, setCurrentTotals] = useState({ weight: 0, price: 0 });

  // Загружаем данные с бэкенда при открытии страницы
  useEffect(() => {
    // Замените на ваш реальный API вызов
    const fetchItems = async () => {
      try {
        const response = await requestsApi.getItems(id);
        setItems(response?.data || response?.items || response);
      } catch (error) {
        console.error("Ошибка загрузки:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchItems();
  }, [id]);

  const handleSave = async () => {
    console.log(`Сохраняем расчет для заявки ${id}. Сумма: $${currentTotals.price}`);
    // await api.saveCalculations(...)
    // После сохранения можно вернуть пользователя назад:
    // navigate(-1); 
  };
  
  // 4. ШАПКА
  useEffect(() => {
    updateHeader({
      // 🔥 ТРЮК: Используем слот иконки как интерактивную кнопку "Назад"
      icon: (
        <Tooltip label="Вернуться к списку" withArrow position="bottom">
          <ActionIcon variant="subtle" size="lg" color="gray" onClick={() => navigate('/requests')}>
            <IconArrowLeft size={24} />
          </ActionIcon>
        </Tooltip>
      ),
      // Название (немного увеличил срез с 10 до 15 символов для большей информативности)
      title: `Расчет заявки #${id}`,
      subtitle: 'Детализация и обработка',
      
      actions: (
        <Group>
          <Button color="blue" leftSection={<IconDeviceFloppy size={18} />} onClick={handleSave}>
            Сохранить расчет
          </Button>
        </Group>
      )
    });

    return () => updateHeader('', null);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- шапка формируется один раз при монтировании
  }, []);

  if (loading) return <Loader mt="xl" display="block" mx="auto" />;

  return (
    <Container fluid p="md">
      
      {/* Вызываем наш изолированный "Эксель" */}
      {items.length > 0 ? (
        <CalculationGrid 
          items={items} 
          onTotalsChange={(totals) => setCurrentTotals(totals)} 
        />
      ) : (
        <Text c="dimmed">Нет позиций для расчета.</Text>
      )}
    </Container>
  );
}