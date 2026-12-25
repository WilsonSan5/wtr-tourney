import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { User } from '@prisma/client';
import type { UserDTO, UserRole } from '@wtr-tourney/shared';
import { prisma } from '../db.js';
import { AppError } from './errors.js';

const scrypt = promisify<string, string, number, Buffer>(crypto.scrypt);
const KEY_LENGTH = 64;
export const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

const USERNAME_RE = /^[a-z0-9_-]{3,24}$/;
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function toUserDTO(user: User): UserDTO {
  return { id: user.id, username: user.username, role: user.role };
}

/** Le sel est aléatoire : deux mots de passe identiques ont des hash différents. */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, KEY_LENGTH);
  return `${salt}:${key.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(':');
  const candidate = await scrypt(password, salt, KEY_LENGTH);
  return crypto.timingSafeEqual(candidate, Buffer.from(key, 'hex'));
}

function parseCredentials(input: unknown): { username: string; password: string } {
  const { username, password } = (input ?? {}) as Record<string, unknown>;
  if (typeof username !== 'string' || typeof password !== 'string') {
    throw new AppError('INVALID_PAYLOAD', 'Identifiant et mot de passe requis.');
  }
  return { username: username.trim().toLowerCase(), password };
}

export async function createUser(
  username: string,
  password: string,
  role: UserRole = 'USER'
): Promise<User> {
  return prisma.user.create({
    data: { username, passwordHash: await hashPassword(password), role },
  });
}

/** Inscription publique : crée toujours un compte USER, jamais un ADMIN. */
export async function register(input: unknown): Promise<User> {
  const { username, password } = parseCredentials(input);
  if (!USERNAME_RE.test(username)) {
    throw new AppError(
      'INVALID_USERNAME',
      'L’identifiant doit contenir 3 à 24 caractères : lettres sans accent, chiffres, « - » ou « _ ».'
    );
  }
  if (password.length < 8 || password.length > 100) {
    throw new AppError(
      'INVALID_PASSWORD',
      'Le mot de passe doit contenir entre 8 et 100 caractères.'
    );
  }
  if (await prisma.user.findUnique({ where: { username } })) {
    throw new AppError('USERNAME_TAKEN', 'Cet identifiant est déjà pris.');
  }
  return createUser(username, password);
}

export async function login(input: unknown): Promise<User> {
  const { username, password } = parseCredentials(input);
  const user = await prisma.user.findUnique({ where: { username } });
  // Même message dans les deux cas : on ne révèle pas quels comptes existent.
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    throw new AppError('BAD_CREDENTIALS', 'Identifiant ou mot de passe incorrect.');
  }
  return user;
}

export async function createSession(userId: string): Promise<string> {
  const session = await prisma.userSession.create({
    data: { userId, expiresAt: new Date(Date.now() + SESSION_DURATION_MS) },
  });
  return session.id;
}

export async function deleteSession(sessionId: string): Promise<void> {
  if (!UUID_RE.test(sessionId)) return;
  await prisma.userSession.deleteMany({ where: { id: sessionId } });
}

export async function getSessionUser(sessionId: string | undefined): Promise<UserDTO | null> {
  if (!sessionId || !UUID_RE.test(sessionId)) return null;
  const session = await prisma.userSession.findUnique({
    where: { id: sessionId },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date()) return null;
  return toUserDTO(session.user);
}
