import type { NotificationDTO, NotificationLevel } from '@wtr-tourney/shared';
import { prisma } from '../db.js';
import { AppError } from './errors.js';
import { toNotificationDTO } from './mappers.js';

const VALID_LEVELS = new Set<NotificationLevel>(['INFO', 'WARNING', 'URGENT']);
const MAX_NOTIFICATION_LENGTH = 300;

export async function createAdminNotification(input: {
  tournamentId: string;
  adminPlayerId: string;
  level: NotificationLevel;
  message: string;
}): Promise<{ notification: NotificationDTO; tournamentCode: string }> {
  const message = input.message.trim();
  if (message.length === 0) {
    throw new AppError(
      'EMPTY_NOTIFICATION',
      'Le message de notification ne peut pas être vide.'
    );
  }
  if (message.length > MAX_NOTIFICATION_LENGTH) {
    throw new AppError(
      'NOTIFICATION_TOO_LONG',
      `La notification ne peut pas dépasser ${MAX_NOTIFICATION_LENGTH} caractères.`
    );
  }

  if (!VALID_LEVELS.has(input.level)) {
    throw new AppError('INVALID_LEVEL', 'Niveau de notification invalide.');
  }

  const [tournament, admin] = await Promise.all([
    prisma.tournament.findUnique({
      where: { id: input.tournamentId },
      select: { id: true, code: true },
    }),
    prisma.player.findFirst({
      where: { id: input.adminPlayerId, tournamentId: input.tournamentId },
    }),
  ]);

  if (!tournament) {
    throw new AppError('TOURNAMENT_NOT_FOUND', 'Salon introuvable.');
  }

  if (!admin || admin.role !== 'ADMIN') {
    throw new AppError(
      'FORBIDDEN',
      'Seul l’administrateur peut envoyer des notifications globales.'
    );
  }

  const created = await prisma.notification.create({
    data: {
      tournamentId: tournament.id,
      senderId: admin.id,
      level: input.level,
      message,
    },
  });

  return {
    notification: toNotificationDTO(created),
    tournamentCode: tournament.code,
  };
}
