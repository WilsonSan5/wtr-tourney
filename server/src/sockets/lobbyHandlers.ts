import type { PlayerRole } from '@wtr-tourney/shared';
import { refreshDashboard } from '../services/dashboardService.js';
import { AppError, toActionError } from '../services/errors.js';
import {
  createTournament,
  isRegisteredPlayer,
  joinTournament,
  kickPlayer,
} from '../services/lobbyService.js';
import { getTournamentSnapshot } from '../services/mappers.js';
import { notifyUser } from '../services/userNotificationService.js';
import {
  parseCreateTournament,
  parseJoinTournament,
  parseKickPlayer,
  safeAck,
} from './payloadValidation.js';
import {
  addPlayerSocket,
  forgetPlayer,
  publishPresence,
  removePlayerSocket,
  socketIdsOf,
} from './presence.js';
import { rooms, type TypedIOServer, type TypedSocket } from './types.js';

const KICKED_REASON = 'Vous avez été retiré du salon par l’administrateur.';

/** Sort le socket du salon ; le compte connecté, lui, est conservé. */
async function leaveRooms(socket: TypedSocket): Promise<void> {
  const { user, tournamentId, playerId } = socket.data;
  socket.data = { user };
  if (!tournamentId || !playerId) return;

  await socket.leave(rooms.tournament(tournamentId));
  await socket.leave(rooms.player(playerId));
  await socket.leave(rooms.admin(tournamentId));
}

async function detachSocketFromCurrentSession(
  io: TypedIOServer,
  socket: TypedSocket
): Promise<void> {
  const { tournamentId, playerId } = socket.data;
  await leaveRooms(socket);
  if (tournamentId && playerId) {
    removePlayerSocket(io, tournamentId, playerId, socket.id);
  }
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
  if (socket.data.playerId && socket.data.playerId !== session.playerId) {
    await detachSocketFromCurrentSession(io, socket);
  }

  socket.data = { user: socket.data.user, ...session };

  await socket.join(rooms.tournament(session.tournamentId));
  await socket.join(rooms.player(session.playerId));
  if (session.role === 'ADMIN') {
    await socket.join(rooms.admin(session.tournamentId));
  }

  addPlayerSocket(session.playerId, socket.id);
  // Onglet fermé pendant la requête : `disconnect` est déjà passé.
  if (!socket.connected) {
    removePlayerSocket(io, session.tournamentId, session.playerId, socket.id);
  }
}

/**
 * Après une micro-coupure, Socket.IO a restauré les rooms et renvoyé les
 * événements manqués. Il reste à rétablir la présence, sauf si le joueur a été
 * exclu entre-temps.
 */
async function resumeSession(io: TypedIOServer, socket: TypedSocket): Promise<void> {
  const { tournamentId, playerId } = socket.data;
  if (!tournamentId || !playerId) return;

  addPlayerSocket(playerId, socket.id);
  if (await isRegisteredPlayer(tournamentId, playerId)) {
    await publishPresence(io, tournamentId, playerId);
  } else {
    forgetPlayer(playerId);
    await leaveRooms(socket);
    socket.emit('player:kicked', { reason: KICKED_REASON });
  }
}

export function registerLobbyHandlers(
  io: TypedIOServer,
  socket: TypedSocket
): void {
  if (socket.recovered) {
    resumeSession(io, socket).catch((err) =>
      console.error('[WS] Erreur reprise de session :', err)
    );
  }

  socket.on('tournament:create', async (payload, ack) => {
    const reply = safeAck(ack);
    try {
      const { user } = socket.data;
      if (user?.role !== 'ADMIN') {
        throw new AppError('FORBIDDEN', 'Seul un administrateur peut créer un tournoi.');
      }
      const { tournament, admin } = await createTournament({
        ...parseCreateTournament(payload),
        userId: user.id,
      });

      await attachSocketToSession(io, socket, {
        tournamentId: tournament.id,
        tournamentCode: tournament.code,
        playerId: admin.id,
        role: admin.role,
      });

      const snapshot = await getTournamentSnapshot(tournament.id, admin.id);
      socket.emit('tournament:state', snapshot);

      reply?.({
        ok: true,
        data: { code: tournament.code, sessionToken: admin.sessionToken },
      });
      refreshDashboard();
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      reply?.({ ok: false, error });
    }
  });

  socket.on('tournament:join', async (payload, ack) => {
    const reply = safeAck(ack);
    try {
      const { tournament, player } = await joinTournament({
        ...parseJoinTournament(payload),
        userId: socket.data.user?.id,
      });

      await attachSocketToSession(io, socket, {
        tournamentId: tournament.id,
        tournamentCode: tournament.code,
        playerId: player.id,
        role: player.role,
      });

      // Mettre à jour la liste de présence pour tout le salon
      await publishPresence(io, tournament.id, player.id);

      const snapshot = await getTournamentSnapshot(tournament.id, player.id);
      socket.emit('tournament:state', snapshot);
      reply?.({ ok: true, data: snapshot });
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      reply?.({ ok: false, error });
    }
  });

  socket.on('admin:kick_player', async (payload, ack) => {
    const reply = safeAck(ack);
    try {
      const { tournamentId, playerId } = socket.data;
      if (!tournamentId || !playerId) {
        throw new AppError('UNAUTHORIZED', 'Vous devez rejoindre un salon.');
      }

      const { playerId: targetId } = parseKickPlayer(payload);
      const { players, kickedUserId, tournamentName } = await kickPlayer(
        tournamentId,
        playerId,
        targetId
      );

      // Notifier le joueur expulsé et nettoyer ses rooms
      io.to(rooms.player(targetId)).emit('player:kicked', { reason: KICKED_REASON });
      for (const socketId of socketIdsOf(targetId)) {
        const targetSocket = io.sockets.sockets.get(socketId);
        if (targetSocket) await leaveRooms(targetSocket);
      }
      forgetPlayer(targetId);

      io.to(rooms.tournament(tournamentId)).emit('players:updated', players);
      reply?.({ ok: true, data: { playerId: targetId } });
      refreshDashboard();
      if (kickedUserId) {
        notifyUser(
          kickedUserId,
          tournamentId,
          `L’admin t’a retiré du salon ${tournamentName}.`
        ).catch((err) => console.error('[SSE] Notification non envoyée :', err));
      }
    } catch (err) {
      const error = toActionError(err);
      socket.emit('error:action', error);
      reply?.({ ok: false, error });
    }
  });

  socket.on('disconnect', () => {
    void detachSocketFromCurrentSession(io, socket);
  });
}
