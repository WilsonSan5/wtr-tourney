import type { Response } from 'express';

const HEARTBEAT_INTERVAL_MS = 25_000;
/** Délai avant qu'EventSource se reconnecte tout seul après une coupure. */
const RETRY_DELAY_MS = 3_000;

/** Ouvre un flux SSE ; `onClose` est appelé une fois, quand il se ferme. */
export function openSseStream(res: Response, onClose: () => void): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`retry: ${RETRY_DELAY_MS}\n\n`);

  // Un commentaire régulier évite qu'un proxy coupe une connexion inactive.
  const heartbeat = setInterval(() => writeFrame(res, ': ping\n\n'), HEARTBEAT_INTERVAL_MS);

  // Sans écouteur « error », une erreur d'écriture arrêterait tout le serveur.
  res.on('error', () => res.destroy());
  res.on('close', () => {
    clearInterval(heartbeat);
    onClose();
  });
}

/** Écrit sur le flux, sauf s'il est terminé ou coupé. */
export function writeFrame(res: Response, frame: string): void {
  if (!res.writableEnded && !res.destroyed) res.write(frame);
}
