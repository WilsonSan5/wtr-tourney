import type { ServerOptions } from 'socket.io';
import { registerLobbyHandlers } from './lobbyHandlers.js';
import { registerBracketHandlers } from './bracketHandlers.js';
import { registerMatchHandlers } from './matchHandlers.js';
import { registerChatAndNotifyHandlers } from './chatAndNotifyHandlers.js';
import { requireAuthenticatedSockets } from './socketAuth.js';
import type { TypedIOServer } from './types.js';

export type { SocketSessionData, TypedIOServer, TypedSocket } from './types.js';

export const SOCKET_OPTIONS = {
  transports: ['websocket'], // pas de long polling
  // Après une coupure de moins de 2 minutes, Socket.IO restaure les rooms du
  // client et lui renvoie les événements manqués.
  connectionStateRecovery: {
    maxDisconnectionDuration: 2 * 60 * 1000,
    skipMiddlewares: false, // la session du compte est revérifiée
  },
} satisfies Partial<ServerOptions>;

export function registerSocketHandlers(io: TypedIOServer): void {
  requireAuthenticatedSockets(io);

  io.on('connection', (socket) => {
    console.log(`[WS] Client connecté : ${socket.id}`);

    registerLobbyHandlers(io, socket);
    registerBracketHandlers(io, socket);
    registerMatchHandlers(io, socket);
    registerChatAndNotifyHandlers(io, socket);

    socket.on('disconnect', (reason) => {
      console.log(`[WS] Client déconnecté : ${socket.id} (${reason})`);
    });
  });
}
