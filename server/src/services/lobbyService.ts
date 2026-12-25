import crypto from 'node:crypto';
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
    const tournament = await tx.tournament.findUnique({
      where: { code },
      include: { players: true },
    });

    if (!tournament) {
      throw new AppError('TOURNAMENT_NOT_FOUND', `Aucun salon trouvé pour le code « ${code} ».`);
    }

    // 1. Reconnexion : le compte est déjà inscrit dans ce salon. Le sessionToken
    //    ne sert qu'aux joueurs sans compte : sur un navigateur partagé, il ne
    //    doit pas donner accès au joueur d'un autre compte.
    const existing =
      tournament.players.find((p) => input.userId && p.userId === input.userId) ??
      tournament.players.find(
        (p) => !p.userId && input.sessionToken && p.sessionToken === input.sessionToken
      );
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
