import type { MatchDTO } from '@wtr-tourney/shared';
import { refreshDashboard } from '../services/dashboardService.js';
import { AppError, toActionError } from '../services/errors.js';
import {
  assignMatchPlayers,
  startTournament,
} from '../services/bracketService.js';
import { listTournamentPlayers } from '../services/lobbyService.js';
import { notifyDuelReady } from '../services/matchNotifications.js';
import {
  parseAssignMatch,
  parseStartTournament,
  safeAck,
} from './payloadValidation.js';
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
    // En plus du WebSocket (page du salon), le SSE prévient sur toutes les pages.
    void notifyDuelReady(match);
  }
}

export function registerBracketHandlers(
  io: TypedIOServer,
  socket: TypedSocket
): void {
  socket.on('admin:start_tournament', async (payload, ack) => {
    const reply = safeAck(ack);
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
        ...parseStartTournament(payload),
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

      reply?.({
        ok: true,
        data: { tournament: result.tournament, matches: result.matches },
      });
      refreshDashboard();
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      reply?.({ ok: false, error });
    }
  });

  socket.on('admin:assign_match', async (payload, ack) => {
    const reply = safeAck(ack);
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
        ...parseAssignMatch(payload),
      });

      io.to(rooms.tournament(tournamentId)).emit(
        'bracket:updated',
        result.matches
      );

      if (result.becameAssigned) {
        await notifyAssignedDuels(io, tournamentId, [result.match]);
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
