import { AppError, toActionError } from '../services/errors.js';
import {
  contestMatchResult,
  reportMatchResult,
  resolveDispute,
  validateMatchResult,
  type FinalizeMatchOutput,
} from '../services/matchService.js';
import { notifyAssignedDuels } from './bracketHandlers.js';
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

  if (result.newlyAssignedMatch) {
    await notifyAssignedDuels(io, tournamentId, [result.newlyAssignedMatch]);
  }
}

export function registerMatchHandlers(
  io: TypedIOServer,
  socket: TypedSocket
): void {
  socket.on('match:report', async (payload, ack) => {
    try {
      const { tournamentId, playerId } = socket.data;
      if (!tournamentId || !playerId) {
        throw new AppError('UNAUTHORIZED', 'Vous devez rejoindre un salon.');
      }

      const result = await reportMatchResult({
        tournamentId,
        playerId,
        matchId: payload.matchId,
        winnerId: payload.winnerId,
        scoreP1: payload.scoreP1,
        scoreP2: payload.scoreP2,
      });

      io.to(rooms.tournament(tournamentId)).emit(
        'bracket:updated',
        result.matches
      );
      ack?.({ ok: true, data: { match: result.match } });
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      ack?.({ ok: false, error });
    }
  });

  socket.on('match:validate', async (payload, ack) => {
    try {
      const { tournamentId, playerId } = socket.data;
      if (!tournamentId || !playerId) {
        throw new AppError('UNAUTHORIZED', 'Vous devez rejoindre un salon.');
      }

      const result = await validateMatchResult({
        tournamentId,
        playerId,
        matchId: payload.matchId,
      });

      await broadcastFinalizedMatch(io, tournamentId, result);
      ack?.({ ok: true, data: { match: result.match } });
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      ack?.({ ok: false, error });
    }
  });

  socket.on('match:contest', async (payload, ack) => {
    try {
      const { tournamentId, playerId } = socket.data;
      if (!tournamentId || !playerId) {
        throw new AppError('UNAUTHORIZED', 'Vous devez rejoindre un salon.');
      }

      const result = await contestMatchResult({
        tournamentId,
        playerId,
        matchId: payload.matchId,
        reason: payload.reason,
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

      ack?.({ ok: true, data: { match: result.match } });
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      ack?.({ ok: false, error });
    }
  });

  socket.on('admin:resolve_dispute', async (payload, ack) => {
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
        matchId: payload.matchId,
        action: payload.action,
        winnerId: payload.winnerId,
        scoreP1: payload.scoreP1,
        scoreP2: payload.scoreP2,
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
      } else {
        await broadcastFinalizedMatch(io, tournamentId, result);
      }

      ack?.({ ok: true, data: { match: result.match } });
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      ack?.({ ok: false, error });
    }
  });
}
