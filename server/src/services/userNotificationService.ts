import type { Prisma } from '@prisma/client';
import type { UserNotificationDTO } from '@wtr-tourney/shared';
import { prisma } from '../db.js';
import { liveHub } from '../sse/liveHub.js';

const withTournamentCode = {
  tournament: { select: { code: true } },
} satisfies Prisma.UserNotificationInclude;

function toUserNotificationDTO(
  n: Prisma.UserNotificationGetPayload<{ include: typeof withTournamentCode }>
): UserNotificationDTO {
  return {
    id: n.id,
    message: n.message,
    tournamentCode: n.tournament?.code ?? null,
    isRead: n.isRead,
    createdAt: n.createdAt.toISOString(),
  };
}

/**
 * Enregistre la notification puis l'envoie en SSE à tous les onglets du compte.
 * Si le compte est hors ligne, il la recevra dans `init` à sa prochaine connexion.
 */
export async function notifyUser(
  userId: string,
  tournamentId: string,
  message: string
): Promise<void> {
  const created = await prisma.userNotification.create({
    data: { userId, tournamentId, message },
    include: withTournamentCode,
  });
  liveHub.send(liveHub.ofUser(userId), 'notification', toUserNotificationDTO(created));
}

export async function listUserNotifications(userId: string): Promise<UserNotificationDTO[]> {
  const notifications = await prisma.userNotification.findMany({
    where: { userId },
    orderBy: { id: 'desc' },
    take: 30,
    include: withTournamentCode,
  });
  return notifications.map(toUserNotificationDTO);
}

export async function markNotificationsRead(userId: string): Promise<void> {
  await prisma.userNotification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true },
  });
}
