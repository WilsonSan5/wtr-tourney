import type { Server as HttpServer } from 'node:http';
import { prisma } from './db.js';
import { liveHub } from './sse/liveHub.js';
import { notificationHub } from './sse/notificationHub.js';
import type { TypedIOServer } from './sockets/index.js';

const MAX_SHUTDOWN_MS = 5_000;

/** Ferme le serveur HTTP, les WebSockets et tous les flux SSE. */
export async function closeServer(httpServer: HttpServer, io: TypedIOServer): Promise<void> {
  // io.close() ferme aussi le serveur HTTP. Il attend la fin des requêtes en
  // cours, donc des flux SSE : on les termine sans attendre son retour.
  const closed = io.close();
  notificationHub.closeAll();
  liveHub.closeAll();
  httpServer.closeIdleConnections();
  await closed;
}

/** Arrêt propre sur Ctrl+C (SIGINT) ou `docker compose stop` (SIGTERM). */
export function handleShutdownSignals(httpServer: HttpServer, io: TypedIOServer): void {
  let stopping = false;

  const stop = async (signal: string) => {
    if (stopping) return; // tsx et le terminal peuvent envoyer le signal deux fois
    stopping = true;
    console.log(`[WTR-Tourney] ${signal} reçu : fermeture des connexions...`);

    // Une connexion bloquée ne doit pas empêcher l'arrêt.
    setTimeout(() => process.exit(1), MAX_SHUTDOWN_MS).unref();
    await closeServer(httpServer, io);
    await prisma.$disconnect();
    console.log('[WTR-Tourney] Serveur arrêté proprement');
    process.exit(0);
  };

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => void stop(signal));
  }
}
