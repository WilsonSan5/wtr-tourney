/**
 * Tests de bout en bout du flux SSE d'un salon (notifications de l'admin).
 * Même lancement que matchFlow.e2e.ts.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTournament } from '../../src/services/lobbyService.js';
import { RUN, call, createTestUser, startTestServer, type TestServer } from './testServer.js';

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

test('une notification de l’admin arrive sur le flux du salon', async () => {
  const user = await createTestUser('ADMIN');
  const admin = server.connect(user.cookie);
  const { code } = await call(admin, 'tournament:create', { name: `${RUN} annonce` });

  const controller = new AbortController();
  const res = await fetch(streamUrl(code), { signal: controller.signal });
  await call(admin, 'admin:notify', { level: 'INFO', message: 'Début dans 5 min' });

  let received = '';
  const decoder = new TextDecoder();
  for await (const chunk of res.body!) {
    received += decoder.decode(chunk as Uint8Array, { stream: true });
    if (received.includes('Début dans 5 min')) break;
  }
  assert.match(received, /event: notification/);
  controller.abort();
});
