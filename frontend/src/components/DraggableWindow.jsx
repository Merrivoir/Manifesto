import { useRef, useEffect, useState } from 'react';
import { Paper, Group, Text, CloseButton, Box, ScrollArea, Portal } from '@mantine/core';
import { IconGripHorizontal } from '@tabler/icons-react';
import { useLocalStorage } from '@mantine/hooks';

export const DraggableWindow = ({ 
  opened, 
  onClose, 
  title = "Окно", 
  icon, 
  id = 'default-window', // 🔥 Обязательный уникальный ID для хранилища
  defaultWidth = 300,
  defaultHeight = 'auto',
  defaultPosition = { x: 50, y: 50 },
  children 
}) => {
  // 🔥 1. Запоминаем позицию окна
  const [position, setPosition] = useLocalStorage({
    key: `window-pos-${id}`,
    defaultValue: defaultPosition,
  });

  // 🔥 2. Запоминаем размеры окна (если пользователь его растянул)
  const [size, setSize] = useLocalStorage({
    key: `window-size-${id}`,
    defaultValue: { width: defaultWidth, height: defaultHeight },
  });

  const [isDragging, setIsDragging] = useState(false);
  const dragOffset = useRef({ x: 0, y: 0 });
  const paperRef = useRef(null);

  // Удерживаем окно в пределах экрана при ресайзе самого браузера
  useEffect(() => {
    const handleResize = () => {
      setPosition(prev => ({
        x: Math.min(prev.x, window.innerWidth - 100), // Оставляем хотя бы 100px видимыми
        y: Math.min(prev.y, window.innerHeight - 100),
      }));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [setPosition]);

  if (!opened) return null;

  // --- ЛОГИКА ПЕРЕТАСКИВАНИЯ ---
  const handlePointerDown = (e) => {
    setIsDragging(true);
    dragOffset.current = {
      x: e.clientX - position.x,
      y: e.clientY - position.y,
    };
    e.target.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e) => {
    if (!isDragging) return;
    setPosition({
      x: e.clientX - dragOffset.current.x,
      y: e.clientY - dragOffset.current.y,
    });
  };

  const handlePointerUp = (e) => {
    setIsDragging(false);
    e.target.releasePointerCapture(e.pointerId);
  };

  // --- ЛОГИКА СОХРАНЕНИЯ РАЗМЕРОВ ---
  // Срабатывает, когда пользователь отпускает мышь после растягивания угла
  const handleMouseUp = () => {
    if (paperRef.current) {
      setSize({
        width: paperRef.current.offsetWidth,
        height: paperRef.current.offsetHeight,
      });
    }
  };

  return (
    <Portal>
      <Paper
        ref={paperRef}
        shadow="xl"
        withBorder
        onMouseUp={handleMouseUp} // Ловим окончание изменения размера
        style={{
          position: 'fixed',
          left: position.x,
          top: position.y,
          width: size.width,
          height: size.height,
          zIndex: 9999,
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '90vh',
          resize: 'both',       // 🔥 Включаем нативный ресайз (потянуть за правый нижний угол)
          overflow: 'hidden',   // Обязательно для работы resize
          minWidth: 200,        // Защита от схлопывания
          minHeight: 150,
        }}
      >
        {/* --- ЗОНА ЗАХВАТА --- */}
        <Box
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          bg="var(--mantine-color-gray-0)"
          p="xs"
          style={{ 
            cursor: isDragging ? 'grabbing' : 'grab', 
            borderBottom: '1px solid var(--mantine-color-gray-3)',
            touchAction: 'none',
          }}
        >
          <Group justify="space-between" wrap="nowrap">
            <Group gap="xs">
              <IconGripHorizontal size={16} color="var(--mantine-color-gray-5)" />
              {icon && icon}
              <Text size="sm" fw={600} style={{ userSelect: 'none' }}>{title}</Text>
            </Group>
            <CloseButton onClick={onClose} onPointerDown={(e) => e.stopPropagation()} />
          </Group>
        </Box>

        {/* --- КОНТЕНТ --- */}
        <ScrollArea style={{ flex: 1 }} p="md" offsetScrollbars>
          {children}
        </ScrollArea>
      </Paper>
    </Portal>
  );
};