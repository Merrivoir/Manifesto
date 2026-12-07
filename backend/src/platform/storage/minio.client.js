const Minio = require('minio');

// Инициализируем клиента, используя переменные из .env
const minioClient = new Minio.Client({
  endPoint: process.env.MINIO_ENDPOINT || '192.168.123.227', // IP вашего сервера MinIO
  port: parseInt(process.env.MINIO_PORT) || 9000,            // Стандартный порт
  useSSL: false,                                             // Локально работаем без HTTPS
  accessKey: process.env.MINIO_ACCESS_KEY,                   // Ваш логин (minioadmin)
  secretKey: process.env.MINIO_SECRET_KEY                    // Ваш пароль (fynbdbhec)
});

module.exports = { minioClient };