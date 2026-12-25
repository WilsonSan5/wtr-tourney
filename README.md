# WTR-Tourney

Projet Web Temps Réel (ESGI 5IW2) : tournois en élimination directe, joués en direct.

## Lancer le projet

```bash
docker compose up --build -d
```

Puis ouvrir <http://localhost:5173>. La base, les tables et les données de démo sont créées automatiquement. Aucun `.env` n'est nécessaire avec Docker : les variables sont dans `docker-compose.yml`.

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

## SSE ou WebSocket ?

| Fonctionnalité | Technique | Pourquoi |
|---|---|---|
| Salon, chat, duels, modération | WebSocket (Socket.IO) | échange dans les deux sens : le client agit, le serveur répond puis diffuse au salon |
| Actualités, notifications personnelles, tableau de bord | SSE | le serveur parle, le client écoute ; reconnexion automatique par le navigateur |

Chaque onglet connecté ouvre **un seul** flux SSE, `GET /api/stream`, au-dessus des pages : les notifications arrivent donc partout. Un navigateur limite les connexions simultanées à un même site (6 en HTTP/1.1), d'où un flux commun plutôt qu'un par fonctionnalité.

| Événement SSE | Destinataire | Contenu |
|---|---|---|
| `init` | l'onglet qui se connecte | dernières actualités et notifications : rien n'est perdu après une coupure |
| `news` | tous les comptes connectés | nouvelle actualité |
| `notification` | tous les onglets d'un seul compte | duel prêt, score à valider, contestation, décision, victoire, exclusion |
| `dashboard` | les admins | utilisateurs connectés et activité de chaque salon |

L'authentification repose sur un cookie de session `HttpOnly`. Le navigateur l'envoie seul sur les requêtes HTTP, sur le flux SSE (`EventSource` ne permet pas d'ajouter un en-tête) et au handshake WebSocket.

## Tests

```bash
npm run build
npm test --workspace=@wtr-tourney/server
npm run test:e2e --workspace=@wtr-tourney/server   # PostgreSQL doit tourner
```
