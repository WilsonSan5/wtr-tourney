import type { DashboardDTO } from '@wtr-tourney/shared';
import { prisma } from '../db.js';
import { liveHub } from '../sse/liveHub.js';

const REFRESH_DELAY_MS = 300;
const MAX_ROOMS = 50;

export async function getDashboard(): Promise<DashboardDTO> {
  const [registeredUsers, tournaments] = await Promise.all([
    prisma.user.count(),
    prisma.tournament.findMany({
      orderBy: { createdAt: 'desc' },
      take: MAX_ROOMS,
      include: {
        players: { select: { role: true, isOnline: true } },
        matches: { select: { status: true } },
        messages: {
          select: { createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        _count: { select: { messages: true } },
      },
    }),
  ]);

  return {
    connectedUsers: liveHub.connectedUserCount(),
    registeredUsers,
    rooms: tournaments.map((t) => ({
      code: t.code,
      name: t.name,
      status: t.status,
      onlineCount: t.players.filter((p) => p.isOnline).length,
      playerCount: t.players.filter((p) => p.role === 'PLAYER').length,
      maxPlayers: t.maxPlayers,
      messageCount: t._count.messages,
      lastMessageAt: t.messages[0]?.createdAt.toISOString() ?? null,
      openMatches: t.matches.filter((m) => m.status === 'PENDING' || m.status === 'REPORTED').length,
      disputedMatches: t.matches.filter((m) => m.status === 'DISPUTED').length,
    })),
  };
}

let refreshTimer: NodeJS.Timeout | undefined;

/**
 * À appeler dès que l'activité du site change. Les changements survenus dans
 * les 300 ms sont regroupés en un seul envoi SSE aux admins connectés.
 */
export function refreshDashboard(): void {
  if (refreshTimer) return;
  refreshTimer = setTimeout(async () => {
    refreshTimer = undefined;
    if (liveHub.admins().length === 0) return;
    try {
      liveHub.send(liveHub.admins(), 'dashboard', await getDashboard());
    } catch (err) {
      console.error('[SSE] Tableau de bord non envoyé :', err);
    }
  }, REFRESH_DELAY_MS);
}
