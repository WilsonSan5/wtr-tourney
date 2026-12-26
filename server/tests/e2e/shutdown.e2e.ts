/**
 * Arrêt du vrai serveur (src/index.ts), lancé dans son propre processus.
 * Attention : au démarrage, il remet tous les joueurs de la base hors ligne.
 * Même lancement que matchFlow.e2e.ts.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { io as connectSocket } from 'socket.io-client';
import { prisma } from '../../src/db.js';
import { createTournament } from '../../src/services/lobbyService.js';
import { RUN, createTestUser, sleep } from './testServer.js';

const userIds: string[] = [];
after(async () => {
  await prisma.tournament.deleteMany({ where: { name: { startsWith: RUN } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

async function freePort(): Promise<number> {
  const probe = createServer().listen(0);
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  return port;
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  test(`${signal} : flux SSE et WebSocket fermés, puis arrêt sans erreur`, async () => {
    const port = await freePort();
    const url = `http://localhost:${port}`;
    const server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
      env: { ...process.env, PORT: String(port) },
    });
    let output = '';
    server.stdout.on('data', (data) => (output += data));
    server.stderr.on('data', (data) => (output += data));
    const exited = once(server, 'exit');

    try {
      for (let i = 0; i < 100 && !output.includes('Serveur prêt'); i++) await sleep(100);

      const user = await createTestUser();
      userIds.push(user.id);
      const { tournament } = await createTournament({ name: `${RUN} arrêt` });
      const headers = { cookie: user.cookie };
      const streams = await Promise.all([
        fetch(`${url}/api/stream`, { headers }),
        fetch(`${url}/api/tournaments/${tournament.code}/notifications/stream`),
      ]);
      // text() ne se termine normalement que si le serveur ferme le flux proprement.
      const ended = Promise.all(streams.map((s) => s.text()));

      const socket = connectSocket(url, {
        transports: ['websocket'],
        reconnection: false,
        extraHeaders: headers,
      });
      await new Promise<void>((resolve) => socket.on('connect', resolve));
      const disconnected = new Promise((resolve) => socket.on('disconnect', resolve));

      const start = Date.now();
      server.kill(signal);
      server.kill(signal); // reçu deux fois, comme avec Ctrl+C dans un terminal

      const [code] = await exited;
      assert.equal(code, 0, output);
      assert.ok(Date.now() - start < 3_000, 'arrêt rapide');
      await ended;
      // Cette raison laisse le client se reconnecter tout seul.
      assert.equal(await disconnected, 'transport close');
      assert.match(output, /arrêté proprement/);
    } finally {
      server.kill('SIGKILL');
    }
  });
}
