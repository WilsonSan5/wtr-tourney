import type { Request, Response } from 'express';
import type { NotificationDTO } from '@wtr-tourney/shared';
import { prisma } from '../db.js';

const HEARTBEAT_INTERVAL_MS = 25_000;

class NotificationHub {
  private readonly channels = new Map<string, Set<Response>>();

  private formatEvent(notification: NotificationDTO): string {
    return (
      `id: ${notification.id}\n` +
      `event: notification\n` +
      `data: ${JSON.stringify(notification)}\n\n`
    );
  }

  async handleStream(req: Request, res: Response): Promise<void> {
    const rawCode = req.params.code;
    const code = (Array.isArray(rawCode) ? rawCode[0] : rawCode)?.trim().toUpperCase();

    if (!code) {
      res.status(400).json({ message: 'Code salon manquant' });
      return;
    }

    // À vérifier avant d'ouvrir le flux : ensuite, le statut 200 est déjà parti.
    const tournament = await prisma.tournament.findUnique({
      where: { code },
      select: { id: true },
    });
    if (!tournament) {
      res.status(404).json({ message: 'Salon introuvable' });
      return;
    }
    if (res.destroyed) return; // onglet fermé pendant la vérification

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    res.write(': connected\n\n');

    let clients = this.channels.get(code);
    if (!clients) {
      clients = new Set<Response>();
      this.channels.set(code, clients);
    }
    clients.add(res);

    // Rejeu des notifications manquées en cas de reconnexion SSE (Last-Event-ID)
    const lastEventIdHeader = req.header('last-event-id');
    const lastEventId = lastEventIdHeader ? Number.parseInt(lastEventIdHeader, 10) : NaN;

    if (!Number.isNaN(lastEventId)) {
      try {
        const missed = await prisma.notification.findMany({
          where: {
            tournamentId: tournament.id,
            id: { gt: lastEventId },
          },
          orderBy: { id: 'asc' },
        });

        for (const item of missed) {
          res.write(
            this.formatEvent({
              id: item.id,
              tournamentId: item.tournamentId,
              level: item.level,
              message: item.message,
              createdAt: item.createdAt.toISOString(),
            })
          );
        }
      } catch (err) {
        console.error('[SSE] Erreur rejeu Last-Event-ID:', err);
      }
    }

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, HEARTBEAT_INTERVAL_MS);

    req.on('close', () => {
      clearInterval(heartbeat);
      clients?.delete(res);
      if (clients && clients.size === 0) {
        this.channels.delete(code);
      }
    });
  }

  broadcast(code: string, notification: NotificationDTO): void {
    const clients = this.channels.get(code.toUpperCase());
    if (!clients || clients.size === 0) return;

    const frame = this.formatEvent(notification);
    for (const res of clients) {
      res.write(frame);
    }
  }
}

export const notificationHub = new NotificationHub();
