import type { NotificationLevel, PairingMode } from '@wtr-tourney/shared';
import { AppError } from '../services/errors.js';

/**
 * Validation des payloads Socket.IO entrants.
 *
 * Le typage TypeScript ne protège que notre propre client : n'importe qui peut
 * émettre un événement avec des données arbitraires. Chaque handler passe donc
 * son payload dans un parseur avant d'appeler la couche service. Un payload
 * invalide produit une erreur `INVALID_PAYLOAD` claire au lieu d'une erreur
 * Prisma (`INTERNAL_ERROR`) ou d'un plantage.
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_SCORE = 999;
const MAX_REASON_LENGTH = 300;

function invalid(message: string): never {
  throw new AppError('INVALID_PAYLOAD', message);
}

function asObject(payload: unknown): Record<string, unknown> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    invalid('Données de requête manquantes ou invalides.');
  }
  return payload as Record<string, unknown>;
}

function asId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    invalid(`Le champ « ${field} » est invalide.`);
  }
  return value;
}

function asOptionalId(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === '') return null;
  return asId(value, field);
}

function asText(value: unknown, field: string): string {
  if (typeof value !== 'string') invalid(`Le champ « ${field} » doit être un texte.`);
  return value;
}

function asOptionalText(value: unknown, field: string): string | undefined {
  return value === undefined || value === null ? undefined : asText(value, field);
}

function asScore(value: unknown, field: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > MAX_SCORE
  ) {
    invalid(`Le champ « ${field} » doit être un entier entre 0 et ${MAX_SCORE}.`);
  }
  return value;
}

function asOptionalScore(value: unknown, field: string): number | undefined {
  return value === undefined || value === null ? undefined : asScore(value, field);
}

function asOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string
): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    invalid(`Le champ « ${field} » doit valoir ${allowed.join(' ou ')}.`);
  }
  return value as T;
}

/** N'appelle l'ack que si le client en a réellement fourni un. */
export function safeAck<A extends (...args: never[]) => void>(
  ack: A | undefined
): A | undefined {
  return typeof ack === 'function' ? ack : undefined;
}

// Les longueurs (nom, pseudo) sont vérifiées dans lobbyService.
export function parseCreateTournament(payload: unknown) {
  const p = asObject(payload);
  return {
    name: asText(p.name, 'name'),
    adminNickname: asOptionalText(p.adminNickname, 'adminNickname'),
  };
}

export function parseJoinTournament(payload: unknown) {
  const p = asObject(payload);
  return {
    code: asText(p.code, 'code'),
    nickname: asOptionalText(p.nickname, 'nickname'),
    sessionToken: asOptionalText(p.sessionToken, 'sessionToken'),
  };
}

export function parseKickPlayer(payload: unknown) {
  const p = asObject(payload);
  return { playerId: asId(p.playerId, 'playerId') };
}

// Longueurs et texte vide : vérifiés dans chatService et notificationService.
export function parseChatMessage(payload: unknown) {
  return { content: asText(asObject(payload).content, 'content') };
}

export function parseAdminNotification(payload: unknown) {
  const p = asObject(payload);
  return {
    level: asOneOf<NotificationLevel>(p.level, ['INFO', 'WARNING', 'URGENT'], 'level'),
    message: asText(p.message, 'message'),
  };
}

export function parseMatchReport(payload: unknown) {
  const p = asObject(payload);
  return {
    matchId: asId(p.matchId, 'matchId'),
    winnerId: asId(p.winnerId, 'winnerId'),
    scoreP1: asScore(p.scoreP1, 'scoreP1'),
    scoreP2: asScore(p.scoreP2, 'scoreP2'),
  };
}

export function parseMatchId(payload: unknown) {
  const p = asObject(payload);
  return { matchId: asId(p.matchId, 'matchId') };
}

export function parseMatchContest(payload: unknown) {
  const p = asObject(payload);
  const reason = p.reason ?? '';
  if (typeof reason !== 'string' || reason.length > MAX_REASON_LENGTH) {
    invalid(`Le motif doit être un texte de ${MAX_REASON_LENGTH} caractères maximum.`);
  }
  return { matchId: asId(p.matchId, 'matchId'), reason };
}

export function parseResolveDispute(payload: unknown) {
  const p = asObject(payload);
  const action = asOneOf(p.action, ['RESOLVE', 'RESET'] as const, 'action');
  return {
    matchId: asId(p.matchId, 'matchId'),
    action,
    // Absent pour RESET ; pour RESOLVE, le service exige un vainqueur.
    winnerId: asOptionalId(p.winnerId, 'winnerId') ?? undefined,
    scoreP1: asOptionalScore(p.scoreP1, 'scoreP1'),
    scoreP2: asOptionalScore(p.scoreP2, 'scoreP2'),
  };
}

export function parseStartTournament(payload: unknown) {
  const p = asObject(payload);
  const mode = asOneOf<PairingMode>(p.mode, ['RANDOM', 'MANUAL'], 'mode');

  if (mode === 'RANDOM') return { mode };

  if (!Array.isArray(p.pairings)) {
    invalid('L’assignation manuelle nécessite la liste des duels.');
  }
  const pairings = p.pairings.map((pair, i): [string | null, string | null] => {
    if (!Array.isArray(pair) || pair.length !== 2) {
      invalid(`Le duel #${i + 1} doit contenir exactement deux places.`);
    }
    return [
      asOptionalId(pair[0], `pairings[${i}][0]`),
      asOptionalId(pair[1], `pairings[${i}][1]`),
    ];
  });
  return { mode, pairings };
}

export function parseAssignMatch(payload: unknown) {
  const p = asObject(payload);
  return {
    matchId: asId(p.matchId, 'matchId'),
    player1Id: asOptionalId(p.player1Id, 'player1Id'),
    player2Id: asOptionalId(p.player2Id, 'player2Id'),
  };
}
