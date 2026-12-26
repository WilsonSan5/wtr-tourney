import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import type {
  ChatMessageDTO,
  MatchDTO,
  NotificationLevel,
  PairingMode,
  PlayerDTO,
  SelfPlayerDTO,
  TournamentDTO,
  UserDTO,
} from '@wtr-tourney/shared';
import { ensureSocketConnected, socket } from '../lib/socket';
import {
  clearSessionToken,
  getSessionToken,
  saveSessionToken,
} from '../lib/storage';
import { useNotificationStream } from '../hooks/useNotificationStream';
import { LobbyView } from '../components/LobbyView';
import { BracketView } from '../components/BracketView';
import { MyMatchCard } from '../components/MyMatchCard';
import { AdminPanel } from '../components/AdminPanel';
import { GlobalChat } from '../components/GlobalChat';
import { NotificationBanner } from '../components/NotificationBanner';

interface RouteState {
  nickname?: string;
}

/** Le compte n'est pas encore inscrit : on demande un pseudo, sans erreur. */
const NOT_REGISTERED_CODES = ['SESSION_NOT_FOUND', 'NICKNAME_REQUIRED'];

export function TournamentPage({ user }: { user: UserDTO }) {
  const { code: rawCode } = useParams<{ code: string }>();
  const code = rawCode?.trim().toUpperCase() ?? '';
  const location = useLocation();
  const routeState = (location.state as RouteState | null) ?? null;

  const [wsConnected, setWsConnected] = useState(socket.connected);
  const [loading, setLoading] = useState(true);
  const [needsNickname, setNeedsNickname] = useState(false);
  const [promptNickname, setPromptNickname] = useState(user.username);
  const [error, setError] = useState<string | null>(null);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const [tournament, setTournament] = useState<TournamentDTO | null>(null);
  const [self, setSelf] = useState<SelfPlayerDTO | null>(null);
  const [players, setPlayers] = useState<PlayerDTO[]>([]);
  const [matches, setMatches] = useState<MatchDTO[]>([]);
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [assignedBanner, setAssignedBanner] = useState<string | null>(null);
  const [disputeBanner, setDisputeBanner] = useState<string | null>(null);

  // Une fois dans le salon seulement : on sait alors que le code existe.
  const { notifications, setNotifications, isConnected: sseConnected } =
    useNotificationStream(tournament?.code);

  const joinRoom = useCallback(
    async (
      opts: { nickname?: string; sessionToken?: string },
      isCancelled?: () => boolean
    ) => {
      if (!code) return;
      setLoading(true);
      setError(null);

      try {
        await ensureSocketConnected();
        if (isCancelled?.()) return;

        socket.emit(
          'tournament:join',
          {
            code,
            nickname: opts.nickname,
            sessionToken: opts.sessionToken,
          },
          (res) => {
            if (isCancelled?.()) return;
            setLoading(false);
            if (!res.ok) {
              if (NOT_REGISTERED_CODES.includes(res.error.code)) {
                clearSessionToken(code);
                setNeedsNickname(true);
              } else {
                setError(res.error.message);
              }
              return;
            }

            const state = res.data;
            saveSessionToken(state.tournament.code, state.self.sessionToken);
            setTournament(state.tournament);
            setSelf(state.self);
            setPlayers(state.players);
            setMatches(state.matches);
            setMessages(state.messages);
            setNotifications(state.notifications);
            setNeedsNickname(false);
          }
        );
      } catch (err) {
        if (isCancelled?.()) return;
        setLoading(false);
        setError(
          err instanceof Error ? err.message : 'Erreur de connexion au salon.'
        );
      }
    },
    [code, setNotifications]
  );

  useEffect(() => {
    let cancelled = false;
    const isCancelled = () => cancelled;

    const onConnect = () => {
      setWsConnected(true);
      // Coupure brève : le serveur a déjà rétabli la session et les messages manqués.
      if (socket.recovered) return;
      const token = getSessionToken(code);
      if (token) {
        socket.emit('tournament:join', { code, sessionToken: token });
      }
    };
    const onDisconnect = () => setWsConnected(false);

    const onTournamentState = (state: {
      tournament: TournamentDTO;
      self: SelfPlayerDTO;
      players: PlayerDTO[];
      matches: MatchDTO[];
      messages: ChatMessageDTO[];
      notifications: typeof notifications;
    }) => {
      saveSessionToken(state.tournament.code, state.self.sessionToken);
      setTournament(state.tournament);
      setSelf(state.self);
      setPlayers(state.players);
      setMatches(state.matches);
      setMessages(state.messages);
      setNotifications(state.notifications);
      setNeedsNickname(false);
      setLoading(false);
    };

    const onTournamentUpdated = (updated: TournamentDTO) => {
      setTournament(updated);
    };

    const onPlayersUpdated = (updated: PlayerDTO[]) => {
      setPlayers(updated);
    };

    const onBracketUpdated = (updated: MatchDTO[]) => {
      setMatches(updated);
    };

    const onMatchAssigned = (payload: {
      match: MatchDTO;
      opponentName: string;
    }) => {
      setAssignedBanner(
        `Nouveau duel assigné (Tour ${payload.match.round}) contre ${payload.opponentName} !`
      );
    };

    const onDisputeCreated = (payload: { match: MatchDTO }) => {
      setDisputeBanner(
        `Nouvelle contestation sur le duel Tour ${payload.match.round} (#${
          payload.match.position + 1
        }) — arbitrage requis.`
      );
    };

    const onChatMessage = (msg: ChatMessageDTO) => {
      setMessages((prev) =>
        prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
      );
    };

    const onPlayerKicked = (payload: { reason: string }) => {
      clearSessionToken(code);
      setSelf(null);
      setTournament(null);
      setNeedsNickname(true);
      setError(payload.reason);
    };

    const onActionError = (err: { code: string; message: string }) => {
      if (!NOT_REGISTERED_CODES.includes(err.code)) setError(err.message);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('tournament:state', onTournamentState);
    socket.on('tournament:updated', onTournamentUpdated);
    socket.on('players:updated', onPlayersUpdated);
    socket.on('bracket:updated', onBracketUpdated);
    socket.on('match:assigned', onMatchAssigned);
    socket.on('dispute:created', onDisputeCreated);
    socket.on('chat:message', onChatMessage);
    socket.on('player:kicked', onPlayerKicked);
    socket.on('error:action', onActionError);

    const savedToken = getSessionToken(code);
    const initialNickname = routeState?.nickname;

    // Toujours tenter : le serveur reconnaît le compte s'il est déjà inscrit,
    // même depuis un autre navigateur.
    void joinRoom(
      {
        sessionToken: savedToken ?? undefined,
        nickname: initialNickname,
      },
      isCancelled
    );

    return () => {
      cancelled = true;
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('tournament:state', onTournamentState);
      socket.off('tournament:updated', onTournamentUpdated);
      socket.off('players:updated', onPlayersUpdated);
      socket.off('bracket:updated', onBracketUpdated);
      socket.off('match:assigned', onMatchAssigned);
      socket.off('dispute:created', onDisputeCreated);
      socket.off('chat:message', onChatMessage);
      socket.off('player:kicked', onPlayerKicked);
      socket.off('error:action', onActionError);
      socket.disconnect();
    };
  }, [code, joinRoom, routeState?.nickname, setNotifications]);

  const handlePromptJoin = (e: FormEvent) => {
    e.preventDefault();
    const nick = promptNickname.trim();
    if (!nick) return;
    void joinRoom({ nickname: nick });
  };

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLabel(label);
      window.setTimeout(() => setCopiedLabel(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleKickPlayer = (playerId: string) => {
    setError(null);
    socket.emit('admin:kick_player', { playerId }, (res) => {
      if (!res.ok) setError(res.error.message);
    });
  };

  const handleStartTournament = (
    mode: PairingMode,
    pairings?: Array<[string | null, string | null]>
  ) => {
    setError(null);
    setStarting(true);
    socket.emit('admin:start_tournament', { mode, pairings }, (res) => {
      setStarting(false);
      if (!res.ok) setError(res.error.message);
    });
  };

  const handleAssignMatch = (
    matchId: string,
    player1Id: string | null,
    player2Id: string | null
  ) => {
    setError(null);
    socket.emit(
      'admin:assign_match',
      { matchId, player1Id, player2Id },
      (res) => {
        if (!res.ok) setError(res.error.message);
      }
    );
  };

  const handleReportMatch = (payload: {
    matchId: string;
    winnerId: string;
    scoreP1: number;
    scoreP2: number;
  }) => {
    setError(null);
    socket.emit('match:report', payload, (res) => {
      if (!res.ok) setError(res.error.message);
    });
  };

  const handleValidateMatch = (matchId: string) => {
    setError(null);
    socket.emit('match:validate', { matchId }, (res) => {
      if (!res.ok) setError(res.error.message);
    });
  };

  const handleContestMatch = (matchId: string, reason: string) => {
    setError(null);
    socket.emit('match:contest', { matchId, reason }, (res) => {
      if (!res.ok) setError(res.error.message);
    });
  };

  const handleResolveDispute = (payload: {
    matchId: string;
    action: 'RESOLVE' | 'RESET';
    winnerId?: string;
    scoreP1?: number;
    scoreP2?: number;
  }) => {
    setError(null);
    socket.emit('admin:resolve_dispute', payload, (res) => {
      if (!res.ok) {
        setError(res.error.message);
      } else {
        setDisputeBanner(null);
      }
    });
  };

  const handleSendNotification = (
    level: NotificationLevel,
    message: string,
    onSuccess: () => void
  ) => {
    setError(null);
    socket.emit('admin:notify', { level, message }, (res) => {
      if (!res.ok) {
        setError(res.error.message);
      } else {
        onSuccess();
      }
    });
  };

  const handleSendChat = (content: string, onSuccess: () => void) => {
    setError(null);
    socket.emit('chat:send', { content }, (res) => {
      if (!res.ok) {
        setError(res.error.message);
      } else {
        onSuccess();
      }
    });
  };

  const competitorCount = useMemo(
    () => players.filter((p) => p.role === 'PLAYER').length,
    [players]
  );

  const playerById = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players]
  );

  const myActiveMatch = useMemo(() => {
    if (!self) return null;
    return (
      matches.find(
        (m) =>
          (m.player1Id === self.id || m.player2Id === self.id) &&
          (m.status === 'PENDING' ||
            m.status === 'REPORTED' ||
            m.status === 'DISPUTED')
      ) ?? null
    );
  }, [matches, self]);

  const champion = tournament?.winnerId
    ? playerById.get(tournament.winnerId)
    : undefined;

  return (
    <main className="mx-auto flex min-h-screen max-w-7xl flex-col gap-5 px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-white">
              {tournament ? tournament.name : `Salon ${code}`}
            </h1>
            {tournament && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  tournament.status === 'WAITING'
                    ? 'bg-amber-500/15 text-amber-300'
                    : tournament.status === 'IN_PROGRESS'
                      ? 'bg-indigo-500/15 text-indigo-300'
                      : 'bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {tournament.status === 'WAITING'
                  ? 'En attente'
                  : tournament.status === 'IN_PROGRESS'
                    ? 'En cours'
                    : 'Terminé'}
              </span>
            )}
          </div>
          {tournament && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <button
                type="button"
                onClick={() => void handleCopy(tournament.code, 'code')}
                className="cursor-pointer rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-200 hover:border-indigo-500"
              >
                Code : {tournament.code}
                {copiedLabel === 'code' ? ' ✓' : ''}
              </button>
              <button
                type="button"
                onClick={() => void handleCopy(window.location.href, 'link')}
                className="cursor-pointer rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300 hover:border-indigo-500 hover:text-white"
              >
                {copiedLabel === 'link' ? 'Lien copié ✓' : 'Copier le lien'}
              </button>
              <span className="rounded-md bg-slate-900 px-2 py-1 text-slate-300">
                {competitorCount}/{tournament.maxPlayers} joueurs
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {self && (
            <span className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-slate-200">
              {self.nickname}{' '}
              <span className="text-indigo-400">
                ({self.role === 'ADMIN' ? 'Admin' : 'Joueur'})
              </span>
            </span>
          )}
          <span
            className={`rounded-full px-3 py-1 font-medium ${
              wsConnected
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-rose-500/15 text-rose-300'
            }`}
          >
            WS : {wsConnected ? 'Connecté' : 'Déconnecté'}
          </span>
          <span
            className={`rounded-full px-3 py-1 font-medium ${
              sseConnected
                ? 'bg-sky-500/15 text-sky-300'
                : 'bg-amber-500/15 text-amber-300'
            }`}
          >
            SSE : {sseConnected ? 'Actif' : 'En attente'}
          </span>
        </div>
      </header>

      <NotificationBanner notifications={notifications} />

      {error && (
        <div className="flex items-center justify-between rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="cursor-pointer text-xs text-rose-300 hover:text-white"
          >
            Fermer
          </button>
        </div>
      )}

      {disputeBanner && self?.role === 'ADMIN' && (
        <div className="flex items-center justify-between rounded-xl border border-rose-500/60 bg-rose-500/20 px-4 py-3 text-sm font-medium text-rose-100">
          <span>{disputeBanner}</span>
          <button
            type="button"
            onClick={() => setDisputeBanner(null)}
            className="cursor-pointer text-xs text-rose-200 hover:text-white"
          >
            OK
          </button>
        </div>
      )}

      {assignedBanner && (
        <div className="flex items-center justify-between rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-4 py-3 text-sm font-medium text-indigo-100">
          <span>{assignedBanner}</span>
          <button
            type="button"
            onClick={() => setAssignedBanner(null)}
            className="cursor-pointer text-xs text-indigo-300 hover:text-white"
          >
            OK
          </button>
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-10 text-center text-sm text-slate-400">
          Connexion au salon {code}…
        </div>
      ) : needsNickname || !tournament || !self ? (
        <section className="mx-auto w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <h2 className="text-lg font-semibold text-white">
            Rejoindre le salon {code}
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Choisissez votre pseudo pour entrer dans la pool.
          </p>
          <form onSubmit={handlePromptJoin} className="mt-5 flex flex-col gap-4">
            <input
              type="text"
              placeholder="Votre pseudo (2 à 24 car.)"
              minLength={2}
              maxLength={24}
              value={promptNickname}
              onChange={(e) => setPromptNickname(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500"
              required
            />
            <button
              type="submit"
              className="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
            >
              Entrer dans le salon
            </button>
          </form>
        </section>
      ) : (
        <div className="grid flex-1 gap-6 lg:grid-cols-3">
          <div className="flex flex-col gap-6 lg:col-span-2">
            {champion && (
              <section className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-5 text-center">
                <p className="text-xs font-semibold tracking-wider text-emerald-300 uppercase">
                  Vainqueur du tournoi
                </p>
                <p className="mt-1 text-2xl font-bold text-white">
                  🏆 {champion.nickname}
                </p>
              </section>
            )}

            {self.role === 'ADMIN' && (
              <AdminPanel
                tournamentStatus={tournament.status}
                matches={matches}
                playerById={playerById}
                onResolveDispute={handleResolveDispute}
                onSendNotification={handleSendNotification}
              />
            )}

            {tournament.status === 'IN_PROGRESS' && myActiveMatch && (
              <MyMatchCard
                match={myActiveMatch}
                self={self}
                playerById={playerById}
                onReport={handleReportMatch}
                onValidate={handleValidateMatch}
                onContest={handleContestMatch}
              />
            )}

            {tournament.status === 'WAITING' ? (
              <LobbyView
                tournament={tournament}
                self={self}
                players={players}
                starting={starting}
                onKickPlayer={handleKickPlayer}
                onStartTournament={handleStartTournament}
              />
            ) : (
              <BracketView
                matches={matches}
                players={players}
                self={self}
                onAssignMatch={
                  self.role === 'ADMIN' ? handleAssignMatch : undefined
                }
              />
            )}
          </div>

          <GlobalChat
            messages={messages}
            selfId={self.id}
            onSendMessage={handleSendChat}
          />
        </div>
      )}
    </main>
  );
}
