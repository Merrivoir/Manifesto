import { useState, useEffect, useMemo } from 'react';
import { Table, NumberInput, Text, TextInput, ScrollArea } from '@mantine/core';

// === ЕДИНЫЙ БЛОК ФОРМУЛ (можно вынести даже за пределы компонента) ===
const calcRowFormulas = (row) => {
  row.packWeight = row.grossWeight - row.netWeight;
  row.its = row.netWeight > 0 ? row.priceUsd / row.netWeight : 0;
  row.paymentPerKg = row.grossWeight > 0 ? row.payment / row.grossWeight : 0;
  row.weightPerPiece = row.qty > 0 ? row.netWeight / row.qty : 0;
  row.piecesPerSeat = row.seats > 0 ? row.qty / row.seats : 0;
  return row;
};

// Функция для подготовки данных (чтобы не дублировать код)
const prepareInitialRows = (items) => {
  if (!items || items.length === 0) return [];
  
  const initialData = items.map((item, index) => {
    const grossWeight = parseFloat(String(item.weight).replace(',', '.')) || 0;
    const netWeight = parseFloat(String(item.netWeightPerPiece || item.weight).replace(',', '.')) || 0;
    const qty = parseFloat(String(item.quantity).replace(',', '.')) || 0;
    const seats = parseFloat(String(item.seats).replace(',', '.')) || 0;

    return {
      id: item.id,
      rowNumber: index + 1,
      name: item.productName || item.invoiceName || '-',
      tnvedCode: item.tnvedCode || '-',
      addUnit: '',
      unit: 'шт',
      qty: qty,
      seats: seats,
      grossWeight: grossWeight,
      netWeight: netWeight,
      priceUsd: 0,
      payment: 0,
      paymentPerKg: 0,
      opt: 0,
      weightPerPiece: 0,
      packWeight: 0,
      piecesPerSeat: 0,
      nds: 12,
      its: 0
    };
  });
  
  return initialData.map(calcRowFormulas);
};

export function CalculationGrid({ items, onTotalsChange }) {
  
  // 1. Сохраняем предыдущие пропсы для отслеживания изменений
  const [prevItems, setPrevItems] = useState(items);

  // 2. Инициализируем стейт сразу с просчитанными данными (без пустого массива)
  const [rows, setRows] = useState(() => prepareInitialRows(items));

  // 3. 🔥 СИНХРОНИЗАЦИЯ БЕЗ USEEFFECT
  if (items !== prevItems) {
    setPrevItems(items);
    setRows(prepareInitialRows(items));
  }

  // 2. ОБРАБОТЧИК ВВОДА С АВТОРАСЧЕТОМ
  const handleCellChange = (id, field, value) => {
    setRows(currentRows => 
      currentRows.map(row => {
        if (row.id === id) {
          const updatedRow = { ...row, [field]: value };
          return calcRowFormulas(updatedRow);
        }
        return row;
      })
    );
  };

  // 3. ПОДСЧЕТ ИТОГОВ (Для футера)
  const totals = useMemo(() => {
    return rows.reduce((acc, row) => ({
      qty: acc.qty + row.qty,
      seats: acc.seats + row.seats,
      grossWeight: acc.grossWeight + row.grossWeight,
      netWeight: acc.netWeight + row.netWeight,
      priceUsd: acc.priceUsd + row.priceUsd,
      payment: acc.payment + row.payment
    }), { qty: 0, seats: 0, grossWeight: 0, netWeight: 0, priceUsd: 0, payment: 0 });
  }, [rows]);

  // Передача наверх
  useEffect(() => {
    if (onTotalsChange) onTotalsChange(totals);
  }, [totals, onTotalsChange]);

  // === ЦВЕТОВЫЕ ЗОНЫ EXCEL ===
  const bgBlue = '#4dabf7';    // Темно-синий для названий
  const bgLightBlue = '#e7f5ff'; 
  const bgGreen = '#b2f2bb';   // Зеленый
  const bgYellow = '#ffe066';  // Желтый (СГР)
  const bgRedText = '#fa5252'; // Красный (СП)


  // Общий стиль для всех инпутов, чтобы выглядели как ячейки
  const inputStyles = { input: { padding: '4px 6px', height: '100%', minHeight: '30px', borderRadius: 0, border: 'none', backgroundColor: 'transparent' } };

  return (
    // 🔥 ВОТ ОН, СЕКРЕТ ИДЕАЛЬНОГО СКРОЛЛА
    // Высота 100vh минус шапка страницы. Появится и горизонтальный, и вертикальный скролл.
    <ScrollArea h="calc(100vh - 180px)" type="auto" offsetScrollbars style={{ border: '1px solid #dee2e6', borderRadius: '8px' }}>
      
      {/* stickyHeader закрепляет шапку при прокрутке вниз */}
      <Table striped highlightOnHover withTableBorder withColumnBorders verticalSpacing={0} horizontalSpacing={0} stickyHeader>
        <Table.Thead>
          <Table.Tr>
            <Table.Th w={50} ta="center" bg="#f8f9fa">№</Table.Th>
            <Table.Th miw={200} bg={bgBlue} c="white" p="xs">Наименование товара</Table.Th>
            <Table.Th miw={120} bg={bgBlue} c="white" p="xs">Код ТН ВЭД</Table.Th>
            <Table.Th w={100} bg={bgLightBlue} p="xs" style={{ whiteSpace: 'normal' }}>Доп. Единицы изм</Table.Th>
            <Table.Th w={80} bg={bgLightBlue} p="xs">Ед. изм</Table.Th>
            <Table.Th w={100} bg={bgLightBlue} p="xs">Кол-во, ед</Table.Th>
            <Table.Th w={100} bg={bgLightBlue} p="xs">Кол-во, мест</Table.Th>
            <Table.Th w={110} bg={bgLightBlue} p="xs">Вес брутто, кг</Table.Th>
            <Table.Th w={110} bg={bgLightBlue} p="xs">Вес нетто, кг</Table.Th>
            <Table.Th w={120} bg={bgLightBlue} p="xs">Стоимость, USD</Table.Th>
            <Table.Th w={110} bg={bgLightBlue} p="xs">Платеж</Table.Th>
            <Table.Th w={100} bg={bgLightBlue} p="xs">Платеж с кг</Table.Th>
            <Table.Th w={90} bg={bgGreen} p="xs">ОПТ</Table.Th>
            <Table.Th w={100} bg={bgGreen} p="xs" c={bgRedText}>Вес шт, кг</Table.Th>
            <Table.Th w={100} bg={bgGreen} p="xs" c={bgRedText}>Вес упаковки</Table.Th>
            <Table.Th w={100} bg={bgGreen} p="xs">Штук в месте</Table.Th>
            <Table.Th w={80} bg={bgGreen} p="xs">НДС, %</Table.Th>
            <Table.Th miw={120} bg={bgYellow} ta="center" p="xs">ИТС</Table.Th>
          </Table.Tr>
        </Table.Thead>
        
        <Table.Tbody>
          {rows.map((row) => (
            <Table.Tr key={row.id}>
              <Table.Td ta="center"><Text size="sm">{row.rowNumber}</Text></Table.Td>
              
              <Table.Td>
                <TextInput value={row.name} onChange={(e) => handleCellChange(row.id, 'name', e.currentTarget.value)} styles={inputStyles} />
              </Table.Td>
              
              <Table.Td>
                <TextInput value={row.tnvedCode} onChange={(e) => handleCellChange(row.id, 'tnvedCode', e.currentTarget.value)} styles={inputStyles} />
              </Table.Td>

              <Table.Td>
                <TextInput value={row.addUnit} onChange={(e) => handleCellChange(row.id, 'addUnit', e.currentTarget.value)} styles={inputStyles} />
              </Table.Td>

              <Table.Td>
                <TextInput value={row.unit} onChange={(e) => handleCellChange(row.id, 'unit', e.currentTarget.value)} styles={inputStyles} />
              </Table.Td>

              <Table.Td>
                <NumberInput value={row.qty} onChange={(val) => handleCellChange(row.id, 'qty', Number(val) || 0)} hideControls styles={inputStyles} />
              </Table.Td>

              <Table.Td>
                <NumberInput value={row.seats} onChange={(val) => handleCellChange(row.id, 'seats', Number(val) || 0)} hideControls styles={inputStyles} />
              </Table.Td>

              <Table.Td>
                <NumberInput value={row.grossWeight} onChange={(val) => handleCellChange(row.id, 'grossWeight', Number(val) || 0)} hideControls decimalScale={2} styles={inputStyles} />
              </Table.Td>

              <Table.Td>
                <NumberInput value={row.netWeight} onChange={(val) => handleCellChange(row.id, 'netWeight', Number(val) || 0)} hideControls decimalScale={2} styles={inputStyles} />
              </Table.Td>

              <Table.Td>
                <NumberInput value={row.priceUsd} onChange={(val) => handleCellChange(row.id, 'priceUsd', Number(val) || 0)} hideControls decimalScale={2} styles={inputStyles} />
              </Table.Td>

              <Table.Td>
                <NumberInput value={row.payment} onChange={(val) => handleCellChange(row.id, 'payment', Number(val) || 0)} hideControls decimalScale={2} styles={inputStyles} />
              </Table.Td>

              {/* Авторасчет: Платеж с кг */}
              <Table.Td bg="rgba(0,0,0,0.02)">
                <Text size="sm" p="xs">{row.paymentPerKg.toFixed(2)}</Text>
              </Table.Td>

              <Table.Td bg="rgba(178, 242, 187, 0.2)">
                <NumberInput value={row.opt} onChange={(val) => handleCellChange(row.id, 'opt', Number(val) || 0)} hideControls decimalScale={2} styles={inputStyles} />
              </Table.Td>

              {/* Авторасчет: Вес шт */}
              <Table.Td bg="rgba(178, 242, 187, 0.2)">
                <Text size="sm" c="red" p="xs">{row.weightPerPiece.toFixed(3)}</Text>
              </Table.Td>

              {/* Авторасчет: Вес упаковки */}
              <Table.Td bg="rgba(178, 242, 187, 0.2)">
                <Text size="sm" c="red" p="xs">{row.packWeight.toFixed(2)}</Text>
              </Table.Td>

              {/* Авторасчет: Штук в месте */}
              <Table.Td bg="rgba(178, 242, 187, 0.2)">
                <Text size="sm" p="xs">{Math.round(row.piecesPerSeat)}</Text>
              </Table.Td>

              <Table.Td bg="rgba(178, 242, 187, 0.2)">
                <NumberInput value={row.nds} onChange={(val) => handleCellChange(row.id, 'nds', Number(val) || 0)} hideControls styles={inputStyles} />
              </Table.Td>

              {/* Авторасчет: ИТС */}
              <Table.Td bg="rgba(255, 224, 102, 0.3)" ta="center">
                <Text fw={700} size="md" p="xs">{row.its.toFixed(2)}</Text>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>

        {/* ИТОГИ (ФУТЕР) */}
        <Table.Tfoot>
          <Table.Tr bg="#f8f9fa">
            <Table.Th colSpan={5} ta="right" p="xs">ИТОГО:</Table.Th>
            <Table.Th p="xs"><Text fw={700}>{totals.qty}</Text></Table.Th>
            <Table.Th p="xs"><Text fw={700}>{totals.seats}</Text></Table.Th>
            <Table.Th p="xs"><Text fw={700}>{totals.grossWeight.toFixed(2)}</Text></Table.Th>
            <Table.Th p="xs"><Text fw={700}>{totals.netWeight.toFixed(2)}</Text></Table.Th>
            <Table.Th p="xs"><Text fw={700} c="blue">$ {totals.priceUsd.toFixed(2)}</Text></Table.Th>
            <Table.Th p="xs"><Text fw={700} c="green">{totals.payment.toFixed(2)}</Text></Table.Th>
            
            {/* Итоговый платеж с кг */}
            <Table.Th p="xs">
               <Text fw={700}>{totals.grossWeight > 0 ? (totals.payment / totals.grossWeight).toFixed(2) : '0.00'}</Text>
            </Table.Th>
            
            <Table.Th colSpan={5}></Table.Th>
            
            {/* Итоговый ИТС */}
            <Table.Th ta="center" p="xs" bg={bgYellow}>
              <Text fw={800} size="lg">
                {totals.netWeight > 0 ? (totals.priceUsd / totals.netWeight).toFixed(2) : '0.00'}
              </Text>
            </Table.Th>
          </Table.Tr>
        </Table.Tfoot>
      </Table>
    </ScrollArea>
  );
}