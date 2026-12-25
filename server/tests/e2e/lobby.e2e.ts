/**
 * Tests de bout en bout du lobby : places, présence, reprise après coupure et
 * payloads malformés. Même lancement que matchFlow.e2e.ts.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Socket } from 'socket.io-client';
import { MAX_PLAYERS } from '@wtr-tourney/shared';
import { prisma } from '../../src/db.js';
import { startTournament } from '../../src/services/bracketService.js';
import {
  createTournament,
  joinTournament,
  resetOnlineStatuses,
} from '../../src/services/lobbyService.js';
import { OFFLINE_DELAY_MS } from '../../src/sockets/presence.js';
import { RUN, call, createTestUser, sleep, startTestServer, type TestServer } from './testServer.js';

let server: TestServer;
before(async () => {
  server = await startTestServer();
});
after(() => server.close());

/** Salon avec `count` joueurs inscrits, via les services (sans socket). */
async function roomWith(count: number) {
  const { tournament, admin } = await createTournament({ name: `${RUN} lobby` });
  for (let i = 0; i < count; i++) {
    await joinTournament({ code: tournament.code, nickname: `Joueur${i}` });
  }
  return { id: tournament.id, code: tournament.code, adminId: admin.id };
}

const countPlayers = (tournamentId: string) =>
  prisma.player.count({ where: { tournamentId, role: 'PLAYER' } });

describe('inscriptions simultanées', () => {
  test('16e place : une seule demande acceptée, les autres reçoivent TOURNAMENT_FULL', async () => {
    // Répété : une course ne se produit pas à tous les coups.
    for (let i = 0; i < 5; i++) {
      const room = await roomWith(MAX_PLAYERS - 1);
      const results = await Promise.allSettled(
        ['Ana', 'Ben', 'Cleo', 'Dan'].map((nickname) => joinTournament({ code: room.code, nickname }))
      );
      const refused = results.filter((r) => r.status === 'rejected');
      assert.equal(refused.length, 3);
      for (const r of refused) assert.equal(r.reason.code, 'TOURNAMENT_FULL');
      assert.equal(await countPlayers(room.id), MAX_PLAYERS);
    }
  });

  test('un compte qui rejoint depuis deux onglets n’est inscrit qu’une fois', async () => {
    const room = await roomWith(0);
    const user = await createTestUser();
    const [a, b] = await Promise.all(
      ['Ana', 'Ana'].map((nickname) => joinTournament({ code: room.code, nickname, userId: user.id }))
    );
    assert.equal(a.player.id, b.player.id);
    assert.equal(await countPlayers(room.id), 1);
  });

  test('inscription pendant le lancement : tout inscrit est dans l’arbre', async () => {
    for (let i = 0; i < 5; i++) {
      const room = await roomWith(3);
      await Promise.allSettled([
        startTournament({ tournamentId: room.id, adminPlayerId: room.adminId, mode: 'RANDOM' }),
        joinTournament({ code: room.code, nickname: 'Retardataire' }),
      ]);
      const matches = await prisma.match.findMany({ where: { tournamentId: room.id } });
      const inBracket = new Set(matches.flatMap((m) => [m.player1Id, m.player2Id]).filter(Boolean));
      assert.equal(inBracket.size, await countPlayers(room.id));
    }
  });
});

/** Un admin et une joueuse connectés au même salon. */
async function connectedRoom() {
  const [adminUser, aliceUser] = [await createTestUser('ADMIN'), await createTestUser()];
  const admin = server.connect(adminUser.cookie);
  const { code } = await call(admin, 'tournament:create', { name: `${RUN} présence` });

  /** Statuts d'Alice vus par l'admin, dans l'ordre. */
  const seen: boolean[] = [];
  admin.on('players:updated', (players: any[]) => {
    const alice = players.find((p) => p.nickname === 'Alice');
    if (alice) seen.push(alice.isOnline);
  });

  const alice = server.connect(aliceUser.cookie, true);
  const { self } = await call(alice, 'tournament:join', { code, nickname: 'Alice' });
  return { admin, alice, aliceId: self.id as string, aliceCookie: aliceUser.cookie, code, seen };
}

/** Coupe le réseau côté client (sans déconnexion volontaire). */
function cutNetwork(socket: Socket): void {
  socket.io.engine.close();
}

const reconnected = (socket: Socket) =>
  new Promise<void>((resolve) => socket.once('connect', () => resolve()));

describe('présence', () => {
  test('F5 : le statut ne clignote pas ; départ réel : hors ligne après le délai', async () => {
    const { alice, aliceCookie, code, seen } = await connectedRoom();

    alice.close();
    await sleep(500);
    const reloaded = server.connect(aliceCookie);
    await call(reloaded, 'tournament:join', { code });
    await sleep(OFFLINE_DELAY_MS + 500);
    assert.ok(!seen.includes(false), 'jamais vue hors ligne pendant le F5');

    reloaded.close();
    await sleep(OFFLINE_DELAY_MS - 1000);
    assert.ok(!seen.includes(false), 'encore en ligne pendant le délai de grâce');
    await sleep(1500);
    assert.equal(seen.at(-1), false);
  });

  test('démarrage du serveur : plus aucun statut « en ligne » fantôme', async () => {
    const room = await roomWith(2);
    const online = () => prisma.player.count({ where: { tournamentId: room.id, isOnline: true } });
    assert.ok((await online()) > 0);
    await resetOnlineStatuses();
    assert.equal(await online(), 0);
  });
});

describe('coupure réseau', () => {
  test('la session est rétablie et les messages manqués arrivent une seule fois', async () => {
    const { admin, alice, seen } = await connectedRoom();
    const messages: string[] = [];
    alice.on('chat:message', (m: any) => messages.push(m.content));
    await call(admin, 'chat:send', { content: 'avant' });
    await sleep(100);

    cutNetwork(alice);
    await call(admin, 'chat:send', { content: 'pendant 1' });
    await call(admin, 'chat:send', { content: 'pendant 2' });
    await reconnected(alice);
    assert.equal(alice.recovered, true);

    // Sans nouveau tournament:join, Alice est toujours dans le salon.
    await call(alice, 'chat:send', { content: 'après' });
    await sleep(100);
    assert.deepEqual(messages, ['avant', 'pendant 1', 'pendant 2', 'après']);
    await sleep(OFFLINE_DELAY_MS);
    assert.ok(!seen.includes(false), 'jamais vue hors ligne');
  });

  test('un joueur exclu pendant la coupure ne revient pas dans le salon', async () => {
    const { admin, alice, aliceId } = await connectedRoom();
    await call(admin, 'chat:send', { content: 'avant' });
    await sleep(100);
    const kicked = new Promise((resolve) => alice.once('player:kicked', resolve));

    cutNetwork(alice);
    await call(admin, 'admin:kick_player', { playerId: aliceId });
    await kicked;

    const messages: string[] = [];
    alice.on('chat:message', (m: any) => messages.push(m.content));
    await call(admin, 'chat:send', { content: 'entre nous' });
    await assert.rejects(call(alice, 'chat:send', { content: 'coucou' }), /UNAUTHORIZED/);
    await sleep(100);
    assert.deepEqual(messages, []);
  });
});

test('payloads malformés : refus clair, et le serveur reste debout', async () => {
  const { admin } = await connectedRoom();
  for (const event of ['tournament:create', 'tournament:join', 'admin:kick_player']) {
    for (const payload of [null, 42, 'texte', [], {}, { name: {}, code: {}, playerId: {} }]) {
      await assert.rejects(call(admin, event, payload), /INVALID_PAYLOAD/);
    }
    // Un ack qui n'est pas une fonction faisait tomber tout le processus.
    admin.emit(event, null, 'pas une fonction');
  }
  await sleep(200);
  await call(admin, 'chat:send', { content: 'toujours là' });
});
