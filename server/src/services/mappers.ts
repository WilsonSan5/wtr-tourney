import type {
  ChatMessage,
  Match,
  Notification,
  Player,
  Tournament,
} from '@prisma/client';
import type {
  ChatMessageDTO,
  MatchDTO,
  NotificationDTO,
  PlayerDTO,
  SelfPlayerDTO,
  TournamentDTO,
  TournamentStatePayload,
} from '@wtr-tourney/shared';
import { prisma } from '../db.js';
import { AppError } from './errors.js';

export function toTournamentDTO(t: Tournament): TournamentDTO {
  return {
    id: t.id,
    code: t.code,
    name: t.name,
    status: t.status,
    pairingMode: t.pairingMode,
    maxPlayers: t.maxPlayers,
    winnerId: t.winnerId,
    createdAt: t.createdAt.toISOString(),
  };
}

export function toPlayerDTO(p: Player): PlayerDTO {
  return {
    id: p.id,
    tournamentId: p.tournamentId,
    nickname: p.nickname,
    role: p.role,
    isOnline: p.isOnline,
    isEliminated: p.isEliminated,
    joinedAt: p.joinedAt.toISOString(),
  };
}

export function toSelfPlayerDTO(p: Player): SelfPlayerDTO {
  return {
    ...toPlayerDTO(p),
    sessionToken: p.sessionToken,
  };
}

export function toMatchDTO(m: Match): MatchDTO {
  return {
    id: m.id,
    tournamentId: m.tournamentId,
    round: m.round,
    position: m.position,
    nextMatchId: m.nextMatchId,
    nextMatchSlot: m.nextMatchSlot === 1 || m.nextMatchSlot === 2 ? m.nextMatchSlot : null,
    player1Id: m.player1Id,
    player2Id: m.player2Id,
    status: m.status,
    reportedById: m.reportedById,
    reportedWinnerId: m.reportedWinnerId,
    scoreP1: m.scoreP1,
    scoreP2: m.scoreP2,
    disputedById: m.disputedById,
    disputeReason: m.disputeReason,
    winnerId: m.winnerId,
    resolvedByAdmin: m.resolvedByAdmin,
    updatedAt: m.updatedAt.toISOString(),
  };
}

export function toChatMessageDTO(msg: ChatMessage): ChatMessageDTO {
  return {
    id: msg.id,
    tournamentId: msg.tournamentId,
    senderId: msg.senderId,
    senderName: msg.senderName,
    senderRole: msg.senderRole,
    content: msg.content,
    createdAt: msg.createdAt.toISOString(),
  };
}

export function toNotificationDTO(n: Notification): NotificationDTO {
  return {
    id: n.id,
    tournamentId: n.tournamentId,
    level: n.level,
    message: n.message,
    createdAt: n.createdAt.toISOString(),
  };
}

export async function getTournamentSnapshot(
  tournamentId: string,
  selfPlayerId: string
): Promise<TournamentStatePayload> {
  const [tournament, players, matches, messages, notifications] =
    await Promise.all([
      prisma.tournament.findUnique({ where: { id: tournamentId } }),
      prisma.player.findMany({
        where: { tournamentId },
        orderBy: [{ role: 'desc' }, { joinedAt: 'asc' }],
      }),
      prisma.match.findMany({
        where: { tournamentId },
        orderBy: [{ round: 'asc' }, { position: 'asc' }],
      }),
      prisma.chatMessage.findMany({
        where: { tournamentId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.notification.findMany({
        where: { tournamentId },
        orderBy: { id: 'desc' },
        take: 50,
      }),
    ]);

  if (!tournament) {
    throw new AppError('TOURNAMENT_NOT_FOUND', 'Salon introuvable.');
  }

  const self = players.find((p) => p.id === selfPlayerId);
  if (!self) {
    throw new AppError('PLAYER_NOT_FOUND', 'Participant introuvable dans ce salon.');
  }

  return {
    tournament: toTournamentDTO(tournament),
    self: toSelfPlayerDTO(self),
    players: players.map(toPlayerDTO),
    matches: matches.map(toMatchDTO),
    messages: messages.reverse().map(toChatMessageDTO),
    notifications: notifications.map(toNotificationDTO),
  };
}
