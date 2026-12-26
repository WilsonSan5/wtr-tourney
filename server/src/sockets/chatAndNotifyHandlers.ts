import { refreshDashboard } from '../services/dashboardService.js';
import { AppError, toActionError } from '../services/errors.js';
import { ChatRateLimiter, sendChatMessage } from '../services/chatService.js';
import { createAdminNotification } from '../services/notificationService.js';
import { notificationHub } from '../sse/notificationHub.js';
import { parseAdminNotification, parseChatMessage, safeAck } from './payloadValidation.js';
import { rooms, type TypedIOServer, type TypedSocket } from './types.js';

const chatRateLimiter = new ChatRateLimiter();

export function registerChatAndNotifyHandlers(
  io: TypedIOServer,
  socket: TypedSocket
): void {
  socket.on('chat:send', async (payload, ack) => {
    const reply = safeAck(ack);
    try {
      const { tournamentId, playerId } = socket.data;
      if (!tournamentId || !playerId) {
        throw new AppError('UNAUTHORIZED', 'Vous devez rejoindre un salon.');
      }

      const { content } = parseChatMessage(payload);
      // Par joueur et non par socket : un F5 ne remet pas le compteur à zéro.
      chatRateLimiter.check(playerId);

      const message = await sendChatMessage({
        tournamentId,
        playerId,
        content,
      });

      io.to(rooms.tournament(tournamentId)).emit('chat:message', message);
      reply?.({ ok: true, data: { message } });
      refreshDashboard();
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      reply?.({ ok: false, error });
    }
  });

  socket.on('admin:notify', async (payload, ack) => {
    const reply = safeAck(ack);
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
        ...parseAdminNotification(payload),
      });

      // Diffusion vers tous les clients du salon via le flux SSE dédié
      notificationHub.broadcast(tournamentCode, notification);

      reply?.({ ok: true, data: { notification } });
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      reply?.({ ok: false, error });
    }
  });
}
