import type { Request, Response } from 'express';
import type { NotificationDTO } from '@wtr-tourney/shared';
import { prisma } from '../db.js';
import { toNotificationDTO } from '../services/mappers.js';
import { openSseStream, writeFrame } from './sseStream.js';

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

    const clients = this.channels.get(code) ?? new Set<Response>();
    this.channels.set(code, clients);
    clients.add(res);
    // Avant la lecture en base : l'onglet peut se fermer pendant celle-ci.
    openSseStream(res, () => {
      clients.delete(res);
      if (clients.size === 0) this.channels.delete(code);
    });

    // Rejeu des notifications manquées. EventSource envoie l'en-tête quand il se
    // reconnecte seul ; le paramètre d'URL sert quand le client rouvre le flux.
    const lastEventId = Number.parseInt(
      String(req.header('last-event-id') ?? req.query.lastEventId),
      10
    );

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
          writeFrame(res, this.formatEvent(toNotificationDTO(item)));
        }
      } catch (err) {
        console.error('[SSE] Erreur rejeu Last-Event-ID:', err);
      }
    }
  }

  broadcast(code: string, notification: NotificationDTO): void {
    const clients = this.channels.get(code.toUpperCase());
    if (!clients || clients.size === 0) return;

    const frame = this.formatEvent(notification);
    for (const res of clients) writeFrame(res, frame);
  }

  /** Arrêt du serveur : termine tous les flux. */
  closeAll(): void {
    for (const clients of this.channels.values()) {
      for (const res of clients) res.end();
    }
  }
}

export const notificationHub = new NotificationHub();
