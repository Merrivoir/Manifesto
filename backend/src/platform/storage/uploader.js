const multer = require('multer');
const path = require('path');
const fs = require('fs');

// 1. Создаем кастомный движок (Storage Engine) для прямой потоковой загрузки в MinIO
class MinioStorage {
  constructor(subfolder) {
    this.subfolder = subfolder;
    const { minioClient } = require('./minio.client'); 
    this.minioClient = minioClient;
    this.bucketName = process.env.MINIO_BUCKET_NAME || 'czh-uploads';
  }

  _handleFile(req, file, cb) {
    // 🔴 ЛОГ 1: Сюда Multer заходит, только если имя поля совпало и фильтр пропустил
    console.log(`[MinioStorage] 🟢 ПОЙМАЛ ФАЙЛ В ПОТОК! Поле: "${file.fieldname}", Имя: "${file.originalname}"`);
    
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname);
    const filename = `${this.subfolder}/${uniqueSuffix}${ext}`;

    console.log(`[MinioStorage] ⏳ Начинаю выгрузку в MinIO: ${filename}`);

    this.minioClient.putObject(this.bucketName, filename, file.stream, (err, objInfo) => {
      if (err) {
        console.error('[MinIO] ❌ Ошибка загрузки файла:', err);
        return cb(err);
      }
      
      console.log(`[MinIO] ✅ Успешно загружен: ${filename}`);
      cb(null, {
        path: `/${this.bucketName}/${filename}`,
        filename: filename,
        destination: this.bucketName
      });
    });
  }

  _removeFile(req, file, cb) {
    this.minioClient.removeObject(this.bucketName, file.filename, cb);
  }
}

// 2. Функция-генератор (Factory)
const createUploader = (subfolder, options = {}) => {
  let storage;

  // Если это папка для временных импортов — ВСЕГДА используем локальный диск
  const isTempFolder = subfolder === 'temp_imports';

  // --- УМНЫЙ РУБИЛЬНИК ОКРУЖЕНИЙ ---
  // Используем MinIO только если он включен в .env И это не временная папка
  if (process.env.STORAGE_PROVIDER === 'minio' && !isTempFolder) {
    
    console.log(`[Multer] Подключен MinIO Storage для: ${subfolder}`);
    storage = new MinioStorage(subfolder);
    
  } else {
    
    console.log(`[Multer] Подключен Local Disk Storage для: ${subfolder}`);
    const uploadPath = path.join(process.cwd(), 'uploads', subfolder);
    
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }

    storage = multer.diskStorage({
      destination: (req, file, cb) => cb(null, uploadPath),
      filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname);
        cb(null, uniqueSuffix + ext);
      }
    });
  }

  // 3. Фильтр и лимиты (Общие для обоих вариантов хранилищ)
  return multer({
    storage: storage,
    limits: {
      fileSize: options.fileSize || 1000 * 1024 * 1024,
    },
    fileFilter: (req, file, cb) => {
      // 🔴 ЛОГ 2: Сюда файл попадает самым первым (если имя поля совпало)
      console.log(`[Multer Filter] 🔍 Проверка файла... Поле: "${file.fieldname}", Имя: "${file.originalname}", Mimetype: "${file.mimetype}"`);
      
      const allowedTypes = options.allowedMimeTypes || [
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // .xlsx
        'application/vnd.ms-excel', // .xls
        'image/jpeg',
        'image/png',
        'image/webp'
      ];
      
      if (allowedTypes.includes(file.mimetype)) {
        cb(null, true);
      } else if (options.strictMimeTypes) {
        cb(new multer.MulterError('LIMIT_UNEXPECTED_FILE', file.fieldname));
      } else {
        console.warn(`[Multer Filter] ⚠️ ВНИМАНИЕ: Неизвестный формат файла: ${file.mimetype}`);
        cb(null, true); // Пока оставляем пропуск всех файлов для тестов
      }
    }
  });
};

module.exports = createUploader;
