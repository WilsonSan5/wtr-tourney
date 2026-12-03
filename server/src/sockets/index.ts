import type { Server } from 'socket.io';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '@wtr-tourney/shared';

export type TypedIOServer = Server<ClientToServerEvents, ServerToClientEvents>;

export function registerSocketHandlers(io: TypedIOServer): void {
  io.on('connection', (socket) => {
    console.log(`[WS] Client connecté : ${socket.id}`);

    // TODO: brancher les handlers métier :
    // - lobby (tournament:create, tournament:join)
    // - bracket & admin (admin:start_tournament, admin:assign_match, admin:resolve_dispute, admin:notify -> notificationHub.broadcast)
    // - matchs (match:report, match:validate, match:contest)
    // - chat (chat:send)

    socket.on('disconnect', (reason) => {
      console.log(`[WS] Client déconnecté : ${socket.id} (${reason})`);
    });
  });
}
