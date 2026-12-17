/**
 * Tests de bout en bout du périmètre « duels & contestations ».
 *
 * Ils tournent contre un vrai serveur Socket.IO et une vraie base PostgreSQL :
 *   docker compose up -d postgres
 *   npm run test:e2e --workspace=@wtr-tourney/server
 *
 * DATABASE_URL est lu depuis server/.env (voir .env.example). Les tournois de
 * test sont créés avec des codes aléatoires et ne gênent pas les autres données.
 */
import 'dotenv/config';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';
import { prisma } from '../../src/db.js';
import { registerSocketHandlers } from '../../src/sockets/index.js';
import { createTournament, joinTournament } from '../../src/services/lobbyService.js';
import { startTournament } from '../../src/services/bracketService.js';
import {
  contestMatchResult,
  reportMatchResult,
  resolveDispute,
  validateMatchResult,
} from '../../src/services/matchService.js';

// ---------------------------------------------------------------------------
// Serveur de test
// ---------------------------------------------------------------------------

let httpServer: http.Server;
let ioServer: Server;
let url: string;
const sockets: Socket[] = [];

before(async () => {
  httpServer = http.createServer();
  ioServer = new Server(httpServer, { transports: ['websocket'] });
  registerSocketHandlers(ioServer as never);
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
});

after(async () => {
  sockets.forEach((s) => s.close());
  ioServer.close();
  await prisma.$disconnect();
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Émet un événement et attend l'ack ; échoue le test si le serveur refuse. */
function call<T = any>(socket: Socket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    socket.emit(event, payload, (res: any) =>
      res.ok ? resolve(res.data) : reject(new Error(`${event}: ${res.error.code}`))
    );
  });
}

/** Un client connecté qui enregistre les événements reçus. */
interface TestClient {
  name: string;
  socket: Socket;
  playerId?: string;
  assigned: string[];
  disputes: string[];
  finished: number;
}

function newClient(name: string): TestClient {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  sockets.push(socket);
  const client: TestClient = { name, socket, assigned: [], disputes: [], finished: 0 };
  socket.on('match:assigned', (p: any) => client.assigned.push(p.match.id));
  socket.on('dispute:created', (p: any) => client.disputes.push(p.match.id));
  socket.on('tournament:updated', (t: any) => {
    if (t.status === 'FINISHED') client.finished++;
  });
  return client;
}

// ---------------------------------------------------------------------------
// 1. Concurrence : deux actions simultanées sur le même duel
// ---------------------------------------------------------------------------

/** Tournoi de 4 joueurs démarré, via les services (sans socket). */
async function startedTournamentOf4() {
  const { tournament, admin } = await createTournament({
    name: `E2E concurrence ${Date.now()}`,
    adminNickname: 'Admin',
  });
  for (const nickname of ['Alice', 'Bob', 'Carol', 'Dave']) {
    await joinTournament({ code: tournament.code, nickname });
  }
  const { matches } = await startTournament({
    tournamentId: tournament.id,
    adminPlayerId: admin.id,
    mode: 'RANDOM',
  });
  const [semi1, semi2] = matches.filter((m) => m.round === 1);
  return { tid: tournament.id, adminId: admin.id, semi1, semi2 };
}

const succeeded = (results: PromiseSettledResult<unknown>[]) =>
  results.filter((r) => r.status === 'fulfilled').length;

describe('concurrence sur un duel', () => {
  test('deux déclarations simultanées : une seule est acceptée', async () => {
    const { tid, semi1: m } = await startedTournamentOf4();
    const results = await Promise.allSettled([
      reportMatchResult({ tournamentId: tid, playerId: m.player1Id!, matchId: m.id, winnerId: m.player1Id!, scoreP1: 2, scoreP2: 0 }),
      reportMatchResult({ tournamentId: tid, playerId: m.player2Id!, matchId: m.id, winnerId: m.player2Id!, scoreP1: 0, scoreP2: 2 }),
    ]);
    assert.equal(succeeded(results), 1);
  });

  test('validation et contestation simultanées : une seule est acceptée', async () => {
    const { tid, semi1: m } = await startedTournamentOf4();
    await reportMatchResult({ tournamentId: tid, playerId: m.player1Id!, matchId: m.id, winnerId: m.player1Id!, scoreP1: 2, scoreP2: 0 });
    const results = await Promise.allSettled([
      validateMatchResult({ tournamentId: tid, playerId: m.player2Id!, matchId: m.id }),
      contestMatchResult({ tournamentId: tid, playerId: m.player2Id!, matchId: m.id, reason: 'Score faux' }),
    ]);
    assert.equal(succeeded(results), 1);
  });

  test('validation joueur et arbitrage admin simultanés : un seul finalise', async () => {
    const { tid, adminId, semi1: m } = await startedTournamentOf4();
    await reportMatchResult({ tournamentId: tid, playerId: m.player1Id!, matchId: m.id, winnerId: m.player1Id!, scoreP1: 2, scoreP2: 0 });
    const results = await Promise.allSettled([
      validateMatchResult({ tournamentId: tid, playerId: m.player2Id!, matchId: m.id }),
      resolveDispute({ tournamentId: tid, adminPlayerId: adminId, matchId: m.id, action: 'RESOLVE', winnerId: m.player2Id!, scoreP1: 0, scoreP2: 1 }),
    ]);
    assert.equal(succeeded(results), 1);
  });

  test('deux demi-finales validées en même temps remplissent toutes deux la finale', async () => {
    const { tid, semi1, semi2 } = await startedTournamentOf4();
    for (const m of [semi1, semi2]) {
      await reportMatchResult({ tournamentId: tid, playerId: m.player1Id!, matchId: m.id, winnerId: m.player1Id!, scoreP1: 1, scoreP2: 0 });
    }
    const results = await Promise.all(
      [semi1, semi2].map((m) => validateMatchResult({ tournamentId: tid, playerId: m.player2Id!, matchId: m.id }))
    );
    const final = await prisma.match.findFirstOrThrow({ where: { tournamentId: tid, round: 2 } });
    assert.equal(final.status, 'PENDING');
    assert.ok(final.player1Id && final.player2Id);
    // La finale n'est annoncée (match:assigned) qu'une seule fois.
    assert.equal(results.filter((r) => r.newlyAssignedMatch).length, 1);
  });
});

// ---------------------------------------------------------------------------
// 2. Événements temps réel sur un tournoi complet
// ---------------------------------------------------------------------------

async function playFullTournament(playerCount: number) {
  const admin = newClient('Admin');
  const { code } = await call(admin.socket, 'tournament:create', {
    name: `E2E ${playerCount} joueurs ${Date.now()}`,
    adminNickname: 'Admin',
  });
  const tid = (await prisma.tournament.findUniqueOrThrow({ where: { code } })).id;

  const players: TestClient[] = [];
  for (let i = 0; i < playerCount; i++) {
    const client = newClient(`P${i}`);
    const state = await call(client.socket, 'tournament:join', { code, nickname: `P${i}` });
    client.playerId = state.self.id;
    players.push(client);
  }

  // Deuxième onglet du joueur P0 (même session) : il doit tout recevoir aussi.
  const { sessionToken } = await prisma.player.findUniqueOrThrow({ where: { id: players[0].playerId! } });
  const secondTab = newClient('P0 (onglet 2)');
  await call(secondTab.socket, 'tournament:join', { code, sessionToken });
  secondTab.playerId = players[0].playerId;

  const everyone = [admin, ...players, secondTab];
  const clientOf = (playerId: string) => everyone.find((c) => c.playerId === playerId)!;
  const announced = new Set<string>();
  let disputeTested = false;

  await call(admin.socket, 'admin:start_tournament', { mode: 'RANDOM' });
  await sleep(50);

  for (;;) {
    const pending = await prisma.match.findMany({
      where: { tournamentId: tid, status: 'PENDING' },
      orderBy: [{ round: 'asc' }, { position: 'asc' }],
    });
    if (pending.length === 0) break;

    // match:assigned : reçu par les deux joueurs du duel (tous leurs onglets), et personne d'autre.
    for (const match of pending.filter((m) => !announced.has(m.id))) {
      announced.add(match.id);
      for (const c of everyone) {
        const inMatch = c.playerId === match.player1Id || c.playerId === match.player2Id;
        assert.equal(
          c.assigned.filter((id) => id === match.id).length,
          inMatch ? 1 : 0,
          `match:assigned T${match.round}#${match.position} pour ${c.name}`
        );
      }
    }

    const match = pending[0];
    const p1 = clientOf(match.player1Id!);
    const p2 = clientOf(match.player2Id!);

    if (!disputeTested && playerCount >= 3) {
      disputeTested = true;

      // Contestation : dispute:created n'arrive que chez l'admin.
      await call(p1.socket, 'match:report', { matchId: match.id, winnerId: p1.playerId, scoreP1: 3, scoreP2: 0 });
      await call(p2.socket, 'match:contest', { matchId: match.id, reason: 'Score faux' });
      await sleep(50);
      for (const c of everyone) {
        assert.equal(c.disputes.filter((id) => id === match.id).length, c === admin ? 1 : 0, `dispute:created pour ${c.name}`);
      }

      // Arbitrage RESET : le duel repart de zéro.
      await call(admin.socket, 'admin:resolve_dispute', { matchId: match.id, action: 'RESET' });
      const reset = await prisma.match.findUniqueOrThrow({ where: { id: match.id } });
      assert.equal(reset.status, 'PENDING');
      assert.equal(reset.reportedById, null);

      // Arbitrage RESOLVE : l'admin tranche pour p2, p1 est éliminé.
      await call(p1.socket, 'match:report', { matchId: match.id, winnerId: p1.playerId, scoreP1: 3, scoreP2: 0 });
      await call(p2.socket, 'match:contest', { matchId: match.id, reason: 'Toujours faux' });
      await call(admin.socket, 'admin:resolve_dispute', { matchId: match.id, action: 'RESOLVE', winnerId: p2.playerId, scoreP1: 1, scoreP2: 2 });
      const resolved = await prisma.match.findUniqueOrThrow({ where: { id: match.id } });
      assert.equal(resolved.winnerId, p2.playerId);
      assert.ok(resolved.resolvedByAdmin);
      assert.ok((await prisma.player.findUniqueOrThrow({ where: { id: p1.playerId! } })).isEliminated);
    } else {
      await call(p1.socket, 'match:report', { matchId: match.id, winnerId: p1.playerId, scoreP1: 2, scoreP2: 1 });
      await call(p2.socket, 'match:validate', { matchId: match.id });
    }
    await sleep(50);
  }

  // Fin du tournoi : statut, vainqueur, éliminés et événement reçu par tous.
  const tournament = await prisma.tournament.findUniqueOrThrow({ where: { id: tid } });
  assert.equal(tournament.status, 'FINISHED');
  assert.ok(tournament.winnerId);
  assert.equal(
    await prisma.player.count({ where: { tournamentId: tid, role: 'PLAYER', isEliminated: true } }),
    playerCount - 1
  );
  assert.equal(await prisma.match.count({ where: { tournamentId: tid, status: { not: 'VALIDATED' } } }), 0);
  for (const c of everyone) {
    assert.equal(c.finished, 1, `tournament:updated FINISHED pour ${c.name}`);
  }
  assert.equal(announced.size, playerCount - 1, 'un duel annoncé par élimination');
}

describe('événements temps réel sur un tournoi complet', () => {
  // 2 = finale directe ; 3, 5, 11 = exemptions (BYE) ; 8, 16 = arbre plein.
  for (const playerCount of [2, 3, 5, 8, 11, 16]) {
    test(`${playerCount} joueurs : match:assigned, dispute:created, arbitrage et fin du tournoi`, () =>
      playFullTournament(playerCount));
  }
});
