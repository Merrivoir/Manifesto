const prisma = require('../../../platform/database/prisma');

function accessError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function canAccessRequest(user, request) {
  if (!user || !request) return false;
  if (['ADMIN', 'MANAGER'].includes(user.role)) return true;
  if (user.role === 'WORKER') return request.workerId === user.id;
  if (user.role === 'CLIENT') return request.clientId === user.id;
  return false;
}

async function assertRequestAccess(user, requestId, db = prisma) {
  const request = await db.request.findUnique({
    where: { id: Number(requestId) },
    select: {
      id: true,
      status: true,
      authorId: true,
      clientId: true,
      workerId: true
    }
  });

  if (!request) throw accessError('Заявка не найдена', 404);
  if (!canAccessRequest(user, request)) throw accessError('Доступ запрещен', 403);
  return request;
}

async function assertItemAccess(user, itemId, db = prisma) {
  const item = await db.requestItem.findUnique({
    where: { id: Number(itemId) },
    include: {
      request: {
        select: {
          id: true,
          status: true,
          authorId: true,
          clientId: true,
          workerId: true
        }
      }
    }
  });

  if (!item) throw accessError('Позиция не найдена', 404);
  if (!canAccessRequest(user, item.request)) throw accessError('Доступ запрещен', 403);
  return item;
}

module.exports = { canAccessRequest, assertRequestAccess, assertItemAccess };
