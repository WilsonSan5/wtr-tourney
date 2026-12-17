import type { MatchDTO } from '@wtr-tourney/shared';
import { AppError, toActionError } from '../services/errors.js';
import {
  assignMatchPlayers,
  startTournament,
} from '../services/bracketService.js';
import { listTournamentPlayers } from '../services/lobbyService.js';
import { rooms, type TypedIOServer, type TypedSocket } from './types.js';

export async function notifyAssignedDuels(
  io: TypedIOServer,
  tournamentId: string,
  assignedMatches: MatchDTO[]
): Promise<void> {
  if (assignedMatches.length === 0) return;

  const players = await listTournamentPlayers(tournamentId);
  const nameById = new Map(players.map((p) => [p.id, p.nickname]));

  for (const match of assignedMatches) {
    if (!match.player1Id || !match.player2Id) continue;

    const p1Name = nameById.get(match.player1Id) ?? 'Adversaire';
    const p2Name = nameById.get(match.player2Id) ?? 'Adversaire';

    io.to(rooms.player(match.player1Id)).emit('match:assigned', {
      match,
      opponentName: p2Name,
    });
    io.to(rooms.player(match.player2Id)).emit('match:assigned', {
      match,
      opponentName: p1Name,
    });
  }
}

export function registerBracketHandlers(
  io: TypedIOServer,
  socket: TypedSocket
): void {
  socket.on('admin:start_tournament', async (payload, ack) => {
    try {
      const { tournamentId, playerId, role } = socket.data;
      if (!tournamentId || !playerId || role !== 'ADMIN') {
        throw new AppError(
          'FORBIDDEN',
          'Seul l’administrateur peut lancer le tournoi.'
        );
      }

      const result = await startTournament({
        tournamentId,
        adminPlayerId: playerId,
        mode: payload.mode,
        pairings: payload.pairings,
      });

      io.to(rooms.tournament(tournamentId)).emit(
        'tournament:updated',
        result.tournament
      );
      io.to(rooms.tournament(tournamentId)).emit(
        'bracket:updated',
        result.matches
      );
      io.to(rooms.tournament(tournamentId)).emit(
        'chat:message',
        result.systemMessage
      );

      await notifyAssignedDuels(io, tournamentId, result.assignedMatches);

      ack?.({
        ok: true,
        data: { tournament: result.tournament, matches: result.matches },
      });
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      ack?.({ ok: false, error });
    }
  });

  socket.on('admin:assign_match', async (payload, ack) => {
    try {
      const { tournamentId, playerId, role } = socket.data;
      if (!tournamentId || !playerId || role !== 'ADMIN') {
        throw new AppError(
          'FORBIDDEN',
          'Seul l’administrateur peut modifier un duel.'
        );
      }

      const result = await assignMatchPlayers({
        tournamentId,
        adminPlayerId: playerId,
        matchId: payload.matchId,
        player1Id: payload.player1Id,
        player2Id: payload.player2Id,
      });

      io.to(rooms.tournament(tournamentId)).emit(
        'bracket:updated',
        result.matches
      );

      if (result.becameAssigned) {
        await notifyAssignedDuels(io, tournamentId, [result.match]);
      }

      ack?.({ ok: true, data: { match: result.match } });
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      ack?.({ ok: false, error });
    }
  });
}
