# WTR-Tourney

Projet Web Temps Réel (ESGI 5IW2) : tournois en élimination directe, joués en direct.

## Équipe

| Prénom | NOM | Classe |
|---|---|---|
| Mohed | ABBAS | 5IW2 |
| **À COMPLÉTER** | **À COMPLÉTER** | **À COMPLÉTER** |
| **À COMPLÉTER** | **À COMPLÉTER** | **À COMPLÉTER** |

## Lancer le projet

```bash
docker compose up --build -d
```

Puis ouvrir <http://localhost:5173>. La base, les tables et les données de démo sont créées automatiquement. Aucun `.env` n'est nécessaire avec Docker : les variables sont dans `docker-compose.yml`.

Pour arrêter : `docker compose down` (les données sont conservées).

### Sans Docker pour le code

Seule la base tourne dans Docker :

```bash
docker compose up -d postgres
cp .env.example server/.env
npm ci
npm run db:generate
npm run db:push --workspace=@wtr-tourney/server
npm run db:seed
npm run dev
```

| Variable | Rôle | Valeur en local |
|---|---|---|
| `DATABASE_URL` | Connexion à PostgreSQL | `postgresql://wtr:wtr_password@localhost:5432/wtr_tourney?schema=public` |
| `PORT` | Port du serveur (API, SSE, WebSocket) | `3001` |
| `CLIENT_URL` | Adresse du client, autorisée par CORS. En `https://`, le cookie de session devient `Secure` | `http://localhost:5173` |

## Comptes de test

| Rôle | Identifiant | Mot de passe |
|---|---|---|
| ADMIN | `admin` | `demo1234` |
| USER | `alice` | `demo1234` |

Autres comptes USER, même mot de passe : `bob`, `carol`, `dave`.

Pour utiliser deux comptes en même temps, ouvrir deux navigateurs différents (ou une fenêtre privée) : les onglets d'un même navigateur partagent la session.

## Données de démo (fixtures)

| Salon | État | Pour tester |
|---|---|---|
| `LOBBY1` | En attente | chat, présence, exclusion d'un joueur, lancement du tournoi |
| `DUELS1` | En cours | duel alice/bob à jouer, duel carol/dave contesté à arbitrer |
| `FINI01` | Terminé | arbre complet, victoire d'alice |

Elles sont chargées à chaque démarrage du conteneur, sans écraser l'existant. Pour les remettre à zéro, avant une démo par exemple :

```bash
docker compose exec app npm run db:seed -- --reset
```

Cette commande recrée les trois salons de démo, vide les notifications des comptes de démo et supprime **toutes** les actualités. Les comptes et les autres salons sont conservés.

## Architecture

```text
client/   React + Vite            → http://localhost:5173 (relaie /api et /socket.io vers le serveur)
server/   Express + Socket.IO     → http://localhost:3001 (API, flux SSE, WebSocket)
shared/   types TypeScript communs au client et au serveur
PostgreSQL (via Prisma)           → état du tournoi, messages, notifications, sessions
```

La base fait foi : le serveur y écrit d'abord, puis diffuse. Un client qui se reconnecte reçoit l'état complet.

## SSE ou WebSocket ?

| Fonctionnalité | Technique | Pourquoi |
|---|---|---|
| Salon, chat, duels, modération | WebSocket (Socket.IO) | échange dans les deux sens : le client agit, le serveur répond puis diffuse au salon |
| Annonces de l'admin dans un salon | SSE | le serveur parle, le client écoute ; chaque annonce a un numéro, ce qui permet de renvoyer celles manquées |
| Actualités, notifications personnelles, tableau de bord | SSE | même raison ; reconnexion automatique par le navigateur |

### Flux SSE

- `GET /api/stream` : un seul flux par onglet connecté, ouvert au-dessus des pages, donc les notifications arrivent partout. Un navigateur limite les connexions simultanées à un même site (6 en HTTP/1.1), d'où un flux commun plutôt qu'un par fonctionnalité.
- `GET /api/tournaments/:code/notifications/stream` : annonces de l'admin, ouvert seulement dans un salon. Répond `404` si le salon n'existe pas.

| Événement de `/api/stream` | Destinataire | Contenu |
|---|---|---|
| `init` | l'onglet qui se connecte | dernières actualités et notifications : rien n'est perdu après une coupure |
| `news` | tous les comptes connectés | nouvelle actualité |
| `notification` | tous les onglets d'un seul compte | duel prêt, score à valider, contestation, décision, victoire, exclusion |
| `dashboard` | les admins | utilisateurs connectés et activité de chaque salon |

Le flux d'un salon n'a qu'un événement, `notification` : une annonce de l'admin (`INFO`, `WARNING` ou `URGENT`), reçue par tout le salon.

### Événements WebSocket

| Client → serveur | Qui | Effet |
|---|---|---|
| `tournament:create` | compte ADMIN | crée un salon |
| `tournament:join` | tous | entre dans un salon (16 joueurs maximum) ou y revient |
| `chat:send` | membres du salon | envoie un message (500 caractères, 5 messages par 5 s) |
| `match:report` | joueur du duel | saisit le score |
| `match:validate`, `match:contest` | l'adversaire | valide ou conteste le score |
| `admin:start_tournament` | admin du salon | lance le tournoi, tirage aléatoire ou manuel |
| `admin:assign_match` | admin du salon | modifie les joueurs d'un duel |
| `admin:resolve_dispute` | admin du salon | tranche une contestation ou fait rejouer |
| `admin:kick_player` | admin du salon | exclut un joueur |
| `admin:notify` | admin du salon | envoie une annonce, diffusée en SSE |

Chaque événement reçoit une réponse (*ack*) : `{ ok: true, data }` ou `{ ok: false, error: { code, message } }`.

| Serveur → client | Destinataire | Contenu |
|---|---|---|
| `tournament:state` | celui qui entre | état complet du salon |
| `tournament:updated`, `players:updated`, `bracket:updated` | tout le salon | statut du tournoi, joueurs et présence, arbre |
| `chat:message` | tout le salon | message d'un joueur, de l'admin ou du système |
| `match:assigned` | le joueur concerné | nouveau duel et nom de l'adversaire |
| `dispute:created` | admin du salon | score contesté à arbitrer |
| `player:kicked` | le joueur exclu | motif |
| `error:action` | l'auteur de l'action | action refusée |

### Coupures et arrêt du serveur

- **WebSocket** : après une coupure de moins de 2 minutes, Socket.IO rétablit la session et renvoie les événements manqués. Un joueur n'apparaît hors ligne que 4 s après la fermeture de son dernier onglet : un F5 ne se voit pas.
- **SSE** : `EventSource` se reconnecte après 3 s (`retry: 3000`) et envoie le numéro de la dernière annonce reçue (`Last-Event-ID`). Le serveur ne renvoie que les suivantes.
- **Arrêt** (`Ctrl+C` ou `docker compose stop`) : le serveur ferme les flux SSE et les WebSockets avant de quitter. Les pages ouvertes se reconnectent seules au redémarrage.

### Authentification

L'authentification repose sur un cookie de session `HttpOnly`. Le navigateur l'envoie seul sur les requêtes HTTP, sur le flux SSE (`EventSource` ne permet pas d'ajouter un en-tête) et au handshake WebSocket.

## Tests

```bash
npm run build
npm test --workspace=@wtr-tourney/server
npm run test:e2e --workspace=@wtr-tourney/server   # PostgreSQL doit tourner
```

Les tests `e2e` suppriment les données qu'ils créent. Ne pas les lancer pendant une démo : l'un d'eux remet tous les joueurs de la base hors ligne.
