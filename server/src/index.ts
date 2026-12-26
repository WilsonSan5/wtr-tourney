import 'dotenv/config';
import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '@wtr-tourney/shared';
import { apiRouter } from './http/apiRouter.js';
import { resetOnlineStatuses } from './services/lobbyService.js';
import { handleShutdownSignals } from './shutdown.js';
import { notificationHub } from './sse/notificationHub.js';
import {
  registerSocketHandlers,
  SOCKET_OPTIONS,
  type SocketSessionData,
} from './sockets/index.js';

const PORT = Number(process.env.PORT ?? 3001);
const CLIENT_URL = process.env.CLIENT_URL ?? 'http://localhost:5173';

const app = express();

app.use(
  cors({
    origin: CLIENT_URL,
    credentials: true,
  })
);
app.use(express.json());

// Endpoint de santé
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'wtr-tourney-server' });
});

// Flux SSE dédié aux notifications globales admin
app.get('/api/tournaments/:code/notifications/stream', (req, res) =>
  notificationHub.handleStream(req, res)
);

// Comptes, actualités et flux SSE du site (actualités, notifications, tableau de bord)
app.use('/api', apiRouter);

const httpServer = http.createServer(app);

// Serveur Socket.IO forcé sur WebSocket pour tous les autres événements
const io = new Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketSessionData
>(httpServer, {
  cors: {
    origin: CLIENT_URL,
    credentials: true,
  },
  ...SOCKET_OPTIONS,
});

registerSocketHandlers(io);
handleShutdownSignals(httpServer, io);

await resetOnlineStatuses();

httpServer.listen(PORT, () => {
  console.log(`[WTR-Tourney] Serveur prêt sur http://localhost:${PORT}`);
  console.log(`[WTR-Tourney] WebSocket (Socket.IO) + SSE actifs`);
});
