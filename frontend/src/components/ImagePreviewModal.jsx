import { useEffect, useState, useCallback } from 'react';
import {
  Modal, Image, Box, Group,
  ActionIcon, Tooltip, Text, Button
} from '@mantine/core';
import {
  IconCopy, IconCheck, IconPlus,
  IconRotateClockwise, IconZoomIn, IconZoomOut,
  IconChevronLeft, IconChevronRight,
  IconSquare, IconSquareCheck, IconScissors // Добавили иконки выбора
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { TransformWrapper, TransformComponent } from "react-zoom-pan-pinch";

export function ImagePreviewModal({ 
  opened, 
  images = [], // Принимаем массив URL-адресов
  startIndex = 0, // С какого начинать
  onClose,
  onSplit,
  zIndex = 1000 
}) {
  const [currentIndex, setCurrentIndex] = useState(startIndex);
  const [selected, setSelected] = useState(new Set()); // Храним выбранные URL
  const [copied, setCopied] = useState(false);
  const [rotation, setRotation] = useState(0);

  // Сброс при открытии
  useEffect(() => {
    if (opened) {
      setCurrentIndex(startIndex);
      setRotation(0);
      setSelected(new Set()); // Очищаем выбор при новом открытии
    }
  }, [opened, startIndex]);

  // Текущий URL
  const currentUrl = images[currentIndex];
  const isSelected = selected.has(currentUrl); // Выбрано ли текущее фото?
  const isSideways = rotation % 180 !== 0;

  // --- НАВИГАЦИЯ ---
  const hasNext = currentIndex < images.length - 1;
  const hasPrev = currentIndex > 0;

  const handleNext = useCallback(() => {
    if (hasNext) {
      setCurrentIndex(prev => prev + 1);
      setRotation(0); // Сбрасываем поворот при переключении
    }
  }, [hasNext]);

  const handlePrev = useCallback(() => {
    if (hasPrev) {
      setCurrentIndex(prev => prev - 1);
      setRotation(0);
    }
  }, [hasPrev]);

  // Обработка клавиш (Стрелки + Esc)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!opened) return;
      if (e.key === 'ArrowRight') handleNext();
      if (e.key === 'ArrowLeft') handlePrev();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [opened, handleNext, handlePrev]);

  // --- ДЕЙСТВИЯ ---
    // --- ХЕЛПЕР ДЛЯ КОНВЕРТАЦИИ В PNG ---
  const convertBlobToPng = (blob) => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(blob);
      
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        
        // Конвертируем canvas в PNG blob
        canvas.toBlob((pngBlob) => {
          URL.revokeObjectURL(url); // Чистим память
          if (pngBlob) resolve(pngBlob);
          else reject(new Error('Canvas conversion failed'));
        }, 'image/png');
      };
      
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Image load failed'));
      };
      
      img.src = url;
    });
  };

  // --- HANDLE COPY ---
  const handleCopy = async () => {
    if (!currentUrl) return;

    const absoluteUrl = currentUrl.startsWith('http') 
      ? currentUrl 
      : `${window.location.origin}${currentUrl}`;

    try {
      const response = await fetch(absoluteUrl, {
        method: 'GET',
        cache: 'no-cache', 
        mode: 'cors', 
        credentials: 'same-origin',
      });

      if (!response.ok) throw new Error('Ошибка загрузки изображения');

      let blob = await response.blob();

      // 🔥 ИСПРАВЛЕНИЕ: Если это JPEG, конвертируем в PNG
      if (blob.type === 'image/jpeg' || blob.type === 'image/jpg' || blob.type === 'image/webp') {
         try {
            blob = await convertBlobToPng(blob);
         } catch (conversionError) {
            console.warn("Конвертация не удалась, пробуем оригинал...", conversionError);
         }
      }

      // Теперь у нас гарантированно PNG (или попытка записать оригинал)
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob }) 
        // 👆 Важно: ключом всегда указываем image/png, даже если внутри сконвертированный jpg
      ]);

      notifications.show({ title: 'Скопировано', message: 'Фото в буфере обмена', color: 'green' });

    } catch (e) {
      console.error("Ошибка копирования фото:", e);
      
      // Фолбэк: копируем ссылку
      try {
        await navigator.clipboard.writeText(absoluteUrl);
        notifications.show({ title: 'Ссылка скопирована', message: 'Формат фото сложный, скопирован URL', color: 'blue' });
      } catch {
        notifications.show({ title: 'Ошибка', message: 'Не удалось скопировать', color: 'red' });
      }
    }
    
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRotate = () => setRotation((prev) => prev + 90);

  // --- ЛОГИКА ВЫБОРА ---
  const toggleSelection = () => {
    const newSet = new Set(selected);
    if (newSet.has(currentUrl)) {
      newSet.delete(currentUrl);
    } else {
      newSet.add(currentUrl);
    }
    setSelected(newSet);
  };

  // --- ДЕЙСТВИЕ СПЛИТТИНГА ---
  const handleExecuteSplit = () => {
    onSplit(Array.from(selected)); // Отправляем массив родителю
    onClose();
  };

  // Стили
  const toolButtonStyle = { opacity: 0.8, backdropFilter: 'blur(4px)', backgroundColor: 'rgba(255, 255, 255, 0.2)' };
  const navButtonStyle = { 
    position: 'absolute', top: '50%', transform: 'translateY(-50%)', 
    zIndex: 20, width: 50, height: 50,
    backgroundColor: 'rgba(0,0,0,0.3)', color: 'white', border: 'none'
  };

  return (
    <Modal 
      opened={opened} 
      onClose={onClose} 
      fullScreen 
      withCloseButton={false}
      padding={0}
      zIndex={zIndex}
      styles={{ 
        content: { backgroundColor: 'transparent', boxShadow: 'none' },
        body: { backgroundColor: 'transparent' }
      }}
    >
      {currentUrl && (
        <Box 
          style={{ 
            width: '100vw', height: '100vh',
            backgroundColor: 'rgba(0,0,0,0.9)',
            display: 'flex', justifyContent: 'center', alignItems: 'center',
            overflow: 'hidden', position: 'relative'
          }}
        >
          {/* === КНОПКИ НАВИГАЦИИ (СЛЕВА / СПРАВА) === */}
          {hasPrev && (
            <ActionIcon 
              variant="transparent" 
              style={{ ...navButtonStyle, left: 20 }} 
              onClick={handlePrev}
            >
              <IconChevronLeft size={40} />
            </ActionIcon>
          )}

          {hasNext && (
            <ActionIcon 
              variant="transparent" 
              style={{ ...navButtonStyle, right: 20 }} 
              onClick={handleNext}
            >
              <IconChevronRight size={40} />
            </ActionIcon>
          )}

          {/* === ОСНОВНОЙ ПРОСМОТР === */}
          <TransformWrapper
            initialScale={1} minScale={0.5} maxScale={8}
            centerOnInit={true} wheel={{ step: 0.2 }}
            key={currentIndex} 
          >
            {({ zoomIn, zoomOut, resetTransform }) => (
              <>
                <TransformComponent wrapperStyle={{ width: '100%', height: '100%' }} contentStyle={{ width: '100%', height: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                  <Image 
                    src={currentUrl}
                    onContextMenu={(e) => e.stopPropagation()}
                    style={{ 
                      boxShadow: '0 0 50px rgba(0,0,0,0.5)',
                      transform: `rotate(${rotation}deg)`,
                      transition: 'transform 0.3s ease-in-out',
                      maxWidth: isSideways ? '85vh' : '85vw',
                      maxHeight: isSideways ? '85vw' : '85vh',
                      objectFit: 'contain',
                      border: isSelected ? '4px solid #40c057' : 'none',
                      pointerEvents: 'auto', 
                      WebkitTouchCallout: 'default',
                      userSelect: 'auto'
                    }}
                  />
                </TransformComponent>

                {/* === ПАНЕЛЬ ИНСТРУМЕНТОВ === */}
                <Group gap="xs" style={{ position: 'absolute', top: 20, right: 20, zIndex: 30 }}>
                  {/* Счетчик фото */}
                  {images.length > 1 && (
                    <Box px="sm" py={5} bg="rgba(255,255,255,0.1)" style={{ borderRadius: 4, backdropFilter: 'blur(4px)' }} mr="md">
                      <Text c="white" fw={700}>{currentIndex + 1} / {images.length}</Text>
                    </Box>
                  )}
                  {onSplit && images.length > 1 && (
                    <>
                      <Tooltip label={isSelected ? "Снять выбор" : "Выбрать для разделения"}>
                        <Button 
                          variant={isSelected ? "filled" : "default"} 
                          color={isSelected ? "green" : "gray"}
                          radius="xl"
                          leftSection={isSelected ? <IconSquareCheck size={20} /> : <IconSquare size={20} />}
                          style={{ 
                            ...toolButtonStyle, 
                            ...(isSelected ? { backgroundColor: 'rgba(64, 192, 87, 0.8)', color: 'white', border: 'none' } : {}) 
                          }}
                          onClick={toggleSelection}
                        >
                          {isSelected ? "Выбрано" : "Отметить"}
                        </Button>
                      </Tooltip>
                      <Box w={1} h={24} bg="white" style={{ opacity: 0.3 }} />
                    </>
                  )}

                  <Tooltip label="Увеличить">
                    <ActionIcon variant="filled" color="dark" size="lg" radius="xl" style={toolButtonStyle} onClick={() => zoomIn()}>
                      <IconZoomIn size={20} />
                    </ActionIcon>
                  </Tooltip>

                  <Tooltip label="Уменьшить">
                    <ActionIcon variant="filled" color="dark" size="lg" radius="xl" style={toolButtonStyle} onClick={() => zoomOut()}>
                      <IconZoomOut size={20} />
                    </ActionIcon>
                  </Tooltip>

                  <Box w={1} h={24} bg="white" style={{ opacity: 0.3 }} />

                  <Tooltip label="Повернуть">
                    <ActionIcon variant="filled" color="dark" size="lg" radius="xl" style={toolButtonStyle} onClick={handleRotate}>
                      <IconRotateClockwise size={20} />
                    </ActionIcon>
                  </Tooltip>

                  <Tooltip label="Копировать">
                    <ActionIcon variant="filled" color={copied ? 'green' : 'dark'} size="lg" radius="xl" style={toolButtonStyle} onClick={handleCopy}>
                      {copied ? <IconCheck size={20} /> : <IconCopy size={20} />}
                    </ActionIcon>
                  </Tooltip>

                  <Box w={1} h={24} bg="white" style={{ opacity: 0.3 }} />

                  <Tooltip label="Закрыть (Esc)">
                    <ActionIcon 
                      variant="filled" color="red" size="lg" radius="xl" style={toolButtonStyle} 
                      onClick={() => { resetTransform(); onClose(); }}
                    >
                      <IconPlus size={20} style={{ transform: 'rotate(45deg)' }}/>
                    </ActionIcon>
                  </Tooltip>
                </Group>
                {/* === НИЖНЯЯ ПАНЕЛЬ ДЕЙСТВИЙ (ПОЯВЛЯЕТСЯ ПРИ ВЫБОРЕ) === */}
                {selected.size > 0 && (
                  <Box 
                    style={{ 
                      position: 'absolute', bottom: 40, left: '50%', transform: 'translateX(-50%)', 
                      zIndex: 40, padding: '10px 20px', borderRadius: 50,
                      backgroundColor: 'rgba(255,255,255,0.15)', backdropFilter: 'blur(10px)',
                      border: '1px solid rgba(255,255,255,0.2)'
                    }}
                  >
                    <Group>
                      <Text c="white" fw={600} mr="xs">Выбрано фото: {selected.size}</Text>
                      <Button 
                        color="orange" 
                        radius="xl" 
                        size="md"
                        leftSection={<IconScissors size={18} />}
                        onClick={handleExecuteSplit}
                      >
                        Выделить в новую позицию
                      </Button>
                    </Group>
                  </Box>
                )}
              </>
            )}
          </TransformWrapper>
        </Box>
      )}
    </Modal>
  );
}