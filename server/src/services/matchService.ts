import type { Prisma } from '@prisma/client';
import type {
  ChatMessageDTO,
  MatchDTO,
  MatchStatus,
  PlayerDTO,
  TournamentDTO,
} from '@wtr-tourney/shared';
import { prisma } from '../db.js';
import { AppError } from './errors.js';
import {
  toChatMessageDTO,
  toMatchDTO,
  toPlayerDTO,
  toTournamentDTO,
} from './mappers.js';

export interface MatchCheckShape {
  player1Id: string | null;
  player2Id: string | null;
  status: MatchStatus;
  reportedById: string | null;
}

export function assertValidScoreAndWinner(
  match: Pick<MatchCheckShape, 'player1Id' | 'player2Id'>,
  winnerId: string,
  scoreP1: number,
  scoreP2: number
): void {
  if (!match.player1Id || !match.player2Id) {
    throw new AppError(
      'MATCH_NOT_READY',
      'Les deux joueurs doivent être assignés avant de déclarer un résultat.'
    );
  }

  if (winnerId !== match.player1Id && winnerId !== match.player2Id) {
    throw new AppError(
      'INVALID_WINNER',
      'Le vainqueur sélectionné ne participe pas à ce duel.'
    );
  }

  if (
    !Number.isInteger(scoreP1) ||
    !Number.isInteger(scoreP2) ||
    scoreP1 < 0 ||
    scoreP2 < 0 ||
    scoreP1 > 999 ||
    scoreP2 > 999
  ) {
    throw new AppError(
      'INVALID_SCORE',
      'Les scores doivent être des entiers positifs compris entre 0 et 999.'
    );
  }

  if (winnerId === match.player1Id && scoreP1 < scoreP2) {
    throw new AppError(
      'SCORE_MISMATCH',
      'Le score du Joueur 1 ne peut pas être inférieur à celui du Joueur 2 s’il est vainqueur.'
    );
  }

  if (winnerId === match.player2Id && scoreP2 < scoreP1) {
    throw new AppError(
      'SCORE_MISMATCH',
      'Le score du Joueur 2 ne peut pas être inférieur à celui du Joueur 1 s’il est vainqueur.'
    );
  }
}

export function assertCanReport(
  match: MatchCheckShape,
  actorPlayerId: string
): void {
  if (match.status !== 'PENDING') {
    throw new AppError(
      'INVALID_MATCH_STATE',
      'Un résultat ne peut être déclaré que sur un duel en cours (PENDING).'
    );
  }

  if (actorPlayerId !== match.player1Id && actorPlayerId !== match.player2Id) {
    throw new AppError(
      'NOT_A_MATCH_PLAYER',
      'Seuls les deux joueurs du duel peuvent déclarer le résultat.'
    );
  }
}

export function assertCanValidateOrContest(
  match: MatchCheckShape,
  actorPlayerId: string
): void {
  if (match.status !== 'REPORTED') {
    throw new AppError(
      'INVALID_MATCH_STATE',
      'Aucun résultat en attente de validation sur ce duel.'
    );
  }

  if (actorPlayerId !== match.player1Id && actorPlayerId !== match.player2Id) {
    throw new AppError(
      'NOT_A_MATCH_PLAYER',
      'Seuls les joueurs de ce duel peuvent répondre au résultat.'
    );
  }

  if (match.reportedById === actorPlayerId) {
    throw new AppError(
      'CANNOT_SELF_VALIDATE',
      'Vous ne pouvez pas valider ou contester votre propre déclaration. Attendez votre adversaire.'
    );
  }
}

export interface FinalizeMatchOutput {
  match: MatchDTO;
  matches: MatchDTO[];
  players: PlayerDTO[];
  newlyAssignedMatch: MatchDTO | null;
  updatedTournament: TournamentDTO | null;
  systemMessages: ChatMessageDTO[];
}

async function finalizeMatchInTx(
  tx: Prisma.TransactionClient,
  params: {
    tournamentId: string;
    match: {
      id: string;
      round: number;
      position: number;
      nextMatchId: string | null;
      nextMatchSlot: number | null;
      player1Id: string | null;
      player2Id: string | null;
    };
    winnerId: string;
    scoreP1: number;
    scoreP2: number;
    resolvedByAdmin: boolean;
  }
): Promise<FinalizeMatchOutput> {
  const { tournamentId, match, winnerId, scoreP1, scoreP2, resolvedByAdmin } =
    params;

  const updatedMatch = await tx.match.update({
    where: { id: match.id },
    data: {
      status: 'VALIDATED',
      winnerId,
      scoreP1,
      scoreP2,
      resolvedByAdmin,
    },
  });

  // Marquer le perdant comme éliminé
  const loserId =
    winnerId === match.player1Id ? match.player2Id : match.player1Id;
  if (loserId) {
    await tx.player.updateMany({
      where: { id: loserId, tournamentId },
      data: { isEliminated: true },
    });
  }

  let newlyAssignedMatch: MatchDTO | null = null;
  let updatedTournament: TournamentDTO | null = null;

  // Progression dans l'arbre ou fin du tournoi (Finale)
  if (match.nextMatchId && (match.nextMatchSlot === 1 || match.nextMatchSlot === 2)) {
    const nextMatch = await tx.match.findUnique({
      where: { id: match.nextMatchId },
    });

    if (nextMatch) {
      const nextP1 = match.nextMatchSlot === 1 ? winnerId : nextMatch.player1Id;
      const nextP2 = match.nextMatchSlot === 2 ? winnerId : nextMatch.player2Id;
      const becomesReady =
        Boolean(nextP1 && nextP2) && nextMatch.status === 'WAITING_PLAYERS';

      const updatedNext = await tx.match.update({
        where: { id: nextMatch.id },
        data: {
          player1Id: nextP1,
          player2Id: nextP2,
          status: becomesReady ? 'PENDING' : nextMatch.status,
        },
      });

      if (becomesReady) {
        newlyAssignedMatch = toMatchDTO(updatedNext);
      }
    }
  } else {
    // Match final validé -> tournoi terminé !
    const finished = await tx.tournament.update({
      where: { id: tournamentId },
      data: {
        status: 'FINISHED',
        winnerId,
      },
    });
    updatedTournament = toTournamentDTO(finished);
  }

  const players = await tx.player.findMany({
    where: { tournamentId },
    orderBy: [{ role: 'desc' }, { joinedAt: 'asc' }],
  });
  const nameById = new Map(players.map((p) => [p.id, p.nickname]));
  const winnerName = nameById.get(winnerId) ?? 'Joueur';
  const loserName = loserId ? (nameById.get(loserId) ?? 'Adversaire') : 'BYE';

  const systemMessages: ChatMessageDTO[] = [];

  const resultPrefix = resolvedByAdmin ? 'Arbitrage admin : ' : '';
  const matchMsg = await tx.chatMessage.create({
    data: {
      tournamentId,
      senderName: 'Système',
      senderRole: 'SYSTEM',
      content: `${resultPrefix}${winnerName} bat ${loserName} (${scoreP1} - ${scoreP2}) au Tour ${match.round}.`,
    },
  });
  systemMessages.push(toChatMessageDTO(matchMsg));

  if (updatedTournament) {
    const championMsg = await tx.chatMessage.create({
      data: {
        tournamentId,
        senderName: 'Système',
        senderRole: 'SYSTEM',
        content: `🏆 ${winnerName} remporte le tournoi !`,
      },
    });
    systemMessages.push(toChatMessageDTO(championMsg));
  }

  const allMatches = await tx.match.findMany({
    where: { tournamentId },
    orderBy: [{ round: 'asc' }, { position: 'asc' }],
  });

  return {
    match: toMatchDTO(updatedMatch),
    matches: allMatches.map(toMatchDTO),
    players: players.map(toPlayerDTO),
    newlyAssignedMatch,
    updatedTournament,
    systemMessages,
  };
}

export async function reportMatchResult(input: {
  tournamentId: string;
  playerId: string;
  matchId: string;
  winnerId: string;
  scoreP1: number;
  scoreP2: number;
}): Promise<{ match: MatchDTO; matches: MatchDTO[] }> {
  return prisma.$transaction(async (tx) => {
    const match = await tx.match.findFirst({
      where: { id: input.matchId, tournamentId: input.tournamentId },
    });
    if (!match) {
      throw new AppError('MATCH_NOT_FOUND', 'Duel introuvable.');
    }

    assertCanReport(match, input.playerId);
    assertValidScoreAndWinner(
      match,
      input.winnerId,
      input.scoreP1,
      input.scoreP2
    );

    const updated = await tx.match.update({
      where: { id: match.id },
      data: {
        status: 'REPORTED',
        reportedById: input.playerId,
        reportedWinnerId: input.winnerId,
        scoreP1: input.scoreP1,
        scoreP2: input.scoreP2,
        disputedById: null,
        disputeReason: null,
      },
    });

    const allMatches = await tx.match.findMany({
      where: { tournamentId: input.tournamentId },
      orderBy: [{ round: 'asc' }, { position: 'asc' }],
    });

    return {
      match: toMatchDTO(updated),
      matches: allMatches.map(toMatchDTO),
    };
  });
}

export async function validateMatchResult(input: {
  tournamentId: string;
  playerId: string;
  matchId: string;
}): Promise<FinalizeMatchOutput> {
  return prisma.$transaction(async (tx) => {
    const match = await tx.match.findFirst({
      where: { id: input.matchId, tournamentId: input.tournamentId },
    });
    if (!match) {
      throw new AppError('MATCH_NOT_FOUND', 'Duel introuvable.');
    }

    assertCanValidateOrContest(match, input.playerId);

    if (!match.reportedWinnerId) {
      throw new AppError(
        'MISSING_REPORTED_WINNER',
        'Aucun vainqueur déclaré sur ce duel.'
      );
    }

    return finalizeMatchInTx(tx, {
      tournamentId: input.tournamentId,
      match,
      winnerId: match.reportedWinnerId,
      scoreP1: match.scoreP1 ?? 0,
      scoreP2: match.scoreP2 ?? 0,
      resolvedByAdmin: false,
    });
  });
}

export async function contestMatchResult(input: {
  tournamentId: string;
  playerId: string;
  matchId: string;
  reason: string;
}): Promise<{
  match: MatchDTO;
  matches: MatchDTO[];
  systemMessage: ChatMessageDTO;
}> {
  return prisma.$transaction(async (tx) => {
    const match = await tx.match.findFirst({
      where: { id: input.matchId, tournamentId: input.tournamentId },
    });
    if (!match) {
      throw new AppError('MATCH_NOT_FOUND', 'Duel introuvable.');
    }

    assertCanValidateOrContest(match, input.playerId);

    const reason =
      input.reason.trim().slice(0, 300) ||
      'Résultat contesté par l’adversaire.';

    const updated = await tx.match.update({
      where: { id: match.id },
      data: {
        status: 'DISPUTED',
        disputedById: input.playerId,
        disputeReason: reason,
      },
    });

    const systemMsg = await tx.chatMessage.create({
      data: {
        tournamentId: input.tournamentId,
        senderName: 'Système',
        senderRole: 'SYSTEM',
        content: `Contestation ouverte sur le duel T${match.round} #${match.position + 1} — remontée à l’administrateur.`,
      },
    });

    const allMatches = await tx.match.findMany({
      where: { tournamentId: input.tournamentId },
      orderBy: [{ round: 'asc' }, { position: 'asc' }],
    });

    return {
      match: toMatchDTO(updated),
      matches: allMatches.map(toMatchDTO),
      systemMessage: toChatMessageDTO(systemMsg),
    };
  });
}

export async function resolveDispute(input: {
  tournamentId: string;
  adminPlayerId: string;
  matchId: string;
  action: 'RESOLVE' | 'RESET';
  winnerId?: string;
  scoreP1?: number;
  scoreP2?: number;
}): Promise<
  | ({ kind: 'RESOLVED' } & FinalizeMatchOutput)
  | {
      kind: 'RESET';
      match: MatchDTO;
      matches: MatchDTO[];
      systemMessage: ChatMessageDTO;
    }
> {
  return prisma.$transaction(async (tx) => {
    const admin = await tx.player.findFirst({
      where: { id: input.adminPlayerId, tournamentId: input.tournamentId },
    });
    if (!admin || admin.role !== 'ADMIN') {
      throw new AppError('FORBIDDEN', 'Action réservée à l’administrateur.');
    }

    const match = await tx.match.findFirst({
      where: { id: input.matchId, tournamentId: input.tournamentId },
    });
    if (!match) {
      throw new AppError('MATCH_NOT_FOUND', 'Duel introuvable.');
    }

    if (match.status === 'VALIDATED') {
      throw new AppError(
        'ALREADY_VALIDATED',
        'Ce duel est déjà validé et verrouillé.'
      );
    }

    if (input.action === 'RESET') {
      const resetStatus: MatchStatus =
        match.player1Id && match.player2Id ? 'PENDING' : 'WAITING_PLAYERS';

      const updated = await tx.match.update({
        where: { id: match.id },
        data: {
          status: resetStatus,
          reportedById: null,
          reportedWinnerId: null,
          scoreP1: null,
          scoreP2: null,
          disputedById: null,
          disputeReason: null,
          winnerId: null,
          resolvedByAdmin: false,
        },
      });

      const systemMsg = await tx.chatMessage.create({
        data: {
          tournamentId: input.tournamentId,
          senderName: 'Système',
          senderRole: 'SYSTEM',
          content: `L’administrateur a réinitialisé le duel T${match.round} #${match.position + 1}.`,
        },
      });

      const allMatches = await tx.match.findMany({
        where: { tournamentId: input.tournamentId },
        orderBy: [{ round: 'asc' }, { position: 'asc' }],
      });

      return {
        kind: 'RESET',
        match: toMatchDTO(updated),
        matches: allMatches.map(toMatchDTO),
        systemMessage: toChatMessageDTO(systemMsg),
      };
    }

    // Action RESOLVE (trancher un litige ou forcer un résultat/forfait)
    if (!input.winnerId) {
      throw new AppError(
        'WINNER_REQUIRED',
        'Veuillez sélectionner le vainqueur officiel.'
      );
    }

    const defaultP1 = input.winnerId === match.player1Id ? 1 : 0;
    const defaultP2 = input.winnerId === match.player2Id ? 1 : 0;
    const scoreP1 = input.scoreP1 ?? defaultP1;
    const scoreP2 = input.scoreP2 ?? defaultP2;

    assertValidScoreAndWinner(match, input.winnerId, scoreP1, scoreP2);

    const finalized = await finalizeMatchInTx(tx, {
      tournamentId: input.tournamentId,
      match,
      winnerId: input.winnerId,
      scoreP1,
      scoreP2,
      resolvedByAdmin: true,
    });

    return {
      kind: 'RESOLVED',
      ...finalized,
    };
  });
}
