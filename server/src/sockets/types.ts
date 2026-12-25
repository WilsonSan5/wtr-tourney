import type { Server, Socket } from 'socket.io';
import type {
  ClientToServerEvents,
  PlayerRole,
  ServerToClientEvents,
  UserDTO,
} from '@wtr-tourney/shared';

export interface SocketSessionData {
  /** Compte connecté, fixé au handshake (voir socketAuth.ts). */
  user?: UserDTO;
  tournamentId?: string;
  tournamentCode?: string;
  playerId?: string;
  role?: PlayerRole;
}

export type TypedIOServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketSessionData
>;

export type TypedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketSessionData
>;

export const rooms = {
  tournament: (tournamentId: string) => `tournament:${tournamentId}`,
  player: (playerId: string) => `player:${playerId}`,
  admin: (tournamentId: string) => `admin:${tournamentId}`,
};
