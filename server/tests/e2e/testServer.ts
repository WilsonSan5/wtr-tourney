/** Serveur, comptes et clients partagés par les tests de bout en bout. */
import 'dotenv/config';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { Server } from 'socket.io';
import { io as connectSocket, type Socket } from 'socket.io-client';
import type { UserRole } from '@wtr-tourney/shared';
import { prisma } from '../../src/db.js';
import { apiRouter } from '../../src/http/apiRouter.js';
import { createSession, createUser } from '../../src/services/authService.js';
import { notificationHub } from '../../src/sse/notificationHub.js';
import { registerSocketHandlers, SOCKET_OPTIONS } from '../../src/sockets/index.js';

export const TEST_PASSWORD = 'mot-de-passe-test';
/** Préfixe des données de cette exécution : le nettoyage ne touche qu'à elles. */
export const RUN = `E2E-${Math.random().toString(36).slice(2, 8)}`;
const createdUserIds: string[] = [];

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function uniqueName(): string {
  return `e2e_${Math.random().toString(36).slice(2, 12)}`;
}

export async function createTestUser(role: UserRole = 'USER') {
  const user = await createUser(uniqueName(), TEST_PASSWORD, role);
  createdUserIds.push(user.id);
  return { id: user.id, username: user.username, cookie: `wtr_session=${await createSession(user.id)}` };
}

/** Émet un événement et attend l'ack ; échoue le test si le serveur refuse. */
export function call<T = any>(socket: Socket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    socket.emit(event, payload, (res: any) =>
      res.ok ? resolve(res.data) : reject(new Error(`${event}: ${res.error.code}`))
    );
  });
}

export type TestServer = Awaited<ReturnType<typeof startTestServer>>;

export async function startTestServer() {
  const app = express();
  app.use(express.json());
  app.get('/api/tournaments/:code/notifications/stream', (req, res) =>
    notificationHub.handleStream(req, res)
  );
  app.use('/api', apiRouter);
  const httpServer = http.createServer(app);
  const ioServer = new Server(httpServer, SOCKET_OPTIONS);
  registerSocketHandlers(ioServer as never);
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  const url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
  const sockets: Socket[] = [];

  return {
    url,
    connect(cookie?: string, reconnection = false): Socket {
      const socket = connectSocket(url, {
        transports: ['websocket'],
        forceNew: true,
        reconnection,
        reconnectionDelay: 300,
        extraHeaders: cookie ? { cookie } : undefined,
      });
      sockets.push(socket);
      return socket;
    },
    /** Arrête tout et supprime les données créées par les tests. */
    async close(): Promise<void> {
      sockets.forEach((s) => s.close());
      await sleep(200); // laisse les mises hors ligne se terminer
      ioServer.close();
      httpServer.closeAllConnections();
      await prisma.tournament.deleteMany({ where: { name: { startsWith: RUN } } });
      await prisma.news.deleteMany({ where: { title: { startsWith: RUN } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      await prisma.$disconnect();
    },
  };
}
