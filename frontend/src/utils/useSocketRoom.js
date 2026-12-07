import { useEffect } from 'react';

export const useSocketRoom = (socket, roomId) => {
  useEffect(() => {
    if (!socket || !roomId) return;

    const join = () => {
      console.log(`🔌 Joining: ${roomId}`);
      socket.emit('join_room', roomId);
    };

    if (socket.connected) join();

    socket.on('connect', join);

    return () => {
      console.log(`🚪 Leaving: ${roomId}`);
      socket.emit('leave_room', roomId);
      socket.off('connect', join);
    };
  }, [socket, roomId]);
};