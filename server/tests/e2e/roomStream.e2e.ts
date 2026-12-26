/**
 * Tests de bout en bout du flux SSE d'un salon (notifications de l'admin).
 * Même lancement que matchFlow.e2e.ts.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTournament } from '../../src/services/lobbyService.js';
import { notificationHub } from '../../src/sse/notificationHub.js';
import { RUN, call, createTestUser, sleep, startTestServer, type TestServer } from './testServer.js';

let server: TestServer;
before(async () => {
  server = await startTestServer();
});
after(() => server.close());

const streamUrl = (code: string) => `${server.url}/api/tournaments/${code}/notifications/stream`;

test('salon inconnu : 404, sans ouvrir de flux', async () => {
  // « 0 » n'existe pas dans les codes générés : ce salon ne peut pas exister.
  const res = await fetch(streamUrl('000000'));
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type')!, /application\/json/);
  assert.deepEqual(await res.json(), { message: 'Salon introuvable' });
});

test('salon existant : le flux s’ouvre, même avec un code en minuscules', async () => {
  const { tournament } = await createTournament({ name: `${RUN} flux` });
  for (const code of [tournament.code, tournament.code.toLowerCase()]) {
    const controller = new AbortController();
    const res = await fetch(streamUrl(code), { signal: controller.signal });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type')!, /text\/event-stream/);
    controller.abort();
  }
});

/** Ouvre le flux d'un salon et garde les messages reçus. */
async function openStream(code: string, options: { header?: number; query?: number } = {}) {
  const controller = new AbortController();
  const query = options.query === undefined ? '' : `?lastEventId=${options.query}`;
  const res = await fetch(streamUrl(code) + query, {
    signal: controller.signal,
    headers: options.header === undefined ? {} : { 'last-event-id': String(options.header) },
  });
  let raw = '';
  void (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of res.body!) raw += decoder.decode(chunk as Uint8Array, { stream: true });
  })().catch(() => undefined);
  return {
    raw: () => raw,
    messages: () => [...raw.matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]).message as string),
    close: () => controller.abort(),
  };
}

/** Salon avec un admin connecté qui peut diffuser des notifications. */
async function roomWithAdmin() {
  const admin = server.connect((await createTestUser('ADMIN')).cookie);
  const { code } = await call(admin, 'tournament:create', { name: `${RUN} annonces` });
  const notify = async (message: string): Promise<number> =>
    (await call(admin, 'admin:notify', { level: 'INFO', message })).notification.id;
  return { code: code as string, notify };
}

/** Onglets encore enregistrés pour ce salon côté serveur. */
const openCount = (code: string): number =>
  (notificationHub as any).channels.get(code)?.size ?? 0;

test('le flux demande une reconnexion après 3 s et reçoit les notifications', async () => {
  const { code, notify } = await roomWithAdmin();
  const stream = await openStream(code);
  await notify('Début dans 5 min');
  await sleep(100);
  assert.match(stream.raw(), /^retry: 3000$/m);
  assert.deepEqual(stream.messages(), ['Début dans 5 min']);
  stream.close();
});

test('à la reconnexion, seules les notifications manquées sont renvoyées', async () => {
  const { code, notify } = await roomWithAdmin();
  const lastSeen = await notify('déjà vue');
  await notify('manquée 1');
  await notify('manquée 2');

  // En-tête : reconnexion automatique. Paramètre : flux rouvert par la page.
  for (const options of [{ header: lastSeen }, { query: lastSeen }, { header: lastSeen, query: 0 }]) {
    const stream = await openStream(code, options);
    await sleep(100);
    assert.deepEqual(stream.messages(), ['manquée 1', 'manquée 2']);
    stream.close();
  }
  const invalid = await openStream(code, { query: NaN });
  await sleep(100);
  assert.deepEqual(invalid.messages(), []);
  invalid.close();
});

test('un onglet fermé est oublié, même pendant le renvoi des notifications', async () => {
  const { code, notify } = await roomWithAdmin();
  await notify('une');
  for (let i = 0; i < 20; i++) (await openStream(code, { header: 0 })).close();
  const alive = await openStream(code);
  await sleep(200);
  assert.equal(openCount(code), 1);

  await notify('deux');
  await sleep(100);
  assert.deepEqual(alive.messages(), ['deux']);
  alive.close();
  await sleep(100);
  assert.equal(openCount(code), 0);
});
