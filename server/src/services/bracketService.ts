import crypto from 'node:crypto';
import {
  MAX_PLAYERS,
  type ChatMessageDTO,
  type MatchDTO,
  type MatchStatus,
  type PairingMode,
  type TournamentDTO,
} from '@wtr-tourney/shared';
import { prisma } from '../db.js';
import { AppError } from './errors.js';
import { lockTournament } from './lobbyService.js';
import { toChatMessageDTO, toMatchDTO, toTournamentDTO } from './mappers.js';

export interface BracketMatchSeed {
  id: string;
  round: number;
  position: number;
  nextMatchId: string | null;
  nextMatchSlot: 1 | 2 | null;
  player1Id: string | null;
  player2Id: string | null;
  status: MatchStatus;
  winnerId: string | null;
}

export function nextPowerOfTwo(n: number): number {
  let size = 2;
  while (size < n) size *= 2;
  return size;
}

function shuffle<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Ordre équilibré des matchs du 1er tour pour répartir les BYEs
 * uniformément sur toutes les branches de l'arbre.
 */
function balancedMatchOrder(matchCount: number): number[] {
  if (matchCount <= 1) return [0];
  if (matchCount === 2) return [0, 1];
  if (matchCount === 4) return [0, 3, 1, 2];
  return [0, 7, 3, 4, 1, 6, 2, 5];
}

export function buildBracketBlueprint(
  playerIds: string[],
  mode: PairingMode,
  manualPairings?: Array<[string | null, string | null]>
): BracketMatchSeed[] {
  if (playerIds.length < 2 || playerIds.length > MAX_PLAYERS) {
    throw new AppError(
      'INVALID_PLAYER_COUNT',
      `Il faut entre 2 et ${MAX_PLAYERS} joueurs pour lancer le tournoi.`
    );
  }

  const bracketSize = nextPowerOfTwo(playerIds.length);
  const totalRounds = Math.log2(bracketSize);
  const firstRoundMatchCount = bracketSize / 2;

  // 1. Préparer les paires du 1er tour (longueur = firstRoundMatchCount)
  let round1Pairs: Array<[string | null, string | null]>;

  if (mode === 'RANDOM') {
    const shuffled = shuffle(playerIds);
    const byesCount = bracketSize - shuffled.length;
    const order = balancedMatchOrder(firstRoundMatchCount);
    const byePositions = new Set(order.slice(0, byesCount));

    round1Pairs = Array.from({ length: firstRoundMatchCount }, () => [null, null]);
    let cursor = 0;

    for (let pos = 0; pos < firstRoundMatchCount; pos++) {
      if (byePositions.has(pos)) {
        round1Pairs[pos] = [shuffled[cursor++], null];
      } else {
        round1Pairs[pos] = [shuffled[cursor++], shuffled[cursor++]];
      }
    }
  } else {
    if (!manualPairings || manualPairings.length !== firstRoundMatchCount) {
      throw new AppError(
        'INVALID_PAIRINGS',
        `L’assignation manuelle doit contenir exactement ${firstRoundMatchCount} duels pour le 1er tour.`
      );
    }

    const expectedSet = new Set(playerIds);
    const seen = new Set<string>();
    round1Pairs = [];

    for (let i = 0; i < manualPairings.length; i++) {
      const [rawP1, rawP2] = manualPairings[i];
      const p1 = rawP1 || null;
      const p2 = rawP2 || null;

      if (!p1 && !p2) {
        throw new AppError(
          'EMPTY_PAIRING',
          `Le duel #${i + 1} ne peut pas être vide.`
        );
      }

      for (const pid of [p1, p2]) {
        if (!pid) continue;
        if (!expectedSet.has(pid)) {
          throw new AppError(
            'UNKNOWN_PLAYER_IN_PAIRING',
            'Un joueur sélectionné n’appartient pas à ce salon.'
          );
        }
        if (seen.has(pid)) {
          throw new AppError(
            'DUPLICATE_PLAYER_IN_PAIRING',
            'Un même joueur ne peut pas être assigné à deux duels du 1er tour.'
          );
        }
        seen.add(pid);
      }

      // Normaliser : un BYE est toujours sur player2Id = null
      round1Pairs.push(p1 ? [p1, p2] : [p2, null]);
    }

    if (seen.size !== expectedSet.size) {
      throw new AppError(
        'MISSING_PLAYERS_IN_PAIRING',
        'Tous les joueurs inscrits doivent être placés dans le 1er tour.'
      );
    }
  }

  // 2. Construire l'arbre complet (Finale -> Tour 1) avec liens nextMatchId
  const matchesByRound = new Map<number, BracketMatchSeed[]>();

  for (let round = totalRounds; round >= 1; round--) {
    const count = bracketSize / Math.pow(2, round);
    const nextRoundMatches = matchesByRound.get(round + 1);
    const roundMatches: BracketMatchSeed[] = [];

    for (let position = 0; position < count; position++) {
      const parent = nextRoundMatches?.[Math.floor(position / 2)] ?? null;
      const nextMatchSlot: 1 | 2 | null = parent
        ? position % 2 === 0
          ? 1
          : 2
        : null;

      roundMatches.push({
        id: crypto.randomUUID(),
        round,
        position,
        nextMatchId: parent ? parent.id : null,
        nextMatchSlot,
        player1Id: null,
        player2Id: null,
        status: 'WAITING_PLAYERS',
        winnerId: null,
      });
    }

    matchesByRound.set(round, roundMatches);
  }

  // Index rapide par id
  const byId = new Map<string, BracketMatchSeed>();
  for (const list of matchesByRound.values()) {
    for (const m of list) byId.set(m.id, m);
  }

  // 3. Remplir le Tour 1 et propager les BYEs vers le Tour 2
  const round1Matches = matchesByRound.get(1) ?? [];
  for (let pos = 0; pos < round1Matches.length; pos++) {
    const match = round1Matches[pos];
    const [p1, p2] = round1Pairs[pos];
    match.player1Id = p1;
    match.player2Id = p2;

    if (p1 && p2) {
      match.status = 'PENDING';
    } else if (p1 && !p2) {
      // Exemption (BYE) -> qualification automatique au tour suivant
      match.status = 'VALIDATED';
      match.winnerId = p1;

      if (match.nextMatchId && match.nextMatchSlot) {
        const nextMatch = byId.get(match.nextMatchId);
        if (nextMatch) {
          if (match.nextMatchSlot === 1) {
            nextMatch.player1Id = p1;
          } else {
            nextMatch.player2Id = p1;
          }
        }
      }
    }
  }

  // 4. Activer les matchs du Tour 2 déjà complets suite à deux BYEs adjacents
  const round2Matches = matchesByRound.get(2) ?? [];
  for (const match of round2Matches) {
    if (match.player1Id && match.player2Id) {
      match.status = 'PENDING';
    }
  }

  // Retourner trié du tour le plus élevé (Finale) vers le Tour 1 pour insertion FK sûre
  const orderedForInsert: BracketMatchSeed[] = [];
  for (let round = totalRounds; round >= 1; round--) {
    orderedForInsert.push(...(matchesByRound.get(round) ?? []));
  }
  return orderedForInsert;
}

export async function startTournament(input: {
  tournamentId: string;
  adminPlayerId: string;
  mode: PairingMode;
  pairings?: Array<[string | null, string | null]>;
}): Promise<{
  tournament: TournamentDTO;
  matches: MatchDTO[];
  assignedMatches: MatchDTO[];
  systemMessage: ChatMessageDTO;
}> {
  return prisma.$transaction(async (tx) => {
    // Aucun joueur ne doit entrer ou sortir pendant la construction de l'arbre.
    await lockTournament(tx, input.tournamentId);
    const tournament = await tx.tournament.findUnique({
      where: { id: input.tournamentId },
      include: { players: { orderBy: { joinedAt: 'asc' } } },
    });

    if (!tournament) {
      throw new AppError('TOURNAMENT_NOT_FOUND', 'Salon introuvable.');
    }

    const admin = tournament.players.find((p) => p.id === input.adminPlayerId);
    if (!admin || admin.role !== 'ADMIN') {
      throw new AppError('FORBIDDEN', 'Seul l’administrateur peut lancer le tournoi.');
    }

    if (tournament.status !== 'WAITING') {
      throw new AppError(
        'TOURNAMENT_ALREADY_STARTED',
        'Le tournoi a déjà été lancé.'
      );
    }

    const competitors = tournament.players.filter((p) => p.role === 'PLAYER');
    const blueprint = buildBracketBlueprint(
      competitors.map((p) => p.id),
      input.mode,
      input.pairings
    );

    // Insertion de la Finale vers le Tour 1 pour satisfaire la FK next_match_id
    for (const seed of blueprint) {
      await tx.match.create({
        data: {
          id: seed.id,
          tournamentId: tournament.id,
          round: seed.round,
          position: seed.position,
          nextMatchId: seed.nextMatchId,
          nextMatchSlot: seed.nextMatchSlot,
          player1Id: seed.player1Id,
          player2Id: seed.player2Id,
          status: seed.status,
          winnerId: seed.winnerId,
        },
      });
    }

    const updatedTournament = await tx.tournament.update({
      where: { id: tournament.id },
      data: {
        status: 'IN_PROGRESS',
        pairingMode: input.mode,
      },
    });

    const systemMsg = await tx.chatMessage.create({
      data: {
        tournamentId: tournament.id,
        senderName: 'Système',
        senderRole: 'SYSTEM',
        content: `Le tournoi a démarré avec ${competitors.length} joueurs (tirage ${
          input.mode === 'RANDOM' ? 'aléatoire' : 'manuel'
        }) !`,
      },
    });

    const allMatches = await tx.match.findMany({
      where: { tournamentId: tournament.id },
      orderBy: [{ round: 'asc' }, { position: 'asc' }],
    });

    const matchDTOs = allMatches.map(toMatchDTO);
    const assignedMatches = matchDTOs.filter(
      (m) => m.status === 'PENDING' && m.player1Id && m.player2Id
    );

    return {
      tournament: toTournamentDTO(updatedTournament),
      matches: matchDTOs,
      assignedMatches,
      systemMessage: toChatMessageDTO(systemMsg),
    };
  });
}

export async function assignMatchPlayers(input: {
  tournamentId: string;
  adminPlayerId: string;
  matchId: string;
  player1Id: string | null;
  player2Id: string | null;
}): Promise<{
  match: MatchDTO;
  matches: MatchDTO[];
  becameAssigned: boolean;
}> {
  return prisma.$transaction(async (tx) => {
    const tournament = await tx.tournament.findUnique({
      where: { id: input.tournamentId },
      include: { players: true },
    });

    if (!tournament) {
      throw new AppError('TOURNAMENT_NOT_FOUND', 'Salon introuvable.');
    }

    const admin = tournament.players.find((p) => p.id === input.adminPlayerId);
    if (!admin || admin.role !== 'ADMIN') {
      throw new AppError('FORBIDDEN', 'Seul l’administrateur peut assigner un duel.');
    }

    const match = await tx.match.findFirst({
      where: { id: input.matchId, tournamentId: tournament.id },
    });
    if (!match) {
      throw new AppError('MATCH_NOT_FOUND', 'Duel introuvable.');
    }

    if (match.status !== 'WAITING_PLAYERS' && match.status !== 'PENDING') {
      throw new AppError(
        'MATCH_LOCKED',
        'Impossible de modifier les joueurs d’un duel déjà soumis, contesté ou validé.'
      );
    }

    const p1 = input.player1Id || null;
    const p2 = input.player2Id || null;

    if (p1 && p2 && p1 === p2) {
      throw new AppError(
        'SAME_PLAYER',
        'Un joueur ne peut pas s’affronter lui-même.'
      );
    }

    const validCompetitors = new Set(
      tournament.players.filter((p) => p.role === 'PLAYER').map((p) => p.id)
    );

    for (const pid of [p1, p2]) {
      if (pid && !validCompetitors.has(pid)) {
        throw new AppError(
          'INVALID_PLAYER',
          'Joueur invalide pour ce tournoi.'
        );
      }
    }

    const newStatus: MatchStatus = p1 && p2 ? 'PENDING' : 'WAITING_PLAYERS';
    const playersChanged = match.player1Id !== p1 || match.player2Id !== p2;

    const updated = await tx.match.update({
      where: { id: match.id },
      data: {
        player1Id: p1,
        player2Id: p2,
        status: newStatus,
      },
    });

    const allMatches = await tx.match.findMany({
      where: { tournamentId: tournament.id },
      orderBy: [{ round: 'asc' }, { position: 'asc' }],
    });

    return {
      match: toMatchDTO(updated),
      matches: allMatches.map(toMatchDTO),
      becameAssigned: newStatus === 'PENDING' && playersChanged,
    };
  });
}
