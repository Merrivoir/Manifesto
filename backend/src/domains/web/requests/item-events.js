function createItemUpdatedPayload({ itemId, updatedFields = {}, historyEntries = [], progress }) {
  const payload = {
    itemId,
    updatedFields,
    historyEntries: Array.isArray(historyEntries) ? historyEntries : []
  };

  if (progress) payload.progress = progress;
  return payload;
}

function emitItemUpdated(io, rooms, input, { emitLegacy = true } = {}) {
  const payload = createItemUpdatedPayload(input);
  const targetRooms = Array.isArray(rooms) ? rooms.filter(Boolean) : [rooms].filter(Boolean);
  let emitter = io;

  targetRooms.forEach(room => {
    emitter = emitter.to(room);
  });

  emitter.emit('item:updated', payload);

  if (emitLegacy) {
    emitter.emit('item_updated', {
      ...payload,
      newHistoryEntry: payload.historyEntries[0] || null
    });
  }

  return payload;
}

module.exports = { createItemUpdatedPayload, emitItemUpdated };
