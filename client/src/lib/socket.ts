import { io, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '@wtr-tourney/shared';

export type TypedClientSocket = Socket<
  ServerToClientEvents,
  ClientToServerEvents
>;

export const socket: TypedClientSocket = io({
  transports: ['websocket'],
  autoConnect: false,
});
