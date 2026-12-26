import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Response } from 'express';
import type { NotificationDTO, UserDTO } from '@wtr-tourney/shared';
import { liveHub } from '../src/sse/liveHub.js';
import { notificationHub } from '../src/sse/notificationHub.js';
import { openSseStream, writeFrame } from '../src/sse/sseStream.js';

/** Vraie réponse HTTP, ouverte par un client qui lit le flux. */
async function withResponse(run: (res: Response, client: http.ClientRequest) => Promise<void>) {
  let onRequest!: (res: Response) => void;
  const response = new Promise<Response>((resolve) => (onRequest = resolve));
  const server = http.createServer((_req, res) => onRequest(res as Response));
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const client = http.get({ port: (server.address() as AddressInfo).port }, (r) => r.resume());
  client.on('error', () => undefined);
  try {
    await run(await response, client);
  } finally {
    client.destroy();
    server.closeAllConnections();
    server.close();
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 50));

test('écrire sur un flux terminé ou coupé est ignoré, et onClose est appelé une fois', async () => {
  for (const stop of ['end', 'cut'] as const) {
    await withResponse(async (res, client) => {
      let closed = 0;
      openSseStream(res, () => closed++);
      await tick();
      if (stop === 'end') res.end();
      else client.destroy();
      writeFrame(res, 'data: 1\n\n');
      await tick();
      writeFrame(res, 'data: 2\n\n');
      res.destroy();
      await tick();
      assert.equal(closed, 1);
    });
  }
});

test('une erreur sur un flux ne fait pas tomber le serveur', async () => {
  await withResponse(async (res) => {
    let closed = 0;
    openSseStream(res, () => closed++);
    res.emit('error', new Error('écriture impossible'));
    await tick();
    assert.equal(closed, 1);
  });
});

test('diffuser vers un flux qui vient de se terminer ne lève pas d’erreur', async () => {
  await withResponse(async (res) => {
    liveHub.open(res, { id: 'u1' } as UserDTO, 's1', () => undefined);
    (notificationHub as any).channels.set('FERME1', new Set([res]));
    liveHub.closeSession('s1');
    liveHub.send(liveHub.all(), 'news', {} as never);
    notificationHub.broadcast('FERME1', { id: 1 } as NotificationDTO);
    await tick();
    assert.equal(liveHub.all().length, 0);
    (notificationHub as any).channels.delete('FERME1');
  });
});
