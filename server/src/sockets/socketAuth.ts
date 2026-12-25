import { readSessionId } from '../http/sessionCookie.js';
import { getSessionUser } from '../services/authService.js';
import type { TypedIOServer } from './types.js';

/** Refuse le handshake WebSocket si le cookie de session n'est pas valide. */
export function requireAuthenticatedSockets(io: TypedIOServer): void {
  io.use(async (socket, next) => {
    try {
      const user = await getSessionUser(readSessionId(socket.handshake.headers.cookie));
      if (!user) return next(new Error('UNAUTHORIZED'));
      socket.data.user = user;
      next();
    } catch (err) {
      console.error('[WS] Erreur authentification :', err);
      next(new Error('INTERNAL_ERROR'));
    }
  });
}
