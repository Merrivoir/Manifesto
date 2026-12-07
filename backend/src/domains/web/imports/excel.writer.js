const ExcelJS = require('exceljs');
const fs = require('fs');
const path = require('path');

// Ленивая загрузка MinIO клиента
let minioClient = null;
if (process.env.STORAGE_PROVIDER === 'minio') {
  // Убедитесь, что путь правильный
  minioClient = require('../../../platform/storage/minio.client').minioClient; 
}
const BUCKET_NAME = process.env.MINIO_BUCKET_NAME || 'czh-uploads';

class ExcelWriter {
  
  async generateReport(request, originalFilePath, res) {
    const workbook = new ExcelJS.Workbook();

    // 1. Пытаемся прочитать оригинал (с поддержкой MinIO)
    let fileExists = false;
    try {
      if (originalFilePath) {
        const isMinio = process.env.STORAGE_PROVIDER === 'minio' && originalFilePath.includes(`/${BUCKET_NAME}/`);

        if (isMinio) {
          console.log(`[ExcelWriter] ☁️ Читаем исходный файл из MinIO: ${originalFilePath}`);
          const objectName = originalFilePath.split(`/${BUCKET_NAME}/`)[1];
          const stream = await minioClient.getObject(BUCKET_NAME, objectName);
          await workbook.xlsx.read(stream);
          fileExists = true;
        } else {
          console.log(`[ExcelWriter] 📁 Читаем локальный исходный файл: ${originalFilePath}`);
          const projectRoot = process.cwd();
          const cleanPath = String(originalFilePath).replace(/^\/?/, ''); 
          let fullPath = path.resolve(projectRoot, cleanPath);
          
          if (!fs.existsSync(fullPath)) {
             fullPath = path.resolve(projectRoot, 'uploads', path.basename(cleanPath));
          }

          if (fs.existsSync(fullPath)) {
            await workbook.xlsx.readFile(fullPath);
            fileExists = true;
          }
        }
      }
    } catch (e) {
      console.warn("⚠️ Не удалось прочитать оригинал, создаем новый файл:", e.message);
    }

    // Если файла не было (или произошла ошибка), создаем пустой
    if (!fileExists) {
        workbook.addWorksheet('Исходные данные'); 
    }

    // 2. Создаем наш целевой лист
    const SHEET_NAME = 'Обработанные товары (Система)';
    const existingSheet = workbook.getWorksheet(SHEET_NAME);
    if (existingSheet) {
      workbook.removeWorksheet(existingSheet.id);
    }

    const sheet = workbook.addWorksheet(SHEET_NAME);

    // 3. Заполняем данными
    const lastRow = this._fillSheet(sheet, request.items);

    // 4. Добавляем блок расчетов
    this._addCalculationBlock(sheet, lastRow + 2);

    // 5. Отдаем клиенту
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Processed_${encodeURIComponent(request.fileName || 'request')}.xlsx"`);

    await workbook.xlsx.write(res);
    res.end();
  }

  _fillSheet(sheet, items) {
    // --- А. НАСТРОЙКА КОЛОНОК ---
    sheet.columns = [
      { header: '№', key: 'index', width: 5 },
      { header: 'Фото', key: 'photo', width: 15 },
      { header: 'Наименование (RU)', key: 'invoiceName', width: 35 },
      { header: 'Наименование (CN)', key: 'invoiceOriginalName', width: 35 },
      { header: 'Кол-во', key: 'quantity', width: 12 },
      { header: 'Вес (кг)', key: 'weight', width: 12 },
      { header: 'Статус', key: 'status', width: 15 },
      { header: 'Группа', key: 'groupId', width: 15 },
      { header: 'Код ТН ВЭД', key: 'tnvedCode', width: 15 },
      { header: 'Пошлина', key: 'duty', width: 10 },
    ];

    sheet.getRow(1).font = { bold: true, size: 11 };
    sheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' };
    sheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE0E0E0' }
    };

    // 🔥 ИЗБАВЛЯЕМСЯ ОТ ХАРДКОДА IP-АДРЕСА
    // Берем домен из .env (например: APP_URL=https://almaty.262.kz)
    // Если его нет, ставим fallback (замените на ваш реальный боевой домен)
    const baseUrl = process.env.APP_URL || 'http://almaty.262.kz';

    // --- Б. ЗАПОЛНЕНИЕ СТРОК ---
    items.forEach((item, index) => {
      const row = sheet.addRow({
        index: index + 1,
        photo: item.photos && item.photos.length > 0 ? 'Фото' : '-',
        invoiceName: item.invoiceName || '',
        invoiceOriginalName: item.invoiceOriginalName || '',
        quantity: item.quantity || 0,
        weight: item.weight || 0,
        status: item.status,
        groupId: item.groupId ? 'Сборный' : '-',
        tnvedCode: item.tnvedCode || '',
        duty: item.duty || ''
      });

      // Добавляем гиперссылку на фото
      if (item.photos && item.photos.length > 0) {
        let photoPath = item.photos[0];
        if (typeof photoPath !== 'string') photoPath = photoPath.url;

        // Формируем абсолютную ссылку для Excel, так как он открывается вне браузера
        const photoUrl = photoPath.startsWith('http') 
          ? photoPath 
          : `${baseUrl}${photoPath.startsWith('/') ? '' : '/'}${photoPath}`;
            
        row.getCell('photo').value = { text: '📷 Фото', hyperlink: photoUrl };
        row.getCell('photo').font = { color: { argb: 'FF0000FF' }, underline: true };
      }
        
      // Подсветка для сборных грузов
      if (item.groupId) {
        row.getCell('groupId').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF9F2F4' } };
      }
    });

    return items.length + 1; 
  }

  _addCalculationBlock(sheet, startRow) {
      // (Этот блок остался без изменений, так как тут только логика Excel)
      const borderStyle = { style: 'thin' };
      const headerStyle = { bold: true, color: { argb: 'FFFFFFFF' } };
      const fillStyle = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4CAF50' } }; 

      const titleCell = sheet.getCell(`C${startRow}`);
      titleCell.value = "ИТОГО ПО ЗАЯВКЕ";
      titleCell.font = headerStyle;
      titleCell.fill = fillStyle;
      
      sheet.getCell(`C${startRow + 1}`).value = "Общее кол-во:";
      sheet.getCell(`C${startRow + 1}`).font = { bold: true };
      
      const qtyCell = sheet.getCell(`E${startRow + 1}`);
      qtyCell.value = { formula: `SUM(E2:E${startRow - 2})` };
      
      sheet.getCell(`C${startRow + 2}`).value = "Общий вес (кг):";
      sheet.getCell(`C${startRow + 2}`).font = { bold: true };
      
      const weightCell = sheet.getCell(`E${startRow + 2}`);
      weightCell.value = { formula: `SUM(F2:F${startRow - 2})` };
      weightCell.numFmt = '0.000';

      ['C', 'D', 'E'].forEach(col => {
          [0, 1, 2].forEach(offset => {
              const cell = sheet.getCell(`${col}${startRow + offset}`);
              cell.border = { top: borderStyle, left: borderStyle, bottom: borderStyle, right: borderStyle };
          });
      });
  }
}

module.exports = new ExcelWriter();