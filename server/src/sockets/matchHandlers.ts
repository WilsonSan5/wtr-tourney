import { refreshDashboard } from '../services/dashboardService.js';
import { AppError, toActionError } from '../services/errors.js';
import {
  notifyMatchContested,
  notifyMatchFinalized,
  notifyMatchReported,
  notifyMatchReset,
} from '../services/matchNotifications.js';
import {
  contestMatchResult,
  reportMatchResult,
  resolveDispute,
  validateMatchResult,
  type FinalizeMatchOutput,
} from '../services/matchService.js';
import { notifyAssignedDuels } from './bracketHandlers.js';
import {
  parseMatchContest,
  parseMatchId,
  parseMatchReport,
  parseResolveDispute,
  safeAck,
} from './payloadValidation.js';
import { rooms, type TypedIOServer, type TypedSocket } from './types.js';

async function broadcastFinalizedMatch(
  io: TypedIOServer,
  tournamentId: string,
  result: FinalizeMatchOutput
): Promise<void> {
  io.to(rooms.tournament(tournamentId)).emit('bracket:updated', result.matches);
  io.to(rooms.tournament(tournamentId)).emit('players:updated', result.players);

  for (const msg of result.systemMessages) {
    io.to(rooms.tournament(tournamentId)).emit('chat:message', msg);
  }

  if (result.updatedTournament) {
    io.to(rooms.tournament(tournamentId)).emit(
      'tournament:updated',
      result.updatedTournament
    );
  }

  // Avant l'annonce du duel suivant, pour garder l'ordre des notifications.
  await notifyMatchFinalized(result);

  if (result.newlyAssignedMatch) {
    await notifyAssignedDuels(io, tournamentId, [result.newlyAssignedMatch]);
  }
}

export function registerMatchHandlers(
  io: TypedIOServer,
  socket: TypedSocket
): void {
  socket.on('match:report', async (payload, ack) => {
    const reply = safeAck(ack);
    try {
      const { tournamentId, playerId } = socket.data;
      if (!tournamentId || !playerId) {
        throw new AppError('UNAUTHORIZED', 'Vous devez rejoindre un salon.');
      }

      const result = await reportMatchResult({
        tournamentId,
        playerId,
        ...parseMatchReport(payload),
      });

      io.to(rooms.tournament(tournamentId)).emit(
        'bracket:updated',
        result.matches
      );
      reply?.({ ok: true, data: { match: result.match } });
      refreshDashboard();
      void notifyMatchReported(result.match);
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      reply?.({ ok: false, error });
    }
  });

  socket.on('match:validate', async (payload, ack) => {
    const reply = safeAck(ack);
    try {
      const { tournamentId, playerId } = socket.data;
      if (!tournamentId || !playerId) {
        throw new AppError('UNAUTHORIZED', 'Vous devez rejoindre un salon.');
      }

      const result = await validateMatchResult({
        tournamentId,
        playerId,
        ...parseMatchId(payload),
      });

      await broadcastFinalizedMatch(io, tournamentId, result);
      reply?.({ ok: true, data: { match: result.match } });
      refreshDashboard();
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      reply?.({ ok: false, error });
    }
  });

  socket.on('match:contest', async (payload, ack) => {
    const reply = safeAck(ack);
    try {
      const { tournamentId, playerId } = socket.data;
      if (!tournamentId || !playerId) {
        throw new AppError('UNAUTHORIZED', 'Vous devez rejoindre un salon.');
      }

      const result = await contestMatchResult({
        tournamentId,
        playerId,
        ...parseMatchContest(payload),
      });

      io.to(rooms.tournament(tournamentId)).emit(
        'bracket:updated',
        result.matches
      );
      io.to(rooms.tournament(tournamentId)).emit(
        'chat:message',
        result.systemMessage
      );
      // Remontée temps réel vers l'administrateur du salon
      io.to(rooms.admin(tournamentId)).emit('dispute:created', {
        match: result.match,
      });

      reply?.({ ok: true, data: { match: result.match } });
      refreshDashboard();
      void notifyMatchContested(result.match);
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      reply?.({ ok: false, error });
    }
  });

  socket.on('admin:resolve_dispute', async (payload, ack) => {
    const reply = safeAck(ack);
    try {
      const { tournamentId, playerId, role } = socket.data;
      if (!tournamentId || !playerId || role !== 'ADMIN') {
        throw new AppError(
          'FORBIDDEN',
          'Seul l’administrateur peut arbitrer un duel.'
        );
      }

      const result = await resolveDispute({
        tournamentId,
        adminPlayerId: playerId,
        ...parseResolveDispute(payload),
      });

      if (result.kind === 'RESET') {
        io.to(rooms.tournament(tournamentId)).emit(
          'bracket:updated',
          result.matches
        );
        io.to(rooms.tournament(tournamentId)).emit(
          'chat:message',
          result.systemMessage
        );
        void notifyMatchReset(result.match);
      } else {
        await broadcastFinalizedMatch(io, tournamentId, result);
      }

      reply?.({ ok: true, data: { match: result.match } });
      refreshDashboard();
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      reply?.({ ok: false, error });
    }
  });
}
