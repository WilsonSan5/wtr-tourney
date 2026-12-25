import { refreshDashboard } from '../services/dashboardService.js';
import { setPlayerOnlineStatus } from '../services/lobbyService.js';
import { rooms, type TypedIOServer } from './types.js';

/** Un F5 ou une micro-coupure dure moins longtemps : le statut ne clignote pas. */
export const OFFLINE_DELAY_MS = 4_000;

/** Onglets (sockets) ouverts par joueur. */
const socketsByPlayer = new Map<string, Set<string>>();
const offlineTimers = new Map<string, NodeJS.Timeout>();

export function socketIdsOf(playerId: string): string[] {
  return [...(socketsByPlayer.get(playerId) ?? [])];
}

/** En ligne : au moins un onglet ouvert, ou délai de grâce en cours. */
function isPresent(playerId: string): boolean {
  return socketsByPlayer.has(playerId) || offlineTimers.has(playerId);
}

function cancelOfflineTimer(playerId: string): void {
  clearTimeout(offlineTimers.get(playerId));
  offlineTimers.delete(playerId);
}

export function addPlayerSocket(playerId: string, socketId: string): void {
  cancelOfflineTimer(playerId);
  const sockets = socketsByPlayer.get(playerId) ?? new Set<string>();
  socketsByPlayer.set(playerId, sockets.add(socketId));
}

/** Enregistre le statut puis envoie la liste de présence à tout le salon. */
export async function publishPresence(
  io: TypedIOServer,
  tournamentId: string,
  playerId: string
): Promise<void> {
  const isOnline = isPresent(playerId);
  const players = await setPlayerOnlineStatus(tournamentId, playerId, isOnline);
  // Le joueur est revenu (ou parti) pendant l'écriture : recommencer.
  if (isOnline !== isPresent(playerId)) {
    return publishPresence(io, tournamentId, playerId);
  }
  io.to(rooms.tournament(tournamentId)).emit('players:updated', players);
  refreshDashboard();
}

/** Dernier onglet fermé : le joueur passe hors ligne après le délai de grâce. */
export function removePlayerSocket(
  io: TypedIOServer,
  tournamentId: string,
  playerId: string,
  socketId: string
): void {
  const sockets = socketsByPlayer.get(playerId);
  if (!sockets?.delete(socketId) || sockets.size > 0) return;
  socketsByPlayer.delete(playerId);

  const timer = setTimeout(() => {
    offlineTimers.delete(playerId);
    publishPresence(io, tournamentId, playerId).catch((err) =>
      console.error('[WS] Erreur mise hors ligne :', err)
    );
  }, OFFLINE_DELAY_MS);
  timer.unref(); // ne retarde pas l'arrêt du serveur
  offlineTimers.set(playerId, timer);
}

/** Joueur exclu : plus rien à suivre pour lui. */
export function forgetPlayer(playerId: string): void {
  cancelOfflineTimer(playerId);
  socketsByPlayer.delete(playerId);
}
