import type { Response } from 'express';
import type { LiveStreamEvents, UserDTO } from '@wtr-tourney/shared';

const HEARTBEAT_INTERVAL_MS = 25_000;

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
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    // En cas de coupure, EventSource se reconnecte tout seul après 3 s.
    res.write('retry: 3000\n\n');

    const client = { res, user, sessionId };
    this.clients.add(client);

    // Un commentaire régulier évite qu'un proxy coupe une connexion inactive.
    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_INTERVAL_MS);
    res.on('close', () => {
      clearInterval(heartbeat);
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
    for (const { res } of clients) {
      if (!res.writableEnded) res.write(frame);
    }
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
}

export const liveHub = new LiveHub();
