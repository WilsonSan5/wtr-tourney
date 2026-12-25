export const MAX_PLAYERS = 16;

export type TournamentStatus = 'WAITING' | 'IN_PROGRESS' | 'FINISHED';
export type PairingMode = 'RANDOM' | 'MANUAL';
export type PlayerRole = 'PLAYER' | 'ADMIN';
export type MatchStatus =
  | 'WAITING_PLAYERS'
  | 'PENDING'
  | 'REPORTED'
  | 'DISPUTED'
  | 'VALIDATED';
export type NotificationLevel = 'INFO' | 'WARNING' | 'URGENT';
export type ChatSenderRole = 'PLAYER' | 'ADMIN' | 'SYSTEM';

/** Rôle du compte sur le site (à distinguer de PlayerRole, propre à un salon). */
export type UserRole = 'USER' | 'ADMIN';

export interface UserDTO {
  id: string;
  username: string;
  role: UserRole;
}

/** Actualité publiée par un admin, reçue par tous les comptes. */
export interface NewsDTO {
  id: number;
  title: string;
  content: string;
  authorName: string;
  createdAt: string;
}

/** Notification personnelle : un seul destinataire. */
export interface UserNotificationDTO {
  id: number;
  message: string;
  tournamentCode: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface DashboardRoomDTO {
  code: string;
  name: string;
  status: TournamentStatus;
  onlineCount: number;
  playerCount: number;
  maxPlayers: number;
  messageCount: number;
  lastMessageAt: string | null;
  openMatches: number;
  disputedMatches: number;
}

export interface DashboardDTO {
  connectedUsers: number;
  registeredUsers: number;
  rooms: DashboardRoomDTO[];
}

/** Événements du flux SSE `/api/stream` (un flux par onglet connecté). */
export interface LiveStreamEvents {
  /** Envoyé à chaque (re)connexion : l'état à jour, donc rien n'est manqué. */
  init: { news: NewsDTO[]; notifications: UserNotificationDTO[] };
  news: NewsDTO;
  notification: UserNotificationDTO;
  /** Réservé aux admins. */
  dashboard: DashboardDTO;
}

export interface TournamentDTO {
  id: string;
  code: string;
  name: string;
  status: TournamentStatus;
  pairingMode: PairingMode;
  maxPlayers: number;
  winnerId: string | null;
  createdAt: string;
}

export interface PlayerDTO {
  id: string;
  tournamentId: string;
  nickname: string;
  role: PlayerRole;
  isOnline: boolean;
  isEliminated: boolean;
  joinedAt: string;
}

export interface SelfPlayerDTO extends PlayerDTO {
  sessionToken: string;
}

export interface MatchDTO {
  id: string;
  tournamentId: string;
  round: number;
  position: number;
  nextMatchId: string | null;
  nextMatchSlot: 1 | 2 | null;
  player1Id: string | null;
  player2Id: string | null;
  status: MatchStatus;
  reportedById: string | null;
  reportedWinnerId: string | null;
  scoreP1: number | null;
  scoreP2: number | null;
  disputedById: string | null;
  disputeReason: string | null;
  winnerId: string | null;
  resolvedByAdmin: boolean;
  updatedAt: string;
}

export interface ChatMessageDTO {
  id: string;
  tournamentId: string;
  senderId: string | null;
  senderName: string;
  senderRole: ChatSenderRole;
  content: string;
  createdAt: string;
}

export interface NotificationDTO {
  id: number;
  tournamentId: string;
  level: NotificationLevel;
  message: string;
  createdAt: string;
}

export interface TournamentStatePayload {
  tournament: TournamentDTO;
  self: SelfPlayerDTO;
  players: PlayerDTO[];
  matches: MatchDTO[];
  messages: ChatMessageDTO[];
  notifications: NotificationDTO[];
}

export interface ActionErrorPayload {
  code: string;
  message: string;
}

export type SocketAck<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: ActionErrorPayload };

export interface ClientToServerEvents {
  'tournament:create': (
    payload: { name: string; adminNickname?: string },
    ack?: (res: SocketAck<{ code: string; sessionToken: string }>) => void
  ) => void;
  'tournament:join': (
    payload: { code: string; nickname?: string; sessionToken?: string },
    ack?: (res: SocketAck<TournamentStatePayload>) => void
  ) => void;
  'admin:kick_player': (
    payload: { playerId: string },
    ack?: (res: SocketAck<{ playerId: string }>) => void
  ) => void;
  'admin:start_tournament': (
    payload: {
      mode: PairingMode;
      pairings?: Array<[string | null, string | null]>;
    },
    ack?: (
      res: SocketAck<{ tournament: TournamentDTO; matches: MatchDTO[] }>
    ) => void
  ) => void;
  'admin:assign_match': (
    payload: {
      matchId: string;
      player1Id: string | null;
      player2Id: string | null;
    },
    ack?: (res: SocketAck<{ match: MatchDTO }>) => void
  ) => void;
  'match:report': (
    payload: {
      matchId: string;
      winnerId: string;
      scoreP1: number;
      scoreP2: number;
    },
    ack?: (res: SocketAck<{ match: MatchDTO }>) => void
  ) => void;
  'match:validate': (
    payload: { matchId: string },
    ack?: (res: SocketAck<{ match: MatchDTO }>) => void
  ) => void;
  'match:contest': (
    payload: { matchId: string; reason: string },
    ack?: (res: SocketAck<{ match: MatchDTO }>) => void
  ) => void;
  'admin:resolve_dispute': (
    payload: {
      matchId: string;
      action: 'RESOLVE' | 'RESET';
      winnerId?: string;
      scoreP1?: number;
      scoreP2?: number;
    },
    ack?: (res: SocketAck<{ match: MatchDTO }>) => void
  ) => void;
  'admin:notify': (
    payload: {
      level: NotificationLevel;
      message: string;
    },
    ack?: (res: SocketAck<{ notification: NotificationDTO }>) => void
  ) => void;
  'chat:send': (
    payload: { content: string },
    ack?: (res: SocketAck<{ message: ChatMessageDTO }>) => void
  ) => void;
}

export interface ServerToClientEvents {
  'tournament:state': (payload: TournamentStatePayload) => void;
  'tournament:updated': (tournament: TournamentDTO) => void;
  'players:updated': (players: PlayerDTO[]) => void;
  'bracket:updated': (matches: MatchDTO[]) => void;
  'match:assigned': (payload: { match: MatchDTO; opponentName: string }) => void;
  'player:kicked': (payload: { reason: string }) => void;
  'dispute:created': (payload: { match: MatchDTO }) => void;
  'chat:message': (message: ChatMessageDTO) => void;
  'error:action': (error: ActionErrorPayload) => void;
}
