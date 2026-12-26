import type { ChatMessageDTO } from '@wtr-tourney/shared';
import { prisma } from '../db.js';
import { AppError } from './errors.js';
import { toChatMessageDTO } from './mappers.js';

const MAX_MESSAGE_LENGTH = 500;
const RATE_WINDOW_MS = 5_000;
const MAX_MESSAGES_PER_WINDOW = 5;

/** Anti-spam : 5 messages par 5 secondes et par joueur, tous onglets confondus. */
export class ChatRateLimiter {
  private readonly timestamps = new Map<string, number[]>();

  check(key: string, now = Date.now()): void {
    // Oublie les joueurs qui n'ont rien écrit récemment.
    for (const [k, times] of this.timestamps) {
      if (now - times[times.length - 1] >= RATE_WINDOW_MS) this.timestamps.delete(k);
    }

    const history = (this.timestamps.get(key) ?? []).filter(
      (ts) => now - ts < RATE_WINDOW_MS
    );

    if (history.length >= MAX_MESSAGES_PER_WINDOW) {
      throw new AppError(
        'RATE_LIMITED',
        'Trop de messages envoyés. Patientez quelques secondes.'
      );
    }

    history.push(now);
    this.timestamps.set(key, history);
  }
}

export async function sendChatMessage(input: {
  tournamentId: string;
  playerId: string;
  content: string;
}): Promise<ChatMessageDTO> {
  const content = input.content.trim();
  if (content.length === 0) {
    throw new AppError('EMPTY_MESSAGE', 'Le message ne peut pas être vide.');
  }
  if (content.length > MAX_MESSAGE_LENGTH) {
    throw new AppError(
      'MESSAGE_TOO_LONG',
      `Le message ne peut pas dépasser ${MAX_MESSAGE_LENGTH} caractères.`
    );
  }

  const sender = await prisma.player.findFirst({
    where: { id: input.playerId, tournamentId: input.tournamentId },
  });

  if (!sender) {
    throw new AppError('PLAYER_NOT_FOUND', 'Participant introuvable dans ce salon.');
  }

  const created = await prisma.chatMessage.create({
    data: {
      tournamentId: input.tournamentId,
      senderId: sender.id,
      senderName: sender.nickname,
      senderRole: sender.role,
      content,
    },
  });

  return toChatMessageDTO(created);
}
