import type { MatchDTO } from '@wtr-tourney/shared';
import { prisma } from '../db.js';
import type { FinalizeMatchOutput } from './matchService.js';
import { notifyUser } from './userNotificationService.js';

/**
 * Notifications personnelles liées aux duels. Elles partent en SSE vers le
 * compte du joueur : il les reçoit même s'il n'est pas sur la page du salon.
 */

type Message = [playerId: string | null, text: string];

interface RoomInfo {
  tournamentName: string;
  adminId: string | null;
  nameOf: (playerId: string | null) => string;
}

async function notifyPlayers(
  tournamentId: string,
  buildMessages: (room: RoomInfo) => Message[]
): Promise<void> {
  try {
    const tournament = await prisma.tournament.findUniqueOrThrow({
      where: { id: tournamentId },
      include: { players: true },
    });
    const playerById = new Map(tournament.players.map((p) => [p.id, p]));

    const messages = buildMessages({
      tournamentName: tournament.name,
      adminId: tournament.players.find((p) => p.role === 'ADMIN')?.id ?? null,
      nameOf: (id) => (id && playerById.get(id)?.nickname) || 'ton adversaire',
    });

    for (const [playerId, text] of messages) {
      const userId = playerId && playerById.get(playerId)?.userId;
      if (userId) await notifyUser(userId, tournamentId, text);
    }
  } catch (err) {
    // Le duel est déjà enregistré : un échec ici ne doit pas annuler l'action.
    console.error('[SSE] Notification personnelle non envoyée :', err);
  }
}

const opponentOf = (match: MatchDTO, playerId: string | null) =>
  playerId === match.player1Id ? match.player2Id : match.player1Id;

export function notifyDuelReady(match: MatchDTO): Promise<void> {
  return notifyPlayers(match.tournamentId, ({ tournamentName, nameOf }) =>
    [match.player1Id, match.player2Id].map((id): Message => [
      id,
      `Ton duel contre ${nameOf(opponentOf(match, id))} est prêt (${tournamentName}, tour ${match.round}).`,
    ])
  );
}

export function notifyMatchReported(match: MatchDTO): Promise<void> {
  return notifyPlayers(match.tournamentId, ({ nameOf }) => [
    [
      opponentOf(match, match.reportedById),
      `${nameOf(match.reportedById)} a déclaré le score ${match.scoreP1} - ${match.scoreP2} : valide-le ou conteste-le.`,
    ],
  ]);
}

export function notifyMatchContested(match: MatchDTO): Promise<void> {
  return notifyPlayers(match.tournamentId, ({ tournamentName, adminId, nameOf }) => [
    [match.reportedById, `${nameOf(match.disputedById)} conteste ton score. L’admin va trancher.`],
    [
      adminId,
      `Contestation à arbitrer : ${nameOf(match.player1Id)} contre ${nameOf(match.player2Id)} (${tournamentName}).`,
    ],
  ]);
}

export function notifyMatchReset(match: MatchDTO): Promise<void> {
  return notifyPlayers(match.tournamentId, ({ nameOf }) =>
    [match.player1Id, match.player2Id].map((id): Message => [
      id,
      `L’admin a réinitialisé ton duel contre ${nameOf(opponentOf(match, id))} : déclarez à nouveau le score.`,
    ])
  );
}

export function notifyMatchFinalized(result: FinalizeMatchOutput): Promise<void> {
  const { match, updatedTournament } = result;
  const loserId = opponentOf(match, match.winnerId);
  const prefix = match.resolvedByAdmin ? 'Décision de l’admin : ' : '';

  return notifyPlayers(match.tournamentId, ({ tournamentName, nameOf }) => [
    [
      match.winnerId,
      updatedTournament
        ? `🏆 ${prefix}tu remportes le tournoi ${tournamentName} !`
        : `${prefix}tu as gagné ton duel contre ${nameOf(loserId)}.`,
    ],
    [loserId, `${prefix}tu as perdu contre ${nameOf(match.winnerId)} (${tournamentName}).`],
  ]);
}
