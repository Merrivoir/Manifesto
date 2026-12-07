let io = null;

function setIO(instance) {
  io = instance;
  return io;
}

function getIO() {
  if (!io) throw new Error('Socket.io is not initialized');
  return io;
}

function clearIO() {
  io = null;
}

module.exports = { setIO, getIO, clearIO };
