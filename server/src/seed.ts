/**
 * Jeu de données de démonstration (fixtures).
 *
 *   npm run db:seed              crée ce qui manque, ne touche pas au reste
 *   npm run db:seed -- --reset   remet les données de démo à zéro
 *
 * Lancé automatiquement au démarrage du conteneur Docker. Les tournois sont
 * construits avec les vrais services : l'état obtenu est donc toujours cohérent.
 */
import 'dotenv/config';
import type { User } from '@prisma/client';
import { prisma } from './db.js';
import { createUser } from './services/authService.js';
import { startTournament } from './services/bracketService.js';
import { sendChatMessage } from './services/chatService.js';
import { createTournament, joinTournament } from './services/lobbyService.js';
import {
  contestMatchResult,
  reportMatchResult,
  validateMatchResult,
} from './services/matchService.js';
import { createNews } from './services/newsService.js';

const DEMO_PASSWORD = 'demo1234';
const ADMIN = 'admin';
const PLAYERS = ['alice', 'bob', 'carol', 'dave'];
const DEMO_CODES = ['LOBBY1', 'DUELS1', 'FINI01'];

const users = new Map<string, User>();

async function seedUsers() {
  for (const username of [ADMIN, ...PLAYERS]) {
    const user =
      (await prisma.user.findUnique({ where: { username } })) ??
      (await createUser(username, DEMO_PASSWORD, username === ADMIN ? 'ADMIN' : 'USER'));
    users.set(username, user);
  }
}

/** Crée un salon avec ses joueurs. Le code définitif est posé par `publish`. */
async function createRoom(name: string, nicknames: string[]) {
  const { tournament, admin } = await createTournament({
    name,
    adminNickname: ADMIN,
    userId: users.get(ADMIN)!.id,
  });
  const ids: Record<string, string> = {};
  for (const nickname of nicknames) {
    const { player } = await joinTournament({
      code: tournament.code,
      nickname,
      userId: users.get(nickname)!.id,
    });
    ids[nickname] = player.id;
  }

  /** alice affronte bob, carol affronte dave. */
  const start = async () => {
    const { matches } = await startTournament({
      tournamentId: tournament.id,
      adminPlayerId: admin.id,
      mode: 'MANUAL',
      pairings: [
        [ids.alice, ids.bob],
        [ids.carol, ids.dave],
      ],
    });
    return matches.filter((m) => m.round === 1);
  };

  const report = (matchId: string, by: string, scoreP1: number, scoreP2: number) =>
    reportMatchResult({
      tournamentId: tournament.id,
      playerId: ids[by],
      matchId,
      winnerId: ids[by],
      scoreP1,
      scoreP2,
    });

  const say = (by: string, content: string) =>
    sendChatMessage({ tournamentId: tournament.id, playerId: ids[by], content });

  // En dernier : si le seed est interrompu, le code n'existe pas encore et le
  // salon sera recréé au prochain lancement.
  const publish = async (code: string) => {
    await prisma.player.updateMany({
      where: { tournamentId: tournament.id },
      data: { isOnline: false },
    });
    await prisma.tournament.update({ where: { id: tournament.id }, data: { code } });
  };

  return { tournamentId: tournament.id, ids, start, report, say, publish };
}

/** Salon en attente : chat, exclusion d'un joueur, lancement du tournoi. */
async function seedLobbyRoom(code: string) {
  const room = await createRoom('Coupe de Noël', ['alice', 'bob', 'carol']);
  await room.say('alice', 'Salut tout le monde !');
  await room.say('bob', 'Prêt à jouer 🎮');
  await room.publish(code);
}

/** Tournoi en cours : un duel à jouer (alice/bob), un duel contesté (carol/dave). */
async function seedRunningRoom(code: string) {
  const room = await createRoom('Open Mario Kart', PLAYERS);
  const [, semi2] = await room.start();
  await room.report(semi2.id, 'carol', 3, 1);
  await contestMatchResult({
    tournamentId: room.tournamentId,
    playerId: room.ids.dave,
    matchId: semi2.id,
    reason: 'C’est moi qui ai gagné 3 - 1.',
  });
  await room.publish(code);
}

/** Tournoi terminé, remporté par alice. */
async function seedFinishedRoom(code: string) {
  const room = await createRoom('Tournoi FIFA de novembre', PLAYERS);
  const [semi1, semi2] = await room.start();
  const validate = (matchId: string, by: string) =>
    validateMatchResult({ tournamentId: room.tournamentId, playerId: room.ids[by], matchId });

  await room.report(semi1.id, 'alice', 2, 1);
  const { match } = await validate(semi1.id, 'bob');
  await room.report(semi2.id, 'carol', 4, 2);
  await validate(semi2.id, 'dave');
  await room.report(match.nextMatchId!, 'alice', 3, 2);
  await validate(match.nextMatchId!, 'carol');
  await room.publish(code);
}

async function seedNews() {
  if ((await prisma.news.count()) > 0) return;
  await createNews(
    { title: 'Bienvenue sur WTR-Tourney', content: 'Rejoignez un salon avec son code pour participer.' },
    ADMIN
  );
  await createNews(
    { title: 'La Coupe de Noël est ouverte', content: 'Inscriptions dans le salon LOBBY1, 16 places maximum.' },
    ADMIN
  );
}

async function main() {
  if (process.argv.includes('--reset')) {
    await prisma.tournament.deleteMany({ where: { code: { in: DEMO_CODES } } });
    await prisma.news.deleteMany();
    // Les comptes sont gardés : les supprimer couperait leurs autres salons.
    await prisma.userNotification.deleteMany({
      where: { user: { username: { in: [ADMIN, ...PLAYERS] } } },
    });
  }

  await seedUsers();
  await seedNews();

  const rooms = [seedLobbyRoom, seedRunningRoom, seedFinishedRoom];
  for (const [i, seedRoom] of rooms.entries()) {
    const code = DEMO_CODES[i];
    if (!(await prisma.tournament.findUnique({ where: { code } }))) await seedRoom(code);
  }
  console.log(`[Seed] Comptes et salons de démo prêts (${DEMO_CODES.join(', ')}).`);
}

main()
  .catch((err) => {
    console.error('[Seed] Échec :', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
