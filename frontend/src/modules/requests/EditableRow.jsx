import React from 'react';
import { useEffect, useState, useMemo } from 'react';

import { 
  Group, Text, Badge, ActionIcon, Textarea, Table, ThemeIcon, 
  Stack, Divider, NumberInput, Tooltip, Menu, Switch, Center
} from '@mantine/core';

import { 
  IconTrash, IconPhoto, IconMaximize, IconDatabase, IconAlertCircle, IconHistory,
  IconScale, IconEye, IconEyeOff, IconLink, IconRobot, IconRosetteDiscountCheckFilled,
  IconEyeQuestion, IconZoomCheck, IconSquareRoundedXFilled, IconLoader2
} from '@tabler/icons-react';

import { SplitButton } from './utils/splitHelper';
import { ItemHistoryDrawer } from './ItemHistoryDrawer';
import './ItemsPhoto.css';

// ============================================================================
// 2. КОМПОНЕНТ СТРОКИ ТАБЛИЦЫ (EditableRow)
// ============================================================================
export const EditableRow = React.memo(({ 
  item,
  onUpdate, onSplit, onDelete, openLocalPreview,
  groupData, rulesConfig, onToggleSelect, isSelected 
}) => {

  const [localItem, setLocalItem] = useState(item);
  const [historyOpened, setHistoryOpened] = useState(false);
  const [selectedItemForHistory, setSelectedItemForHistory] = useState(null);

  // Обработчик клика по иконке часов
  const handleOpenHistory = (item) => {
    setSelectedItemForHistory(item);
    setHistoryOpened(true);
  };

  const isGrouped = !!item.groupId;
  
  useEffect(() => { setLocalItem(item); }, [item]);

  const handleBlur = (field) => {
    if (localItem[field] !== item[field]) {
      onUpdate(item.id, field, localItem[field]);
    }
  };

  const handleChange = (field, value) => {
    setLocalItem(prev => ({ ...prev, [field]: value }));
  };

  // --- ЛОГИКА СТИЛЕЙ ---
  const isSplit = !!item.groupId;
  const isInactive = item.status === 'INACTIVE';
  const hasGroupData = isSplit && groupData; 

  const rowStyle = { 
    backgroundColor: isSelected ? 'var(--mantine-color-violet-0)' : 'white', 
    transition: 'all 0.2s',
    borderLeft: isSelected ? '4px solid var(--mantine-color-violet-5)' : 'none',
      
    // Стили для неактивных
    ...(isInactive && { 
      opacity: 0.7, 
      filter: 'grayscale(100%)', 
      backgroundColor: 'var(--mantine-color-gray-1)' 
    }),
      
    // Стили для групп (если не выбрано)
    ...(isSplit && !isSelected && !isInactive && { 
      backgroundColor: 'var(--mantine-color-blue-0)',
      boxShadow: `inset 4px 0 0 ${groupData?.color || 'transparent'}`
    }),

    // Стили ошибки группы
    ...(hasGroupData && !groupData.isValid && !isInactive && !isSelected && {
      backgroundColor: 'var(--mantine-color-red-0)'
    })
  };

  // --- АКТИВНЫЕ ПРАВИЛА (Бейджи) ---
  const activeRules = useMemo(() => {
    if (isInactive || !rulesConfig) return [];
    const rules = [];
    const w = parseFloat(item.weight) || 0;
    const q = parseFloat(item.quantity) || 1;

    if (w > rulesConfig.heavyTotal) {
      rules.push({ id: 'heavy_total', label: `> ${rulesConfig.heavyTotal} кг`, color: 'red' });
    }
    if (q > 0 && (w / q) > rulesConfig.heavyUnit) {
      rules.push({ id: 'heavy_unit', label: 'Крупный', color: 'orange' });
    }
    return rules;
  }, [item.weight, item.quantity, rulesConfig, isInactive]);

  // --- Всплывающие фото в виде веера ---
  function getArcStyle(index) {
    const startAngle = -60;   // старт — справа сверху
    const stepAngle = 30;     // шаг между фото (регулируй!)
    const radius = 72;        // радиус веера

    const angle = startAngle + index * stepAngle;
    const rad = (angle * Math.PI) / 180;

    const x = Math.cos(rad) * radius;
    const y = Math.sin(rad) * radius;

    return {
      '--x': `${x}px`,
      '--y': `${y}px`,
      transitionDelay: `${index * 40}ms`
    };
  };

  return (
    <>
      <Table.Tr key={item.id} style={rowStyle}>
        {/* 1. # и Чекбокс/Свитч */}
        <Table.Td ta="center">
          <Stack align="center" gap={6}>
            <Text size="xs" c="dimmed" fw={700}>{item.rowNumber}</Text>
            {!item.groupId && ( 
              <Tooltip label="Это сборный груз (нужна кодировка)" withArrow position="top">
                <div style={{ display: 'inline-block' }}> 
                  <Switch 
                    size="xs" color="orange" onLabel="Сбор"
                    checked={!!item.isCombined}
                    onChange={(e) => onUpdate(item.id, 'isCombined', e.currentTarget.checked)}
                    styles={{
                      track: { cursor: isInactive ? 'not-allowed' : 'pointer' },
                      label: { cursor: isInactive ? 'not-allowed' : 'pointer' }
                    }}
                    disabled={isInactive}
                  />
                </div>
              </Tooltip>
            )}
          </Stack>
        </Table.Td>

        {/* ФОТО */}
        <Table.Td>
          <Center>
            <div className="photo-cluster" onClick={() => openLocalPreview(item.photos, 0)}
              style={{
                pointerEvents: item.photos?.length ? 'auto' : 'none',
                cursor: item.photos?.length ? 'pointer' : 'default'
              }}
            >
              {item.photos?.length ? (
                <>
                  {/* Основное фото */}
                  <img src={item.photos[0]} className="photo-main" alt={item.invoiceName}/>

                  {/* Кнопка увеличения */}
                  <div className="photo-expand">
                    <IconMaximize size={12} />
                  </div>

                  {/* Яркий бейдж */}
                  {item.photos.length > 1 && (
                    <div className="photo-badge">
                      +{item.photos.length - 1}
                    </div>
                  )}

                  {/* Всплывающие фото */}
                  {item.photos.slice(1, 6).map((src, index) => (
                    <img key={src} src={src} className="photo-float" style={getArcStyle(index)} alt={item.invoiceName}/>
                  ))}
                </>
              ) : (
                <div className="photo-empty">
                  <IconPhoto size={16} />
                </div>
              )}
            </div>
          </Center>
        </Table.Td>

        {/* НАИМЕНОВАНИЕ (RU) */}
        <Table.Td style={{ 
          borderLeft: '1px dotted gray'
        }}>
          <Textarea 
            variant="unstyled" autosize minRows={1} size="sm"
            value={localItem.invoiceName || ''}
            onChange={(e) => handleChange('invoiceName', e.target.value)}
            onBlur={() => handleBlur('invoiceName')}
            styles={{ input: { fontWeight: 500 } }}
            disabled={isInactive} 
          />
          <Group gap={4} mt={4}>
              {isSplit && <Badge size="xs" variant="outline" color="gray" fw={400}>Группа</Badge>}
              {activeRules.map(rule => (
                  <Badge key={rule.id} size="xs" variant="filled" color={rule.color}>{rule.label}</Badge>
              ))}
              {isInactive && <Badge size="xs" color="gray">Неактивен</Badge>}
          </Group>
        </Table.Td>

        {/* НАИМЕНОВАНИЕ (CN) */}
        <Table.Td style={{ 
          borderLeft: '1px dotted gray'
        }}>
          <Textarea 
            variant="unstyled" autosize minRows={1} size="sm" c="dimmed"
            value={localItem.invoiceOriginalName || ''}
            onChange={(e) => handleChange('invoiceOriginalName', e.target.value)}
            onBlur={() => handleBlur('invoiceOriginalName')}
            disabled={isInactive}
          />
        </Table.Td>

        {/* КЛИЕНТСКИЙ НОМЕР */}
        <Table.Td style={{ 
          borderLeft: '1px dotted gray'
        }}>
          <Textarea 
            variant="unstyled" autosize minRows={1} size="sm" c="dimmed"
            value={localItem.comment || ''}
            onChange={(e) => handleChange('comment', e.target.value)}
            onBlur={() => handleBlur('comment')}
            disabled={isInactive}
          />
        </Table.Td>

        {/* КОЛ-ВO МЕСТ*/}
        <Table.Td ta="center" style={{ 
          borderLeft: '1px dotted gray'
        }}>
          <NumberInput 
            variant="unstyled" size="sm" hideControls
            value={localItem.seats}
            onChange={(val) => handleChange('seats', val)}
            onBlur={() => handleBlur('seats')}
            disabled={isInactive}
            styles={{ input: { textAlign: 'center' } }}
          />
        </Table.Td>

        {/* КОЛ-ВO */}
        <Table.Td ta="center" style={{ 
          borderLeft: '1px dotted gray'
        }}>
          <NumberInput 
            variant="unstyled" size="sm" hideControls
            value={localItem.quantity}
            onChange={(val) => handleChange('quantity', val)}
            onBlur={() => handleBlur('quantity')}
            disabled={isInactive}
            styles={{ input: { textAlign: 'center' } }}
          />
        </Table.Td>

        {/* ВЕС (С ВАЛИДАЦИЕЙ) */}
        <Table.Td ta="center" style={{ 
          borderLeft: '1px dotted gray' 
        }}>
          <Group gap={4} wrap="nowrap" align="center">
            <NumberInput 
              variant="unstyled" size="sm" hideControls precision={3}
              value={localItem.weight}
              onChange={(val) => handleChange('weight', val)}
              onBlur={() => handleBlur('weight')}
              disabled={isInactive}
              error={!isInactive && hasGroupData && !groupData.isValid} 
              styles={{ 
                input: { 
                  fontWeight: 700, 
                  color: !isInactive && hasGroupData && !groupData.isValid ? 'var(--mantine-color-red-6)' : '#2b8a3e',
                  textAlign: 'center',
                  borderBottom: !isInactive && hasGroupData && !groupData.isValid ? '1px dashed red' : 'none'
                } 
              }}
            />
            {/* Индикаторы ошибки веса */}
            {!isInactive && hasGroupData && !groupData.isValid && (
              <Tooltip 
                label={
                  <div style={{ textAlign: 'center' }}>
                    <b>Ошибка веса!</b><br/>
                    Факт: {groupData.total.toFixed(3)} кг<br/>
                    Надо: {groupData.target.toFixed(3)} кг<br/>
                    Разница: {(groupData.total - groupData.target).toFixed(3)}
                  </div>
                } 
                color="red" withArrow multiline
              >
                <IconAlertCircle size={18} color="red" style={{ cursor: 'help', flexShrink: 0 }} />
              </Tooltip>
            )}
            {hasGroupData && groupData.isValid && (
              <Tooltip label={`Вес группы корректен: ${groupData.total.toFixed(3)} кг`} color="green">
                <IconScale size={14} color="gray" style={{ opacity: 0.3 }} />
              </Tooltip>
            )}
          </Group>
        </Table.Td>

        {/* СТАТУС ОБРАБОТКИ */}
        <Table.Td ta="center" style={{ 
          borderLeft: '1px dotted gray'
        }}>
          <Group gap="xs" justify="center" wrap="nowrap">
            {/* 1. СТАТУС: В РАБОТЕ (Крутится) */}
            {localItem.status === 'AI_PROCESSING' && (
              <Tooltip label="AI обрабатывает..." withArrow>
                <ThemeIcon variant="light" color="blue" size="sm">
                  <IconLoader2 size={16} style={{ animation: 'spin 1.5s infinite linear' }} /> 
                </ThemeIcon>
              </Tooltip>
            )}

            {/* 2. СТАТУС: СВЯЗАНО (Найдено в базе) */}
            {localItem.status === 'AI_LINKED' && (
              <Tooltip label="Товар найден в базе (Linked)" withArrow>
                <ThemeIcon variant="light" color="green" size="sm">
                  <IconDatabase size={16} />
                </ThemeIcon>
              </Tooltip>
            )}

            {/* 3. СТАТУС: ОБРАБОТАНО (Сгенерировано новое) */}
            {localItem.status === 'AI_PROCESSED' && (
              <Tooltip label="Распознано AI (Новый товар)" withArrow>
                <ThemeIcon variant="light" color="violet" size="sm">
                  <IconRobot size={16} />
                </ThemeIcon>
              </Tooltip>
            )}
            
            {/* 4. СТАТУС: ПОДТВЕРЖДЕНО МЕНЕДЖЕРОМ */}
            {localItem.status === 'VERIFIED' && (
              <Tooltip label="Подтверждено менеджером" withArrow>
                <ThemeIcon variant="filled" color="green" size="sm">
                  <IconRosetteDiscountCheckFilled size={16} />
                </ThemeIcon>
              </Tooltip>
            )}

            {/* 5. СТАТУС: СОМНИТЕЛЬНО */}
            {localItem.status === 'DOUBTFUL' && (
              <Tooltip label="Сомнительно, требуется проверка" withArrow>
                <ThemeIcon variant="filled" color="orange" size="sm">
                  <IconEyeQuestion size={16} />
                </ThemeIcon>
              </Tooltip>
            )}

            {/* 6. СТАТУС: ПРОВЕРЕНО ДЕКЛАРАНТОМ */}
            {localItem.status === 'REVIEWED' && (
              <Tooltip label="Обработано декларантом" withArrow>
                <ThemeIcon variant="filled" color="blue" size="sm">
                  <IconZoomCheck size={16} />
                </ThemeIcon>
              </Tooltip>
            )}

            {/* 7. СТАТУС: ИСКЛЮЧЕН ИЗ ОБРАБОТКИ */}
            {localItem.status === 'PROBLEM' && (
              <Tooltip label="Исключен из обработки" withArrow>
                <ThemeIcon variant="filled" color="red" size="sm">
                  <IconSquareRoundedXFilled size={16} />
                </ThemeIcon>
              </Tooltip>
            )}

            {/* ИКОНКА ИСТОРИИ */}
            <Tooltip label="История изменений" withArrow>
              <ActionIcon 
                variant="subtle" 
                color="gray" 
                size="sm" 
                onClick={() => handleOpenHistory(localItem)}
              >
                <IconHistory size={16} />
              </ActionIcon>
            </Tooltip>

          </Group>
        </Table.Td>

        {/* ДЕЙСТВИЯ */}
        <Table.Td style={{ 
          borderLeft: '1px dotted gray'
        }}>
          <Group gap={4} wrap="nowrap" justify="center">
            {/* Кнопка выбора */}
            {!isInactive && !isGrouped && (
              <>
                  <Tooltip label={isSelected ? "Отменить выбор" : "Выбрать для слияния"}>
                    <ActionIcon 
                      variant={isSelected ? "filled" : "default"} 
                      color={isSelected ? "violet" : "gray"} 
                      size="sm"
                      onClick={() => onToggleSelect(item.id)}
                      style={{ borderColor: isSelected ? 'transparent' : '#dee2e6' }}
                    >
                      <IconLink size={20} />
                    </ActionIcon>
                  </Tooltip>
                  <Divider orientation="vertical" h={20} />
              </>
            )}

            {/* Кнопка деактивации */}
            <Tooltip label={isGrouped ? "Нельзя скрыть часть группы" : (isInactive ? "Вернуть" : "Скрыть")}>
                <div> 
                  <ActionIcon 
                    variant={isInactive ? "filled" : "subtle"} 
                    color={isInactive ? "green" : "gray"} 
                    size="sm"
                    disabled={isGrouped} 
                    style={{ opacity: isGrouped ? 0.3 : 1 }}
                    onClick={() => onUpdate(item.id, 'status', isInactive ? 'NEW' : 'INACTIVE')}
                  >
                    {isInactive ? <IconEye size={20} /> : <IconEyeOff size={20} />}
                  </ActionIcon>
                </div>
            </Tooltip>

            {/* Остальные кнопки */}
            {!isInactive && (
              <>
                <SplitButton itemId={item.id} onSplit={onSplit} />
                <Menu shadow="md" position="bottom-end">
                  <Menu.Target>
                    <ActionIcon variant="subtle" color="gray" size="sm"><IconTrash size={16}/></ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item color="red" leftSection={<IconTrash size={20} />} onClick={() => onDelete(item.id)}>
                      Удалить
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              </>
            )}
          </Group>
        </Table.Td>
      </Table.Tr>

      <ItemHistoryDrawer 
        opened={historyOpened} 
        onClose={() => setHistoryOpened(false)} 
        item={selectedItemForHistory} 
      />
    </>
  );
});

EditableRow.displayName = 'EditableRow';