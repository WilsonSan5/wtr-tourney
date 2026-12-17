import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBracketBlueprint, nextPowerOfTwo } from '../src/services/bracketService.js';

function makeIds(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `player-${i + 1}`);
}

test('nextPowerOfTwo calcule la taille d arbre adaptée (2..16)', () => {
  assert.equal(nextPowerOfTwo(2), 2);
  assert.equal(nextPowerOfTwo(3), 4);
  assert.equal(nextPowerOfTwo(5), 8);
  assert.equal(nextPowerOfTwo(8), 8);
  assert.equal(nextPowerOfTwo(9), 16);
  assert.equal(nextPowerOfTwo(16), 16);
});

test('RANDOM 16 joueurs : 4 tours, 15 matchs, aucun BYE, 8 duels PENDING au tour 1', () => {
  const players = makeIds(16);
  const blueprint = buildBracketBlueprint(players, 'RANDOM');

  assert.equal(blueprint.length, 15);
  const r1 = blueprint.filter((m) => m.round === 1);
  const r4 = blueprint.filter((m) => m.round === 4);

  assert.equal(r1.length, 8);
  assert.equal(r4.length, 1);
  assert.equal(r4[0].nextMatchId, null);
  assert.ok(r1.every((m) => m.status === 'PENDING' && m.player1Id && m.player2Id));

  const assignedPlayers = new Set(r1.flatMap((m) => [m.player1Id!, m.player2Id!]));
  assert.equal(assignedPlayers.size, 16);
});

test('RANDOM 5 joueurs : arbre de 8, 3 BYEs propagés et duel Tour 2 activé si 2 BYEs adjacents', () => {
  const players = makeIds(5);
  const blueprint = buildBracketBlueprint(players, 'RANDOM');

  assert.equal(blueprint.length, 7);
  const r1 = blueprint.filter((m) => m.round === 1);
  const r2 = blueprint.filter((m) => m.round === 2);

  const byes = r1.filter((m) => m.status === 'VALIDATED' && m.player2Id === null);
  const realR1 = r1.filter((m) => m.status === 'PENDING');
  assert.equal(byes.length, 3);
  assert.equal(realR1.length, 1);

  // Chaque BYE doit avoir placé son gagnant dans le Tour 2
  const r2ById = new Map(r2.map((m) => [m.id, m]));
  for (const bye of byes) {
    assert.ok(bye.winnerId);
    assert.ok(bye.nextMatchId);
    const parent = r2ById.get(bye.nextMatchId)!;
    const slotValue = bye.nextMatchSlot === 1 ? parent.player1Id : parent.player2Id;
    assert.equal(slotValue, bye.winnerId);
  }

  // Au moins un match du Tour 2 reçoit 2 BYEs et passe directement à PENDING
  const readyR2 = r2.filter((m) => m.status === 'PENDING');
  assert.equal(readyR2.length, 1);
  assert.ok(readyR2[0].player1Id && readyR2[0].player2Id);
});

test('RANDOM 10 joueurs : arbre de 16, 6 BYEs + 2 duels réels au Tour 1', () => {
  const blueprint = buildBracketBlueprint(makeIds(10), 'RANDOM');
  assert.equal(blueprint.length, 15);

  const r1 = blueprint.filter((m) => m.round === 1);
  assert.equal(r1.filter((m) => m.status === 'VALIDATED').length, 6);
  assert.equal(r1.filter((m) => m.status === 'PENDING').length, 2);
});

test('MANUAL 3 joueurs : normalisation [null, p] -> BYE et propagation vers la Finale', () => {
  const players = makeIds(3);
  const blueprint = buildBracketBlueprint(players, 'MANUAL', [
    ['player-1', 'player-2'],
    [null, 'player-3'],
  ]);

  assert.equal(blueprint.length, 3);
  const finale = blueprint.find((m) => m.round === 2)!;
  assert.equal(finale.player1Id, null);
  assert.equal(finale.player2Id, 'player-3');
  assert.equal(finale.status, 'WAITING_PLAYERS');
});

test('Rejette < 2 joueurs, > 16 joueurs et doublons en mode MANUAL', () => {
  assert.throws(() => buildBracketBlueprint(makeIds(1), 'RANDOM'), /entre 2 et 16/);
  assert.throws(() => buildBracketBlueprint(makeIds(17), 'RANDOM'), /entre 2 et 16/);
  assert.throws(
    () =>
      buildBracketBlueprint(makeIds(4), 'MANUAL', [
        ['player-1', 'player-1'],
        ['player-2', 'player-3'],
      ]),
    /deux duels/
  );
  assert.throws(
    () =>
      buildBracketBlueprint(makeIds(4), 'MANUAL', [
        ['player-1', 'player-2'],
        [null, null],
      ]),
    /vide/
  );
});
