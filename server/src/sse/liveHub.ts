import type { Response } from 'express';
import type { LiveStreamEvents, UserDTO } from '@wtr-tourney/shared';
import { openSseStream, writeFrame } from './sseStream.js';

interface LiveClient {
  res: Response;
  user: UserDTO;
  sessionId: string;
}

/** Flux SSE ouverts sur `/api/stream` : un par onglet connecté au site. */
class LiveHub {
  private readonly clients = new Set<LiveClient>();

  /** Ouvre le flux ; `onClose` est appelé quand l'onglet se ferme. */
  open(res: Response, user: UserDTO, sessionId: string, onClose: () => void): LiveClient {
    const client = { res, user, sessionId };
    this.clients.add(client);
    openSseStream(res, () => {
      this.clients.delete(client);
      onClose();
    });
    return client;
  }

  send<E extends keyof LiveStreamEvents>(
    clients: Iterable<LiveClient>,
    event: E,
    data: LiveStreamEvents[E]
  ): void {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const { res } of clients) writeFrame(res, frame);
  }

  all(): LiveClient[] {
    return [...this.clients];
  }

  ofUser(userId: string): LiveClient[] {
    return this.all().filter((c) => c.user.id === userId);
  }

  admins(): LiveClient[] {
    return this.all().filter((c) => c.user.role === 'ADMIN');
  }

  /** Un compte ouvert dans plusieurs onglets ne compte qu'une fois. */
  connectedUserCount(): number {
    return new Set(this.all().map((c) => c.user.id)).size;
  }

  /** Déconnexion : ferme les flux de cette session dans tous les onglets. */
  closeSession(sessionId: string): void {
    for (const client of this.all()) {
      if (client.sessionId === sessionId) client.res.end();
    }
  }

  /** Arrêt du serveur : termine tous les flux. */
  closeAll(): void {
    for (const { res } of this.all()) res.end();
  }
}

export const liveHub = new LiveHub();
