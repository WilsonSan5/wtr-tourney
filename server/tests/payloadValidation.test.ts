import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAssignMatch,
  parseCreateTournament,
  parseJoinTournament,
  parseKickPlayer,
  parseMatchContest,
  parseMatchId,
  parseMatchReport,
  parseResolveDispute,
  parseStartTournament,
  safeAck,
} from '../src/sockets/payloadValidation.js';

const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';

const rejects = (fn: () => unknown) =>
  assert.throws(fn, (err: { code?: string }) => err.code === 'INVALID_PAYLOAD');

test('parseMatchReport accepte un payload valide', () => {
  assert.deepEqual(
    parseMatchReport({ matchId: ID_A, winnerId: ID_B, scoreP1: 0, scoreP2: 3 }),
    { matchId: ID_A, winnerId: ID_B, scoreP1: 0, scoreP2: 3 }
  );
});

test('parseMatchReport rejette les payloads malformés', () => {
  const valid = { matchId: ID_A, winnerId: ID_B, scoreP1: 2, scoreP2: 1 };
  rejects(() => parseMatchReport(undefined));
  rejects(() => parseMatchReport(null));
  rejects(() => parseMatchReport('texte'));
  rejects(() => parseMatchReport([]));
  rejects(() => parseMatchReport({ ...valid, matchId: undefined }));
  rejects(() => parseMatchReport({ ...valid, matchId: 'pas-un-uuid' }));
  rejects(() => parseMatchReport({ ...valid, matchId: { not: '' } }));
  rejects(() => parseMatchReport({ ...valid, scoreP1: Number.NaN }));
  rejects(() => parseMatchReport({ ...valid, scoreP1: '2' }));
  rejects(() => parseMatchReport({ ...valid, scoreP1: 1.5 }));
  rejects(() => parseMatchReport({ ...valid, scoreP2: -1 }));
  rejects(() => parseMatchReport({ ...valid, scoreP2: 1000 }));
  rejects(() => parseMatchReport({ ...valid, scoreP2: Infinity }));
});

test('parseMatchId et parseMatchContest', () => {
  assert.deepEqual(parseMatchId({ matchId: ID_A }), { matchId: ID_A });
  rejects(() => parseMatchId({}));

  assert.deepEqual(parseMatchContest({ matchId: ID_A }), { matchId: ID_A, reason: '' });
  assert.equal(parseMatchContest({ matchId: ID_A, reason: 'Score faux' }).reason, 'Score faux');
  rejects(() => parseMatchContest({ matchId: ID_A, reason: 42 }));
  rejects(() => parseMatchContest({ matchId: ID_A, reason: 'x'.repeat(301) }));
});

test('parseResolveDispute vérifie l action et les scores optionnels', () => {
  assert.deepEqual(parseResolveDispute({ matchId: ID_A, action: 'RESET' }), {
    matchId: ID_A,
    action: 'RESET',
    winnerId: undefined,
    scoreP1: undefined,
    scoreP2: undefined,
  });
  assert.deepEqual(
    parseResolveDispute({ matchId: ID_A, action: 'RESOLVE', winnerId: ID_B, scoreP1: 0, scoreP2: 2 }),
    { matchId: ID_A, action: 'RESOLVE', winnerId: ID_B, scoreP1: 0, scoreP2: 2 }
  );
  rejects(() => parseResolveDispute({ matchId: ID_A, action: 'DELETE' }));
  rejects(() => parseResolveDispute({ matchId: ID_A }));
  rejects(() => parseResolveDispute({ matchId: ID_A, action: 'RESOLVE', winnerId: 'abc' }));
  rejects(() => parseResolveDispute({ matchId: ID_A, action: 'RESOLVE', winnerId: ID_B, scoreP1: Number.NaN }));
});

test('parseStartTournament vérifie le mode et les paires manuelles', () => {
  assert.deepEqual(parseStartTournament({ mode: 'RANDOM', pairings: 'ignoré' }), { mode: 'RANDOM' });
  assert.deepEqual(
    parseStartTournament({ mode: 'MANUAL', pairings: [[ID_A, ID_B], [ID_B, null]] }),
    { mode: 'MANUAL', pairings: [[ID_A, ID_B], [ID_B, null]] }
  );
  rejects(() => parseStartTournament({ mode: 'SWISS' }));
  rejects(() => parseStartTournament({ mode: 'MANUAL' }));
  rejects(() => parseStartTournament({ mode: 'MANUAL', pairings: [ID_A] }));
  rejects(() => parseStartTournament({ mode: 'MANUAL', pairings: [[ID_A]] }));
  rejects(() => parseStartTournament({ mode: 'MANUAL', pairings: [[ID_A, 'abc']] }));
});

test('parseAssignMatch accepte les places vides', () => {
  assert.deepEqual(parseAssignMatch({ matchId: ID_A, player1Id: ID_B, player2Id: null }), {
    matchId: ID_A,
    player1Id: ID_B,
    player2Id: null,
  });
  assert.equal(parseAssignMatch({ matchId: ID_A, player1Id: '', player2Id: undefined }).player1Id, null);
  rejects(() => parseAssignMatch({ matchId: ID_A, player1Id: 123, player2Id: null }));
});

test('safeAck ignore un ack qui n est pas une fonction', () => {
  const fn = () => {};
  assert.equal(safeAck(fn), fn);
  assert.equal(safeAck(undefined), undefined);
  assert.equal(safeAck('pas une fonction' as unknown as () => void), undefined);
});

test('parseCreateTournament, parseJoinTournament et parseKickPlayer', () => {
  assert.deepEqual(parseCreateTournament({ name: 'Coupe', userId: 'pirate' }), {
    name: 'Coupe',
    adminNickname: undefined,
  });
  assert.equal(parseJoinTournament({ code: 'ABC123', nickname: null }).nickname, undefined);
  assert.deepEqual(parseKickPlayer({ playerId: ID_A }), { playerId: ID_A });

  for (const payload of [undefined, null, 'texte', 42, [], {}]) {
    rejects(() => parseCreateTournament(payload));
    rejects(() => parseJoinTournament(payload));
    rejects(() => parseKickPlayer(payload));
  }
  rejects(() => parseCreateTournament({ name: 'Coupe', adminNickname: 12 }));
  rejects(() => parseJoinTournament({ code: { not: '' } }));
  rejects(() => parseJoinTournament({ code: 'ABC123', sessionToken: { not: '' } }));
  rejects(() => parseKickPlayer({ playerId: 'pas-un-uuid' }));
});
