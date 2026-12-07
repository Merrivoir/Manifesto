const { PrismaClient } = require('@prisma/client');

// Глобальная переменная нужна, чтобы при перезагрузках (hot-reload) не плодить соединения
const prisma = global.prisma || new PrismaClient();

if (process.env.NODE_ENV !== 'production') {
  global.prisma = prisma;
}

module.exports = prisma;