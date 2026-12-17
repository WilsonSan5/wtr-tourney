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

export function ensureSocketConnected(timeoutMs = 5000): Promise<void> {
  if (socket.connected) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('Impossible de joindre le serveur WebSocket.'));
    }, timeoutMs);

    const onConnect = () => {
      cleanup();
      resolve();
    };

    const onConnectError = () => {
      cleanup();
      reject(new Error('Connexion WebSocket refusée par le serveur.'));
    };

    const cleanup = () => {
      window.clearTimeout(timer);
      socket.off('connect', onConnect);
      socket.off('connect_error', onConnectError);
    };

    socket.on('connect', onConnect);
    socket.on('connect_error', onConnectError);
    socket.connect();
  });
}
