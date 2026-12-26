import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertCanReport,
  assertCanValidateOrContest,
  assertValidScoreAndWinner,
} from '../src/services/matchService.js';
import { ChatRateLimiter } from '../src/services/chatService.js';

test('assertCanReport autorise uniquement player1/player2 sur un match PENDING', () => {
  const pendingMatch = {
    player1Id: 'p1',
    player2Id: 'p2',
    status: 'PENDING' as const,
    reportedById: null,
  };

  assert.doesNotThrow(() => assertCanReport(pendingMatch, 'p1'));
  assert.doesNotThrow(() => assertCanReport(pendingMatch, 'p2'));
  assert.throws(() => assertCanReport(pendingMatch, 'p3'), /deux joueurs/);
  assert.throws(
    () => assertCanReport({ ...pendingMatch, status: 'REPORTED' }, 'p1'),
    /PENDING/
  );
});

test('assertCanValidateOrContest empêche le déclarant de s auto-valider', () => {
  const reportedMatch = {
    player1Id: 'p1',
    player2Id: 'p2',
    status: 'REPORTED' as const,
    reportedById: 'p1',
  };

  assert.doesNotThrow(() => assertCanValidateOrContest(reportedMatch, 'p2'));
  assert.throws(
    () => assertCanValidateOrContest(reportedMatch, 'p1'),
    /propre déclaration/
  );
  assert.throws(
    () => assertCanValidateOrContest(reportedMatch, 'intruder'),
    /joueurs de ce duel/
  );
  assert.throws(
    () =>
      assertCanValidateOrContest({ ...reportedMatch, status: 'DISPUTED' }, 'p2'),
    /attente de validation/
  );
});

test('assertValidScoreAndWinner valide la cohérence score / vainqueur', () => {
  const match = { player1Id: 'p1', player2Id: 'p2' };

  assert.doesNotThrow(() => assertValidScoreAndWinner(match, 'p1', 2, 1));
  assert.doesNotThrow(() => assertValidScoreAndWinner(match, 'p2', 0, 2));
  assert.throws(() => assertValidScoreAndWinner(match, 'p3', 2, 1), /ne participe pas/);
  assert.throws(() => assertValidScoreAndWinner(match, 'p1', 1, 2), /inférieur/);
  assert.throws(() => assertValidScoreAndWinner(match, 'p2', 3, 1), /inférieur/);
  assert.throws(() => assertValidScoreAndWinner(match, 'p1', -1, 0), /entiers positifs/);
});

test('ChatRateLimiter bloque au 6e message en moins de 5 secondes puis débloque', () => {
  const limiter = new ChatRateLimiter();
  const t0 = 10_000;

  for (let i = 0; i < 5; i++) {
    assert.doesNotThrow(() => limiter.check('player-1', t0 + i * 200));
  }

  assert.throws(() => limiter.check('player-1', t0 + 1000), /Trop de messages/);
  // Après la fenêtre de 5s -> autorisé de nouveau
  assert.doesNotThrow(() => limiter.check('player-1', t0 + 5_500));

  // Un joueur silencieux depuis plus de 5 s ne reste pas en mémoire.
  limiter.check('player-2', t0 + 20_000);
  assert.deepEqual([...(limiter as any).timestamps.keys()], ['player-2']);
});
