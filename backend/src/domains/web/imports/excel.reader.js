const ExcelJS = require('exceljs');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

// Ленивая загрузка клиента MinIO, чтобы старый сервер без .env переменных не упал при старте
let minioClient = null;
if (process.env.STORAGE_PROVIDER === 'minio') {
  // Убедитесь, что путь до minioClient.js правильный для вашей структуры!
  minioClient = require('../../../platform/storage/minio.client').minioClient;
}

class ExcelReader {
  
  async read(filePath, imageOptions = null) {
    const workbook = new ExcelJS.Workbook();
    
    const bucketName = process.env.MINIO_BUCKET_NAME || 'czh-uploads';
    const isMinioPath = process.env.STORAGE_PROVIDER === 'minio' && filePath.includes(`/${bucketName}/`);

    // ==========================================
    // 1. ЧТЕНИЕ ФАЙЛА (Local vs MinIO)
    // ==========================================
    if (isMinioPath) {
      console.log(`[ExcelReader] ☁️ MinIO mode. Исходный путь: ${filePath}`);
      const objectName = filePath.split(`/${bucketName}/`)[1];
      console.log(`[ExcelReader] 🎯 Извлечен объект для скачивания: ${objectName}`);
      
      try {
        const stream = await minioClient.getObject(bucketName, objectName);
        
        // 🔥 Скачиваем поток в память как единый Buffer перед парсингом
        const chunks = [];
        for await (const chunk of stream) {
          chunks.push(chunk);
        }
        const fileBuffer = Buffer.concat(chunks);
        
        console.log(`[ExcelReader] 📦 Файл загружен в память. Размер: ${(fileBuffer.length / 1024 / 1024).toFixed(2)} MB. Начинаю парсинг...`);
        
        // Загружаем буфер, а не поток
        await workbook.xlsx.load(fileBuffer);

      } catch (err) {
        console.error(`[ExcelReader] ❌ КРИТИЧЕСКАЯ ОШИБКА MinIO / exceljs:`, err);
        throw new Error(`ExcelReader: Ошибка чтения из MinIO или парсинга - ${err.message}`);
      }
    } else {
      console.log(`[ExcelReader] 📁 Local mode. Читаем файл: ${filePath}`);
      if (!fs.existsSync(filePath)) {
        throw new Error(`ExcelReader: Файл не найден по пути ${filePath}`);
      }
      await workbook.xlsx.readFile(filePath);
    }
    
    let worksheet = workbook.worksheets[0];
    if (!worksheet) worksheet = workbook.getWorksheet(1);
    if (!worksheet) throw new Error('ExcelReader: Файл пуст или не содержит листов');

    // ==========================================
    // 2. ОБРАБОТКА КАРТИНОК
    // ==========================================
    const imagesByRow = {};
    const EMU_PER_PT = 12700; // 🔥 Магическое число Excel: 1 Point = 12700 EMUs
    
    if (imageOptions) {
      if (!isMinioPath && imageOptions.uploadDir && !fs.existsSync(imageOptions.uploadDir)) {
        fs.mkdirSync(imageOptions.uploadDir, { recursive: true });
      }

      const images = worksheet.getImages();
      console.log(`[ExcelReader] 🖼️ Найдено картинок на листе: ${images.length}`);
      
      const processedImageIds = new Set(); 

      // Считаем физическую высоту строк в Points (pt)
      const rowOffsets = [0]; 
      let currentY = 0;
      worksheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
         const height = row.height || 15; 
         currentY += height;
         rowOffsets[rowNumber] = currentY; 
      });

      for (const image of images) {
        try {
          const imgId = image.imageId;
          if (processedImageIds.has(imgId)) continue;
          processedImageIds.add(imgId);

          const tl = image.range?.tl;
          const br = image.range?.br;

          if (!tl || tl.nativeRow === undefined) continue;

          // Дефолт: строка, где находится левый верхний угол (exceljs отдает 0-based индекс)
          let targetRowIndex = tl.nativeRow + 1; 

          // 🔥 ИСПРАВЛЕННЫЙ ГЕОМЕТРИЧЕСКИЙ РАСЧЕТ
          if (br && br.nativeRow !== undefined) {
             
             // Переводим смещения (EMUs) в Points (pt)
             const tlOffsetPt = (tl.nativeRowOff || 0) / EMU_PER_PT;
             const brOffsetPt = (br.nativeRowOff || 0) / EMU_PER_PT;

             // 1. Абсолютный Y верхнего левого угла (в pt)
             const startRowBaseY = rowOffsets[tl.nativeRow] || 0;
             const startY = startRowBaseY + tlOffsetPt;
             
             // 2. Абсолютный Y нижнего правого угла (в pt)
             const endRowBaseY = rowOffsets[br.nativeRow] || 0;
             const endY = endRowBaseY + brOffsetPt;

             // 3. Физический центр картинки
             const centerY = (startY + endY) / 2;

             // 4. Ищем, в какую строку попадает этот центр
             // (начинаем с 1, так как rowOffsets хранит координаты низа строки)
             let found = false;
             for (let i = 1; i < rowOffsets.length; i++) {
                const rowTopY = rowOffsets[i - 1];
                const rowBottomY = rowOffsets[i];
                
                if (centerY >= rowTopY && centerY < rowBottomY) {
                   targetRowIndex = i;
                   found = true;
                   break;
                }
             }

             // Если картинка вышла за пределы расчетов (например, далеко внизу листа)
             if (!found) {
                targetRowIndex = tl.nativeRow + 1;
             }
          }

          console.log(`[ExcelReader] 📐 Картинка ID ${imgId} привязана к строке №${targetRowIndex}`);

          // Извлекаем бинарные данные картинки
          const imgData = workbook.getImage(imgId);
          if (!imgData) continue; 

          const ext = imgData.extension || 'png';
          const fileName = `${uuidv4()}.${ext}`;
          let webPath = '';

          // Сохранение
          if (isMinioPath) {
            const folderPrefix = imageOptions.urlPrefix ? imageOptions.urlPrefix.replace(/^\/uploads\//, '').replace(/^\//, '') : 'images';
            const minioObjectName = `${folderPrefix ? folderPrefix + '/' : ''}${fileName}`;
             
            await minioClient.putObject(bucketName, minioObjectName, imgData.buffer, imgData.buffer.length, {
              'Content-Type': `image/${ext === 'jpg' ? 'jpeg' : ext}`
            });
             
            webPath = `/${bucketName}/${minioObjectName}`;
          } else {
            const savePath = path.join(imageOptions.uploadDir, fileName);
            fs.writeFileSync(savePath, imgData.buffer);
            webPath = path.posix.join(imageOptions.urlPrefix, fileName);
          }

          if (!imagesByRow[targetRowIndex]) imagesByRow[targetRowIndex] = [];
          imagesByRow[targetRowIndex].push(webPath);

        } catch (err) {
          console.error(`[ExcelReader] ❌ Ошибка обработки картинки:`, err.message);
        }
      }
    }

    // ==========================================
    // 3. ЧТЕНИЕ ТЕКСТА (Обход строк и ячеек)
    // ==========================================
    const rows = [];
    
    worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const cells = [];
      
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {

        // 🔥 ОТСЕКАЕМ ДУБЛИ В ОБЪЕДИНЕННЫХ ЯЧЕЙКАХ
        if (cell.isMerged && cell.master && cell.address !== cell.master.address) {
          cells[colNumber] = null; 
          return; // Прерываем обработку этой ячейки, идем к следующей
        }

        let val = cell.value;
        
        // 🔥 БРОНЕБОЙНАЯ ОБРАБОТКА ОБЪЕКТОВ EXCELJS
        if (val && typeof val === 'object') {
          if (val.error) {
            // 1. Прямая ошибка в ячейке (#REF!, #N/A, #VALUE!)
            val = ''; 
          } else if (val.result !== undefined) {
            // 2. Формула. Проверяем, не выдала ли формула ошибку
            if (val.result && val.result.error) {
              val = '';
            } else {
              val = val.result;
            }
          } else if (val.richText) {
            // 3. Форматированный текст (разные шрифты в одной ячейке)
            val = val.richText.map(t => t.text).join('');
          } else if (val.text && val.hyperlink) {
            // 4. Гиперссылка (достаем только видимый текст)
            val = val.text;
          } else {
            // Защита от любых других непредвиденных объектов (чтобы не пролезло [object Object])
            val = '';
          }
        }
        
        cells[colNumber] = val; // Сохраняем значения с учетом пустых "дырок"
      });

      rows.push({
        index: rowNumber,
        cells: cells,
        photos: imagesByRow[rowNumber] || []
      });
    });

    return rows;
  }

  _parseCellValue(cellValue) {
    if (cellValue === null || cellValue === undefined) return null;

    if (typeof cellValue === 'object') {
      if (cellValue.richText) return cellValue.richText.map(part => part.text).join('').trim();
      if (cellValue.text) return String(cellValue.text).trim();
      if (cellValue.result !== undefined) {
        if (cellValue.result && cellValue.result.error) return null;
        return String(cellValue.result).trim();
      }
      if (cellValue instanceof Date) return cellValue.toISOString();
    }
    return String(cellValue).trim();
  }
}

module.exports = new ExcelReader();