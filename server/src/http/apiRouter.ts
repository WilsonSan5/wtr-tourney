import { Router, type NextFunction, type Request, type Response } from 'express';
import type { User } from '@prisma/client';
import type { UserDTO } from '@wtr-tourney/shared';
import { liveHub } from '../sse/liveHub.js';
import {
  createSession,
  deleteSession,
  getSessionUser,
  login,
  register,
  toUserDTO,
} from '../services/authService.js';
import { refreshDashboard } from '../services/dashboardService.js';
import { AppError, toActionError } from '../services/errors.js';
import { createNews, listLatestNews } from '../services/newsService.js';
import {
  listUserNotifications,
  markNotificationsRead,
} from '../services/userNotificationService.js';
import { clearSessionCookie, readSessionId, setSessionCookie } from './sessionCookie.js';

export const apiRouter = Router();

async function requireUser(req: Request): Promise<UserDTO> {
  const user = await getSessionUser(readSessionId(req.headers.cookie));
  if (!user) throw new AppError('UNAUTHORIZED', 'Vous devez vous connecter.');
  return user;
}

// --- Comptes ---------------------------------------------------------------

async function openSession(res: Response, user: User): Promise<void> {
  setSessionCookie(res, await createSession(user.id));
  res.json({ user: toUserDTO(user) });
}

apiRouter.post('/auth/register', async (req, res) => {
  await openSession(res, await register(req.body));
  refreshDashboard();
});

apiRouter.post('/auth/login', async (req, res) => {
  await openSession(res, await login(req.body));
});

apiRouter.post('/auth/logout', async (req, res) => {
  const sessionId = readSessionId(req.headers.cookie);
  if (sessionId) {
    await deleteSession(sessionId);
    liveHub.closeSession(sessionId);
  }
  clearSessionCookie(res);
  res.status(204).end();
});

/** `user: null` si personne n'est connecté : ce n'est pas une erreur. */
apiRouter.get('/auth/me', async (req, res) => {
  res.json({ user: await getSessionUser(readSessionId(req.headers.cookie)) });
});

// --- Flux SSE du site ------------------------------------------------------

apiRouter.get('/stream', async (req, res) => {
  const user = await requireUser(req);
  if (res.destroyed) return; // onglet fermé pendant la vérification
  const client = liveHub.open(res, user, readSessionId(req.headers.cookie)!, refreshDashboard);
  refreshDashboard();

  // Le client est abonné AVANT la lecture en base : rien ne peut se perdre
  // entre les deux. Un doublon éventuel est écarté côté client grâce à l'id.
  const [news, notifications] = await Promise.all([
    listLatestNews(),
    listUserNotifications(user.id),
  ]);
  liveHub.send([client], 'init', { news, notifications });
});

// --- Actualités et notifications -------------------------------------------

apiRouter.post('/news', async (req, res) => {
  const user = await requireUser(req);
  if (user.role !== 'ADMIN') {
    throw new AppError('FORBIDDEN', 'Seul un administrateur peut publier une actualité.');
  }
  const news = await createNews(req.body, user.username);
  liveHub.send(liveHub.all(), 'news', news);
  res.status(201).json({ news });
});

apiRouter.post('/notifications/read', async (req, res) => {
  const user = await requireUser(req);
  await markNotificationsRead(user.id);
  res.status(204).end();
});

// --- Erreurs ---------------------------------------------------------------

const HTTP_STATUS: Record<string, number> = {
  UNAUTHORIZED: 401,
  BAD_CREDENTIALS: 401,
  FORBIDDEN: 403,
  USERNAME_TAKEN: 409,
  INTERNAL_ERROR: 500,
};

apiRouter.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err);
  const error = toActionError(err);
  res.status(HTTP_STATUS[error.code] ?? 400).json(error);
});
