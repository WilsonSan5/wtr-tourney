import type { PlayerRole } from '@wtr-tourney/shared';
import { toActionError } from '../services/errors.js';
import {
  createTournament,
  joinTournament,
  kickPlayer,
  listTournamentPlayers,
  setPlayerOnlineStatus,
} from '../services/lobbyService.js';
import { getTournamentSnapshot } from '../services/mappers.js';
import { rooms, type TypedIOServer, type TypedSocket } from './types.js';

const activeSocketsByPlayer = new Map<string, Set<string>>();

async function detachSocketFromCurrentSession(
  io: TypedIOServer,
  socket: TypedSocket
): Promise<void> {
  const { tournamentId, playerId, role } = socket.data;
  if (!tournamentId || !playerId) return;

  await socket.leave(rooms.tournament(tournamentId));
  await socket.leave(rooms.player(playerId));
  if (role === 'ADMIN') {
    await socket.leave(rooms.admin(tournamentId));
  }

  const sockets = activeSocketsByPlayer.get(playerId);
  if (sockets) {
    sockets.delete(socket.id);
    if (sockets.size === 0) {
      activeSocketsByPlayer.delete(playerId);
      try {
        const players = await setPlayerOnlineStatus(tournamentId, playerId, false);
        io.to(rooms.tournament(tournamentId)).emit('players:updated', players);
      } catch (err) {
        console.error('[WS] Erreur mise hors ligne:', err);
      }
    }
  }

  socket.data = {};
}

async function attachSocketToSession(
  io: TypedIOServer,
  socket: TypedSocket,
  session: {
    tournamentId: string;
    tournamentCode: string;
    playerId: string;
    role: PlayerRole;
  }
): Promise<void> {
  if (
    socket.data.playerId &&
    (socket.data.playerId !== session.playerId ||
      socket.data.tournamentId !== session.tournamentId)
  ) {
    await detachSocketFromCurrentSession(io, socket);
  }

  socket.data = session;

  await socket.join(rooms.tournament(session.tournamentId));
  await socket.join(rooms.player(session.playerId));
  if (session.role === 'ADMIN') {
    await socket.join(rooms.admin(session.tournamentId));
  }

  let sockets = activeSocketsByPlayer.get(session.playerId);
  if (!sockets) {
    sockets = new Set<string>();
    activeSocketsByPlayer.set(session.playerId, sockets);
  }
  sockets.add(socket.id);
}

export function registerLobbyHandlers(
  io: TypedIOServer,
  socket: TypedSocket
): void {
  socket.on('tournament:create', async (payload, ack) => {
    try {
      const { tournament, admin } = await createTournament(payload);

      await attachSocketToSession(io, socket, {
        tournamentId: tournament.id,
        tournamentCode: tournament.code,
        playerId: admin.id,
        role: admin.role,
      });

      const snapshot = await getTournamentSnapshot(tournament.id, admin.id);
      socket.emit('tournament:state', snapshot);

      ack?.({
        ok: true,
        data: { code: tournament.code, sessionToken: admin.sessionToken },
      });
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      ack?.({ ok: false, error });
    }
  });

  socket.on('tournament:join', async (payload, ack) => {
    try {
      const { tournament, player } = await joinTournament(payload);

      await attachSocketToSession(io, socket, {
        tournamentId: tournament.id,
        tournamentCode: tournament.code,
        playerId: player.id,
        role: player.role,
      });

      const snapshot = await getTournamentSnapshot(tournament.id, player.id);
      socket.emit('tournament:state', snapshot);

      // Mettre à jour la liste de présence pour tout le salon
      const players = await listTournamentPlayers(tournament.id);
      io.to(rooms.tournament(tournament.id)).emit('players:updated', players);

      ack?.({ ok: true, data: snapshot });
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      ack?.({ ok: false, error });
    }
  });

  socket.on('admin:kick_player', async (payload, ack) => {
    try {
      const { tournamentId, playerId } = socket.data;
      if (!tournamentId || !playerId) {
        throw new Error('Non authentifié dans un salon.');
      }

      const { players } = await kickPlayer(
        tournamentId,
        playerId,
        payload.playerId
      );

      // Notifier le joueur expulsé et nettoyer ses rooms
      io.to(rooms.player(payload.playerId)).emit('player:kicked', {
        reason: 'Vous avez été retiré du salon par l’administrateur.',
      });

      const targetSocketIds = activeSocketsByPlayer.get(payload.playerId);
      if (targetSocketIds) {
        for (const sid of targetSocketIds) {
          const targetSocket = io.sockets.sockets.get(sid);
          if (targetSocket) {
            await targetSocket.leave(rooms.tournament(tournamentId));
            await targetSocket.leave(rooms.player(payload.playerId));
            targetSocket.data = {};
          }
        }
        activeSocketsByPlayer.delete(payload.playerId);
      }

      io.to(rooms.tournament(tournamentId)).emit('players:updated', players);
      ack?.({ ok: true, data: { playerId: payload.playerId } });
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      ack?.({ ok: false, error });
    }
  });

  socket.on('disconnect', () => {
    void detachSocketFromCurrentSession(io, socket);
  });
}
