import type { Response } from 'express';
import { SESSION_DURATION_MS } from '../services/authService.js';

const COOKIE_NAME = 'wtr_session';

/**
 * Le cookie est envoyé automatiquement par le navigateur sur les requêtes HTTP,
 * sur le flux SSE (EventSource ne permet pas d'ajouter un en-tête) et pendant
 * le handshake WebSocket : une seule connexion couvre les trois.
 */
const cookieOptions = {
  httpOnly: true, // illisible depuis le JavaScript de la page
  sameSite: 'lax', // non envoyé par un autre site
  secure: process.env.CLIENT_URL?.startsWith('https://') ?? false,
} as const;

export function readSessionId(cookieHeader: string | undefined): string | undefined {
  return cookieHeader
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`))
    ?.slice(COOKIE_NAME.length + 1);
}

export function setSessionCookie(res: Response, sessionId: string): void {
  res.cookie(COOKIE_NAME, sessionId, { ...cookieOptions, maxAge: SESSION_DURATION_MS });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(COOKIE_NAME, cookieOptions);
}
