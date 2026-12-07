require('dotenv').config({ path: require('node:path').resolve(process.cwd(), '.env'), quiet: true });

const http = require('http');
const socketInit = require('./realtime/socket.init');
const prisma = require('../../platform/database/prisma');
const redis = require('../../platform/redis/client');
const { validateEnv } = require('../../platform/http/env');
const { createWebApp } = require('./app');

function startWebApi({ port = Number(process.env.WEB_API_PORT || process.env.APP_PORT || 3000) } = {}) {
  validateEnv('web-api', ['DATABASE_URL', 'JWT_SECRET', 'REDIS_URL']);
  const app = createWebApp();
  const server = http.createServer(app);
  socketInit.init(server);
  server.listen(port, () => console.log(`[web-api] listening on ${port}`));

  const stop = async () => {
    await new Promise(resolve => server.close(resolve));
    await Promise.allSettled([prisma.$disconnect(), redis.quit()]);
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  return { app, server, stop };
}

if (require.main === module) startWebApi();

module.exports = { startWebApi };
