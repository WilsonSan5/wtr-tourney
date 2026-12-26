/**
 * Tests de bout en bout du chat global et des notifications de l'admin.
 * Même lancement que matchFlow.e2e.ts.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Socket } from 'socket.io-client';
import { RUN, call, createTestUser, sleep, startTestServer, type TestServer } from './testServer.js';

let server: TestServer;
before(async () => {
  server = await startTestServer();
});
after(() => server.close());

/** Messages de chat reçus par ce client, dans l'ordre. */
function record(socket: Socket) {
  const messages: any[] = [];
  socket.on('chat:message', (m) => messages.push(m));
  return messages;
}

/** Salon avec un admin, Alice et Bob connectés. */
async function chatRoom() {
  const admin = server.connect((await createTestUser('ADMIN')).cookie);
  const { code } = await call(admin, 'tournament:create', { name: `${RUN} chat` });
  const join = async (nickname: string) => {
    const { cookie } = await createTestUser();
    const socket = server.connect(cookie);
    await call(socket, 'tournament:join', { code, nickname });
    return { socket, cookie };
  };
  const [alice, bob] = [await join('Alice'), await join('Bob')];
  return { code: code as string, admin, alice, bob };
}

const send = (socket: Socket, content: unknown) => call(socket, 'chat:send', { content });

test('tout le salon reçoit les messages, avec le rôle de l’auteur', async () => {
  const { code, admin, alice, bob } = await chatRoom();
  const other = await chatRoom();
  const [seenByAdmin, seenByBob, seenElsewhere] = [admin, bob.socket, other.bob.socket].map(record);

  await send(alice.socket, '  Bonjour  ');
  await send(admin, 'Bienvenue');
  await call(admin, 'admin:start_tournament', { mode: 'RANDOM' });
  await sleep(100);

  for (const seen of [seenByAdmin, seenByBob]) {
    assert.deepEqual(
      seen.slice(0, 2).map((m) => [m.senderName, m.senderRole, m.content]),
      [
        ['Alice', 'PLAYER', 'Bonjour'],
        [seen[1].senderName, 'ADMIN', 'Bienvenue'],
      ]
    );
    assert.equal(seen[2].senderRole, 'SYSTEM', 'le lancement est annoncé par un message système');
    assert.equal(new Set(seen.map((m) => m.id)).size, seen.length, 'aucun doublon');
  }
  assert.deepEqual(seenElsewhere, [], 'rien dans les autres salons');

  // L'historique est renvoyé à celui qui revient dans le salon.
  const back = await call(server.connect(alice.cookie), 'tournament:join', { code });
  assert.deepEqual(back.messages.slice(-3).map((m: any) => m.senderRole), ['PLAYER', 'ADMIN', 'SYSTEM']);
});

test('longueur du message : 1 à 500 caractères', async () => {
  const { alice, bob } = await chatRoom();
  const seen = record(bob.socket);
  await assert.rejects(send(alice.socket, '   '), /EMPTY_MESSAGE/);
  await assert.rejects(send(alice.socket, 'a'.repeat(501)), /MESSAGE_TOO_LONG/);
  await send(alice.socket, 'a'.repeat(500));
  await sleep(100);
  assert.equal(seen.length, 1);
});

test('anti-spam : 5 messages par 5 s et par joueur, même après un F5', async () => {
  const { code, alice, bob } = await chatRoom();
  for (let i = 1; i <= 5; i++) await send(alice.socket, `message ${i}`);
  await assert.rejects(send(alice.socket, 'message 6'), /RATE_LIMITED/);

  // Un nouvel onglet ne remet pas le compteur à zéro, fermer l'ancien non plus.
  alice.socket.close();
  const reloaded = server.connect(alice.cookie);
  await call(reloaded, 'tournament:join', { code });
  await assert.rejects(send(reloaded, 'message 6'), /RATE_LIMITED/);

  await send(bob.socket, 'les autres peuvent toujours écrire');
  await sleep(5_000);
  await send(reloaded, 'de nouveau autorisé');
});

test('payloads malformés : refus clair, et le serveur reste debout', async () => {
  const { admin, alice } = await chatRoom();
  for (const payload of [null, 42, 'texte', [], {}, { content: 12, message: {}, level: 'INFO' }]) {
    await assert.rejects(call(alice.socket, 'chat:send', payload), /INVALID_PAYLOAD/);
    await assert.rejects(call(admin, 'admin:notify', payload), /INVALID_PAYLOAD/);
  }
  await assert.rejects(call(admin, 'admin:notify', { level: 'AUTRE', message: 'x' }), /INVALID_PAYLOAD/);
  await assert.rejects(call(alice.socket, 'admin:notify', { level: 'INFO', message: 'x' }), /FORBIDDEN/);

  // Un ack qui n'est pas une fonction faisait tomber tout le processus.
  alice.socket.emit('chat:send', { content: 'sans ack' }, 'pas une fonction');
  admin.emit('admin:notify', null, 'pas une fonction');
  await sleep(200);
  await send(alice.socket, 'toujours là');
});
