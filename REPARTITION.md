# WTR-Tourney — Répartition des tâches (Équipe de 3)

> **Objectif** : fiabiliser et finaliser l'implémentation **temps réel** (WebSocket via Socket.IO + SSE) sur le périmètre strict du projet de tournois :
> - Salon limité à **16 joueurs max** (pseudo + code)
> - Assignation des duels en **élimination directe** (aléatoire ou manuelle par l'admin)
> - Saisie de résultat, **validation / contestation** par l'adversaire et **remontée à l'admin**
> - **Chat global** pour tout le salon (WebSocket)
> - **Notifications globales admin** via **flux SSE**

---

## Démarrage rapide (pour tous)

```bash
# Lancer PostgreSQL + Serveur (3001) + Client React (5173) en une commande
docker compose up --build

# Vérifier compilation + tests avant chaque push
npm run build && npm test --workspace=@wtr-tourney/server
```

**Ce qui est déjà codé en V1** :
- Structure monorepo (`shared/`, `server/`, `client/`) + Docker + PostgreSQL/Prisma.
- Flux V1 du lobby, du bracket (aléatoire/manuel + *byes*), des matchs/contestations/arbitrage, du chat et du flux SSE.

---

## Personne 1 — Lobby, Présence & Connexions WebSocket

**Branche conseillée** : `feat/realtime-lobby-resilience`  
**Fichiers principaux** :
- `server/src/services/lobbyService.ts`
- `server/src/sockets/lobbyHandlers.ts`
- `server/src/index.ts`

### Tâches
- [ ] **Verrou de concurrence sur les 16 places max** : dans `joinTournament`, verrouiller la ligne du tournoi en SQL (`SELECT id FROM tournaments WHERE code = $1 FOR UPDATE`) dans la transaction afin qu'aucun 17e joueur ne puisse entrer si 2 requêtes arrivent en même temps.
- [ ] **Reset présence au démarrage serveur** : dans `server/src/index.ts`, remettre `isOnline = false` pour tous les joueurs au boot du serveur (évite les statuts « en ligne » fantômes après un crash ou redémarrage).
- [ ] **Délai de grâce sur déconnexion (`disconnect`)** : attendre 3 à 5 secondes avant de passer un joueur à `isOnline = false` et de diffuser `players:updated` (annuler le timer s'il se reconnecte entre-temps, ex. lors d'un `F5`).
- [ ] **Activer `connectionStateRecovery`** sur l'instance Socket.IO (`server/src/index.ts`) pour gérer les micro-coupures réseau sans perte de paquets.
- [ ] **Validation des payloads entrants** : vérifier la forme/types des payloads sur `tournament:create`, `tournament:join` et `admin:kick_player` pour ne jamais faire planter le serveur sur un payload malformé ou incomplet.

### Critères de validation
- 2 requêtes `tournament:join` simultanées sur la 16e place → exactement 1 acceptée, 1 rejetée (`TOURNAMENT_FULL`).
- Un `F5` sur un onglet joueur ne fait pas clignoter son statut hors ligne chez les autres.
- Un redémarrage serveur repart proprement avec tous les statuts à jour.

---

## Personne 2 — Duels, Validation Croisée & Contestations

**Branche conseillée** : `feat/realtime-matches-disputes`  
**Fichiers principaux** :
- `server/src/services/matchService.ts`
- `server/src/services/bracketService.ts`
- `server/src/sockets/matchHandlers.ts`
- `server/src/sockets/bracketHandlers.ts`

### Tâches
- [ ] **Atomicité sur `match:report`** : utiliser une mise à jour conditionnelle (`updateMany` avec `where: { id, status: 'PENDING' }`) et vérifier `count === 1` pour bloquer toute double déclaration si les deux joueurs soumettent un score en même temps.
- [ ] **Atomicité sur `match:validate` et `match:contest`** : conditionner la transition sur `status: 'REPORTED'` pour empêcher une validation et une contestation concurrentes.
- [ ] **Validation stricte des payloads matchs** : sécuriser `match:report`, `match:validate`, `match:contest`, `admin:resolve_dispute`, `admin:start_tournament` et `admin:assign_match` contre des valeurs invalides (`NaN`, champs manquants, mauvais types).
- [ ] **Vérification complète des événements temps réel** :
  - `match:assigned` reçu uniquement par les 2 joueurs concernés (au tour 1 et lors de l'avancée vers les tours suivants).
  - `dispute:created` reçu uniquement dans la room `admin:<tournamentId>` (jamais diffusé aux autres joueurs).
  - Arbitrage admin (`RESOLVE` et `RESET`) met bien à jour l'arbre, les joueurs éliminés et clôture le tournoi à la Finale (`tournament:updated` avec `status: 'FINISHED'`).

### Critères de validation
- Impossible de valider ou contester sa propre déclaration.
- Deux `match:report` envoyés en même temps ne corrompent pas l'état du match.
- Une contestation remonte immédiatement à l'admin, et sa décision débloque immédiatement la suite de l'arbre.

---

## Personne 3 — Flux SSE (Notifications Admin), Chat Global & Recette

**Branche conseillée** : `feat/realtime-sse-chat`  
**Fichiers principaux** :
- `server/src/sse/notificationHub.ts`
- `server/src/sockets/chatAndNotifyHandlers.ts`
- `server/src/services/chatService.ts`
- `server/src/services/notificationService.ts`
- `README.md`

### Tâches
- [ ] **Contrôle d'existence du salon en SSE** : dans `GET /api/tournaments/:code/notifications/stream`, vérifier que le salon existe en base et renvoyer `404` sinon avant d'ouvrir le flux `text/event-stream`.
- [ ] **Fiabilisation du flux SSE** :
  - Envoyer la directive `retry: 3000\n\n` à la connexion pour piloter la reconnexion automatique d'`EventSource`.
  - Gérer proprement les flux fermés ou en erreur (`res.writableEnded`, `res.on('error')`) dans `broadcast` pour éviter les fuites mémoire.
  - Implémenter une méthode `closeAll()` appelée au `SIGTERM`/`SIGINT` du serveur pour fermer proprement toutes les connexions SSE.
- [ ] **Vérification reconnexion `Last-Event-ID` & absence de doublons** : couper/rétablir le réseau sur un client, envoyer une notification admin pendant la coupure et vérifier qu'elle est bien rejouée automatiquement à la reconnexion sans doublon.
- [ ] **Vérification Chat Global & Rate-Limit** : tester `chat:send` / `chat:message` (messages joueurs, badge admin, messages système, blocage anti-spam 5 msg / 5 s, validation longueur).
- [ ] **Documentation & recette finale sous Docker** : compléter `README.md` (architecture WebSocket vs SSE, liste des événements, commande `docker compose up --build`) et valider le scénario complet de bout en bout.

### Critères de validation
- Un code salon invalide sur l'URL SSE renvoie `404`.
- Une notification envoyée pendant une coupure réseau est bien récupérée via `Last-Event-ID`.
- L'arrêt du serveur (`Ctrl+C`) ferme proprement les connexions SSE et Socket.IO.

---

## Règles Git pour éviter les conflits

1. Créer sa branche depuis `main` à jour (`git checkout -b feat/...`).
2. Ne modifier que les fichiers de son périmètre ; si un changement dans `shared/src/index.ts` est nécessaire, prévenir l'équipe et merger en priorité sur `main`.
3. Avant chaque Pull Request :
   ```bash
   npm run build && npm test --workspace=@wtr-tourney/server
   ```
