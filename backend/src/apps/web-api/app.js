const { createBaseApp } = require('../../platform/http/create-base-app');
const { notFound, errorHandler } = require('../../platform/http/error-handler');
const { databaseHealth } = require('../../platform/observability/health');
const router = require('./router');

function createWebApp() {
  const extraOrigins = String(process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);

  const app = createBaseApp({
    allowedOrigins: ['https://262.kz', 'https://www.262.kz', ...extraOrigins],
    serviceName: 'web-api',
  });
  app.get('/healthz', async (req, res) => {
    const database = await databaseHealth();
    res.status(database.status === 'up' ? 200 : 503).json({ service: 'web-api', database });
  });
  app.use('/api/v1', router);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createWebApp };
