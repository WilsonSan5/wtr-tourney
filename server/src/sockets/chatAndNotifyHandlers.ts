import { refreshDashboard } from '../services/dashboardService.js';
import { AppError, toActionError } from '../services/errors.js';
import { ChatRateLimiter, sendChatMessage } from '../services/chatService.js';
import { createAdminNotification } from '../services/notificationService.js';
import { notificationHub } from '../sse/notificationHub.js';
import { rooms, type TypedIOServer, type TypedSocket } from './types.js';

const chatRateLimiter = new ChatRateLimiter();

export function registerChatAndNotifyHandlers(
  io: TypedIOServer,
  socket: TypedSocket
): void {
  socket.on('chat:send', async (payload, ack) => {
    try {
      const { tournamentId, playerId } = socket.data;
      if (!tournamentId || !playerId) {
        throw new AppError('UNAUTHORIZED', 'Vous devez rejoindre un salon.');
      }

      chatRateLimiter.check(socket.id);

      const message = await sendChatMessage({
        tournamentId,
        playerId,
        content: payload.content,
      });

      io.to(rooms.tournament(tournamentId)).emit('chat:message', message);
      ack?.({ ok: true, data: { message } });
      refreshDashboard();
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      ack?.({ ok: false, error });
    }
  });

  socket.on('admin:notify', async (payload, ack) => {
    try {
      const { tournamentId, playerId, role } = socket.data;
      if (!tournamentId || !playerId || role !== 'ADMIN') {
        throw new AppError(
          'FORBIDDEN',
          'Seul l’administrateur peut diffuser des notifications.'
        );
      }

      const { notification, tournamentCode } = await createAdminNotification({
        tournamentId,
        adminPlayerId: playerId,
        level: payload.level,
        message: payload.message,
      });

      // Diffusion vers tous les clients du salon via le flux SSE dédié
      notificationHub.broadcast(tournamentCode, notification);

      ack?.({ ok: true, data: { notification } });
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      ack?.({ ok: false, error });
    }
  });

  socket.on('disconnect', () => {
    chatRateLimiter.clear(socket.id);
  });
}
