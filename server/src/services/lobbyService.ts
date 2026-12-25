import crypto from 'node:crypto';
import type { Player, Prisma } from '@prisma/client';
import { MAX_PLAYERS, type PlayerDTO } from '@wtr-tourney/shared';
import { prisma } from '../db.js';
import { AppError } from './errors.js';
import { toPlayerDTO } from './mappers.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;

function randomRoomCode(): string {
  const bytes = crypto.randomBytes(CODE_LENGTH);
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

async function generateUniqueRoomCode(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = randomRoomCode();
    const exists = await prisma.tournament.findUnique({
      where: { code: candidate },
      select: { id: true },
    });
    if (!exists) return candidate;
  }
  throw new AppError('CODE_GENERATION_FAILED', 'Impossible de générer un code salon unique.');
}

function validateNickname(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length < 2 || trimmed.length > 24) {
    throw new AppError(
      'INVALID_NICKNAME',
      'Le pseudo doit contenir entre 2 et 24 caractères.'
    );
  }
  return trimmed;
}

/**
 * Verrouille le salon jusqu'à la fin de la transaction. À utiliser par toute
 * action qui dépend de la liste des inscrits : inscription, exclusion, lancement.
 */
export async function lockTournament(
  tx: Prisma.TransactionClient,
  tournamentId: string
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId}::uuid FOR UPDATE`;
}

export async function createTournament(input: {
  name: string;
  adminNickname?: string;
  userId?: string;
}) {
  const name = input.name.trim();
  if (name.length < 2 || name.length > 100) {
    throw new AppError(
      'INVALID_TOURNAMENT_NAME',
      'Le nom du tournoi doit contenir entre 2 et 100 caractères.'
    );
  }

  const adminNickname = validateNickname(input.adminNickname?.trim() || 'Admin');
  const code = await generateUniqueRoomCode();

  return prisma.$transaction(async (tx) => {
    const tournament = await tx.tournament.create({
      data: {
        code,
        name,
        maxPlayers: MAX_PLAYERS,
      },
    });

    const admin = await tx.player.create({
      data: {
        tournamentId: tournament.id,
        userId: input.userId,
        nickname: adminNickname,
        role: 'ADMIN',
        isOnline: true,
      },
    });

    await tx.chatMessage.create({
      data: {
        tournamentId: tournament.id,
        senderName: 'Système',
        senderRole: 'SYSTEM',
        content: `Tournoi « ${tournament.name} » ouvert. En attente des joueurs (${MAX_PLAYERS} max).`,
      },
    });

    return { tournament, admin };
  });
}

export async function joinTournament(input: {
  code: string;
  nickname?: string;
  sessionToken?: string;
  userId?: string;
}) {
  const code = input.code.trim().toUpperCase();
  if (!code) {
    throw new AppError('INVALID_CODE', 'Veuillez renseigner un code salon.');
  }

  return prisma.$transaction(async (tx) => {
    const load = async () => {
      const tournament = await tx.tournament.findUnique({
        where: { code },
        include: { players: true },
      });
      if (!tournament) {
        throw new AppError('TOURNAMENT_NOT_FOUND', `Aucun salon trouvé pour le code « ${code} ».`);
      }
      return tournament;
    };

    // Le compte est-il déjà inscrit ? Le sessionToken ne sert qu'aux joueurs
    // sans compte : sur un navigateur partagé, il ne doit pas donner accès au
    // joueur d'un autre compte.
    const findExisting = (players: Player[]) =>
      players.find((p) => input.userId && p.userId === input.userId) ??
      players.find(
        (p) => !p.userId && input.sessionToken && p.sessionToken === input.sessionToken
      );

    let tournament = await load();
    let existing = findExisting(tournament.players);

    // Nouvelle inscription : verrouiller le salon, puis relire. Deux demandes
    // simultanées passent ainsi l'une après l'autre, et la seconde voit la
    // place prise par la première. Une reconnexion n'a pas besoin du verrou.
    if (!existing && input.nickname) {
      await lockTournament(tx, tournament.id);
      tournament = await load();
      existing = findExisting(tournament.players);
    }

    // 1. Reconnexion
    if (existing) {
      const updated = await tx.player.update({
        where: { id: existing.id },
        data: { isOnline: true, userId: input.userId },
      });
      return { tournament, player: updated, isNewJoin: false };
    }
    if (input.sessionToken && !input.nickname) {
      throw new AppError(
        'SESSION_NOT_FOUND',
        'Session introuvable pour ce salon. Veuillez saisir un pseudo.'
      );
    }

    // 2. Nouvelle inscription joueur
    if (!input.nickname) {
      throw new AppError('NICKNAME_REQUIRED', 'Veuillez saisir un pseudo pour rejoindre.');
    }
    const nickname = validateNickname(input.nickname);

    if (tournament.status !== 'WAITING') {
      throw new AppError(
        'TOURNAMENT_ALREADY_STARTED',
        'Ce tournoi a déjà démarré, les nouvelles inscriptions sont fermées.'
      );
    }

    const competitorCount = tournament.players.filter(
      (p) => p.role === 'PLAYER'
    ).length;
    if (competitorCount >= tournament.maxPlayers) {
      throw new AppError(
        'TOURNAMENT_FULL',
        `Pool complète : ${tournament.maxPlayers}/${tournament.maxPlayers} joueurs inscrits.`
      );
    }

    const duplicate = tournament.players.some(
      (p) => p.nickname.toLowerCase() === nickname.toLowerCase()
    );
    if (duplicate) {
      throw new AppError(
        'NICKNAME_TAKEN',
        `Le pseudo « ${nickname} » est déjà pris dans ce salon.`
      );
    }

    const player = await tx.player.create({
      data: {
        tournamentId: tournament.id,
        userId: input.userId,
        nickname,
        role: 'PLAYER',
        isOnline: true,
      },
    });

    return { tournament, player, isNewJoin: true };
  });
}

/**
 * Au démarrage du serveur, personne n'est encore connecté : efface les statuts
 * « en ligne » laissés par un arrêt brutal.
 */
export async function resetOnlineStatuses(): Promise<void> {
  await prisma.player.updateMany({
    where: { isOnline: true },
    data: { isOnline: false },
  });
}

export async function isRegisteredPlayer(
  tournamentId: string,
  playerId: string
): Promise<boolean> {
  return (await prisma.player.count({ where: { id: playerId, tournamentId } })) === 1;
}

export async function setPlayerOnlineStatus(
  tournamentId: string,
  playerId: string,
  isOnline: boolean
): Promise<PlayerDTO[]> {
  await prisma.player.updateMany({
    where: { id: playerId, tournamentId },
    data: { isOnline },
  });

  const players = await prisma.player.findMany({
    where: { tournamentId },
    orderBy: [{ role: 'desc' }, { joinedAt: 'asc' }],
  });

  return players.map(toPlayerDTO);
}

export async function listTournamentPlayers(
  tournamentId: string
): Promise<PlayerDTO[]> {
  const players = await prisma.player.findMany({
    where: { tournamentId },
    orderBy: [{ role: 'desc' }, { joinedAt: 'asc' }],
  });
  return players.map(toPlayerDTO);
}

export async function kickPlayer(
  tournamentId: string,
  adminPlayerId: string,
  targetPlayerId: string
): Promise<{
  players: PlayerDTO[];
  kickedNickname: string;
  kickedUserId: string | null;
  tournamentName: string;
}> {
  return prisma.$transaction(async (tx) => {
    await lockTournament(tx, tournamentId);
    const tournament = await tx.tournament.findUnique({
      where: { id: tournamentId },
      include: { players: true },
    });
    if (!tournament) {
      throw new AppError('TOURNAMENT_NOT_FOUND', 'Salon introuvable.');
    }

    const admin = tournament.players.find((p) => p.id === adminPlayerId);
    if (!admin || admin.role !== 'ADMIN') {
      throw new AppError('FORBIDDEN', 'Action réservée à l’administrateur.');
    }

    if (tournament.status !== 'WAITING') {
      throw new AppError(
        'TOURNAMENT_ALREADY_STARTED',
        'Impossible d’expulser un joueur après le début du tournoi.'
      );
    }

    const target = tournament.players.find((p) => p.id === targetPlayerId);
    if (!target || target.role !== 'PLAYER') {
      throw new AppError('PLAYER_NOT_FOUND', 'Joueur introuvable.');
    }

    await tx.player.delete({ where: { id: target.id } });

    const remaining = await tx.player.findMany({
      where: { tournamentId },
      orderBy: [{ role: 'desc' }, { joinedAt: 'asc' }],
    });

    return {
      players: remaining.map(toPlayerDTO),
      kickedNickname: target.nickname,
      kickedUserId: target.userId,
      tournamentName: tournament.name,
    };
  });
}
