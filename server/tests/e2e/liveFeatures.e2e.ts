/**
 * Tests de bout en bout : comptes, actualités, notifications personnelles et
 * tableau de bord. Même lancement que matchFlow.e2e.ts.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { DashboardDTO, LiveStreamEvents } from '@wtr-tourney/shared';
import { prisma } from '../../src/db.js';
import {
  RUN,
  call,
  createTestUser,
  sleep,
  startTestServer,
  TEST_PASSWORD,
  uniqueName,
  type TestServer,
} from './testServer.js';

let server: TestServer;
before(async () => {
  server = await startTestServer();
});
after(() => server.close());

function post(path: string, body: unknown, cookie?: string): Promise<Response> {
  return fetch(`${server.url}/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

/** Onglet ouvert sur le site : lit le flux SSE et garde les événements reçus. */
async function openTab(cookie: string) {
  const controller = new AbortController();
  const res = await fetch(`${server.url}/api/stream`, { headers: { cookie }, signal: controller.signal });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type')!, /text\/event-stream/);

  const events: Array<{ event: string; data: any }> = [];
  let ended = false;
  void (async () => {
    let buffer = '';
    const decoder = new TextDecoder();
    for await (const chunk of res.body!) {
      buffer += decoder.decode(chunk as Uint8Array, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop()!;
      for (const frame of frames) {
        const event = frame.match(/^event: (.*)$/m)?.[1];
        if (event) events.push({ event, data: JSON.parse(frame.match(/^data: (.*)$/m)![1]) });
      }
    }
    ended = true;
  })().catch(() => (ended = true));

  const received = <E extends keyof LiveStreamEvents>(event: E): Array<LiveStreamEvents[E]> =>
    events.filter((e) => e.event === event).map((e) => e.data);
  const tab = {
    received,
    messages: () => received('notification').map((n) => n.message),
    isEnded: () => ended,
    close: () => controller.abort(),
  };
  await until(() => received('init').length === 1, 'init reçu');
  return tab;
}

async function until(condition: () => boolean, label: string): Promise<void> {
  // Plus long que le délai de grâce avant de passer hors ligne (4 s).
  for (let i = 0; i < 140; i++) {
    if (condition()) return;
    await sleep(50);
  }
  assert.fail(`Délai dépassé : ${label}`);
}

describe('comptes', () => {
  test('inscription, connexion, session et déconnexion', async () => {
    const username = uniqueName();
    const registered = await post('/auth/register', { username, password: TEST_PASSWORD, role: 'ADMIN' });
    const { user } = (await registered.json()) as any;
    // Le rôle envoyé par le client est ignoré : personne ne se crée un compte admin.
    assert.equal(user.role, 'USER');
    assert.match(registered.headers.get('set-cookie')!, /HttpOnly/);

    assert.equal((await post('/auth/register', { username, password: TEST_PASSWORD })).status, 409);
    assert.equal((await post('/auth/login', { username, password: 'mauvais-mdp' })).status, 401);
    assert.equal((await post('/auth/login', { username: { not: '' }, password: 'x' })).status, 400);

    const res = await post('/auth/login', { username: username.toUpperCase(), password: TEST_PASSWORD });
    assert.equal(res.status, 200);
    const cookie = res.headers.get('set-cookie')!.split(';')[0];
    const me = async () =>
      ((await (await fetch(`${server.url}/api/auth/me`, { headers: { cookie } })).json()) as any).user;
    assert.equal((await me()).username, username);

    const tab = await openTab(cookie);
    await post('/auth/logout', {}, cookie);
    assert.equal(await me(), null);
    await until(tab.isEnded, 'flux SSE fermé à la déconnexion');

    await prisma.user.delete({ where: { username } });
  });

  test('sans session : flux SSE et WebSocket refusés', async () => {
    assert.equal((await fetch(`${server.url}/api/stream`)).status, 401);
    for (const cookie of [undefined, 'wtr_session=nimporte-quoi']) {
      const socket = server.connect(cookie);
      const message = await new Promise((resolve) => {
        socket.on('connect_error', (err) => resolve(err.message));
        socket.on('connect', () => resolve('connecté'));
      });
      assert.equal(message, 'UNAUTHORIZED');
    }
  });

  test('un USER ne peut ni créer de tournoi ni publier d’actualité', async () => {
    const user = await createTestUser();
    await assert.rejects(call(server.connect(user.cookie), 'tournament:create', { name: `${RUN} interdit` }), /FORBIDDEN/);
    assert.equal((await post('/news', { title: RUN, content: 'x' }, user.cookie)).status, 403);
  });

  test('le jeton d’un autre compte ne permet pas de prendre sa place', async () => {
    const [admin, alice, eve] = [await createTestUser('ADMIN'), await createTestUser(), await createTestUser()];
    const { code } = await call(server.connect(admin.cookie), 'tournament:create', { name: `${RUN} jeton` });
    const state = await call(server.connect(alice.cookie), 'tournament:join', { code, nickname: 'Alice' });
    await assert.rejects(
      call(server.connect(eve.cookie), 'tournament:join', { code, sessionToken: state.self.sessionToken }),
      /SESSION_NOT_FOUND/
    );
  });
});

describe('actualités', () => {
  test('reçues par tous les comptes connectés, puis rejouées à la connexion', async () => {
    const [admin, alice, bob] = [await createTestUser('ADMIN'), await createTestUser(), await createTestUser()];
    const tabs = [await openTab(admin.cookie), await openTab(alice.cookie)];

    const res = await post('/news', { title: `${RUN} annonce`, content: 'Bonjour' }, admin.cookie);
    assert.equal(res.status, 201);
    for (const tab of tabs) await until(() => tab.received('news').length === 1, 'actualité reçue');

    // Bob était hors ligne : il la trouve dans `init`.
    const late = await openTab(bob.cookie);
    assert.ok(late.received('init')[0].news.some((n) => n.title === `${RUN} annonce`));

    assert.equal((await post('/news', { title: '  ', content: 'x' }, admin.cookie)).status, 400);
    [...tabs, late].forEach((t) => t.close());
  });
});

describe('notifications personnelles et tableau de bord', () => {
  test('déroulé complet d’un duel contesté', async () => {
    const [admin, alice, bob, carol] = [
      await createTestUser('ADMIN'),
      await createTestUser(),
      await createTestUser(),
      await createTestUser(),
    ];
    const adminTab = await openTab(admin.cookie);
    const lastDashboard = () => adminTab.received('dashboard').at(-1) as DashboardDTO;

    const adminSocket = server.connect(admin.cookie);
    const { code } = await call(adminSocket, 'tournament:create', { name: `${RUN} duel` });
    const room = () => lastDashboard()?.rooms.find((r) => r.code === code);

    const join = async (user: typeof alice, nickname: string) => {
      const socket = server.connect(user.cookie);
      const state = await call(socket, 'tournament:join', { code, nickname });
      return { socket, playerId: state.self.id as string };
    };
    const a = await join(alice, 'Alice');
    const b = await join(bob, 'Bob');
    const c = await join(carol, 'Carol');

    // Deux onglets pour Alice : les deux reçoivent, mais elle compte pour un.
    const aliceTabs = [await openTab(alice.cookie), await openTab(alice.cookie)];
    const bobTab = await openTab(bob.cookie);
    const carolTab = await openTab(carol.cookie);
    await until(() => lastDashboard()?.connectedUsers === 4, '4 comptes connectés');
    await until(() => room()?.onlineCount === 4 && room()?.playerCount === 3, 'présence du salon');
    // Le tableau de bord est réservé aux admins.
    assert.equal(bobTab.received('dashboard').length, 0);

    // Exclusion : seule Carol est prévenue, et elle ne peut plus écrire.
    await call(adminSocket, 'admin:kick_player', { playerId: c.playerId });
    await until(() => carolTab.messages().some((m) => m.includes('retiré du salon')), 'exclusion');
    await assert.rejects(call(c.socket, 'chat:send', { content: 'coucou' }), /UNAUTHORIZED/);
    assert.equal(bobTab.messages().length, 0);

    await call(adminSocket, 'admin:start_tournament', { mode: 'RANDOM' });
    for (const tab of [...aliceTabs, bobTab]) {
      await until(() => tab.messages().some((m) => m.includes('est prêt')), 'duel prêt');
    }
    await until(() => room()?.openMatches === 1, 'duel ouvert');

    const match = await prisma.match.findFirstOrThrow({ where: { tournament: { code } } });
    const aliceWins = {
      matchId: match.id,
      winnerId: a.playerId,
      scoreP1: match.player1Id === a.playerId ? 2 : 0,
      scoreP2: match.player1Id === a.playerId ? 0 : 2,
    };
    await call(a.socket, 'match:report', aliceWins);
    await until(() => bobTab.messages().some((m) => m.startsWith('Alice a déclaré')), 'score déclaré');

    await call(b.socket, 'match:contest', { matchId: match.id, reason: 'Faux' });
    await until(() => aliceTabs[0].messages().some((m) => m.startsWith('Bob conteste')), 'contestation');
    await until(() => adminTab.messages().some((m) => m.startsWith('Contestation à arbitrer')), 'arbitrage');
    await until(() => room()?.disputedMatches === 1 && room()?.openMatches === 0, 'duel contesté');

    // Bob ferme tout avant la décision : il la retrouvera à son retour.
    bobTab.close();
    b.socket.close();
    await until(() => lastDashboard().connectedUsers === 3, 'Bob déconnecté');
    await until(() => room()?.onlineCount === 2, 'Bob hors ligne dans le salon');

    await call(adminSocket, 'admin:resolve_dispute', { ...aliceWins, action: 'RESOLVE' });
    await until(() => aliceTabs[1].messages().some((m) => m.includes('tu remportes le tournoi')), 'victoire');
    await until(() => room()?.status === 'FINISHED', 'tournoi terminé');

    const { notifications } = (await openTab(bob.cookie)).received('init')[0];
    assert.match(notifications[0].message, /^Décision de l’admin : tu as perdu contre Alice/);
    assert.equal(notifications[0].tournamentCode, code);
    assert.equal(notifications[0].isRead, false);

    await post('/notifications/read', {}, bob.cookie);
    const again = (await openTab(bob.cookie)).received('init')[0].notifications;
    assert.ok(again.every((n) => n.isRead));
  });
});
