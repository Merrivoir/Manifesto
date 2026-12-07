const path = require('path');
const express = require('express');
const cors = require('cors');

const DEFAULT_ORIGINS = ['https://262.kz', 'https://del.262.kz'];

function isLocalOrigin(origin) {
  return /https?:\/\/localhost(:\d+)?$/.test(origin)
    || /https?:\/\/127\.0\.0\.1(:\d+)?$/.test(origin);
}

function createCorsMiddleware(allowedOrigins = DEFAULT_ORIGINS) {
  return cors({
    origin(origin, callback) {
      if (!origin || origin === 'null' || isLocalOrigin(origin) || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      const error = new Error(`Not allowed by CORS: ${origin}`);
      error.code = 'CORS_ORIGIN_DENIED';
      error.status = 403;
      return callback(error);
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept'],
    exposedHeaders: ['Content-Disposition'],
    credentials: true,
    optionsSuccessStatus: 200,
  });
}

function createBaseApp({
  allowedOrigins,
  corsBypass = () => false,
  serviceName,
  jsonBodyLimits = {},
  rawBodyPrefixes = []
} = {}) {
  const app = express();
  const defaultCors = createCorsMiddleware(allowedOrigins);
  const captureRawBody = Array.isArray(rawBodyPrefixes) && rawBodyPrefixes.length > 0;

  app.disable('x-powered-by');
  if (serviceName) {
    app.use((req, res, next) => {
      res.setHeader('X-CZH-Service', serviceName);
      next();
    });
  }
  // Для подписанных webhook (HMAC по телу) сохраняем сырой буфер ещё на этапе
  // JSON-парсинга: после express.json исходные байты недоступны. Буфер
  // захватывается только для явно перечисленных путей — для остальных
  // запросов поведение не меняется и память не удерживается.
  for (const [prefix, limit] of Object.entries(jsonBodyLimits)) app.use(prefix, express.json({ limit }));
  app.use(express.json({
    limit: '50mb',
    ...(captureRawBody ? {
      verify(req, _res, buf) {
        if (!buf || !buf.length) return;
        const pathname = String(req.url || '').split('?')[0];
        if (rawBodyPrefixes.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
          req.rawBody = buf;
        }
      }
    } : {})
  }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));
  app.use((req, res, next) => (corsBypass(req) ? next() : defaultCors(req, res, next)));
  app.options('*', (req, res, next) => (corsBypass(req) ? next() : defaultCors(req, res, next)));
  app.use('/uploads', express.static(path.resolve(process.env.UPLOADS_DIR || 'uploads')));

  return app;
}

module.exports = { createBaseApp, createCorsMiddleware };
