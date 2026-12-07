const prisma = require('../database/prisma');

async function databaseHealth() {
  const startedAt = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { status: 'up', latencyMs: Date.now() - startedAt };
  } catch (error) {
    return { status: 'down', latencyMs: Date.now() - startedAt, error: error.message };
  }
}

module.exports = { databaseHealth };
