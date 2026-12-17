import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type {
  MatchDTO,
  NotificationLevel,
  PlayerDTO,
  TournamentStatus,
} from '@wtr-tourney/shared';

interface AdminPanelProps {
  tournamentStatus: TournamentStatus;
  matches: MatchDTO[];
  playerById: Map<string, PlayerDTO>;
  onResolveDispute: (payload: {
    matchId: string;
    action: 'RESOLVE' | 'RESET';
    winnerId?: string;
    scoreP1?: number;
    scoreP2?: number;
  }) => void;
  onSendNotification: (
    level: NotificationLevel,
    message: string,
    onSuccess: () => void
  ) => void;
}

type AdminTab = 'DISPUTES' | 'NOTIFY' | 'FORCE';

interface ResolutionDraft {
  winnerId: string;
  scoreP1: number;
  scoreP2: number;
}

export function AdminPanel({
  tournamentStatus,
  matches,
  playerById,
  onResolveDispute,
  onSendNotification,
}: AdminPanelProps) {
  const disputedMatches = useMemo(
    () => matches.filter((m) => m.status === 'DISPUTED'),
    [matches]
  );

  const openMatches = useMemo(
    () =>
      matches.filter(
        (m) =>
          (m.status === 'PENDING' || m.status === 'REPORTED') &&
          m.player1Id &&
          m.player2Id
      ),
    [matches]
  );

  const [activeTab, setActiveTab] = useState<AdminTab>(
    disputedMatches.length > 0 ? 'DISPUTES' : 'NOTIFY'
  );
  const [drafts, setDrafts] = useState<Record<string, ResolutionDraft>>({});

  // Formulaire SSE Notification
  const [notifLevel, setNotifLevel] = useState<NotificationLevel>('INFO');
  const [notifMessage, setNotifMessage] = useState('');
  const [notifSent, setNotifSent] = useState(false);

  // Basculer automatiquement sur l'onglet Contestations lorsqu'un litige arrive
  useEffect(() => {
    if (disputedMatches.length > 0) {
      setActiveTab('DISPUTES');
    }
  }, [disputedMatches.length]);

  const getDraft = (match: MatchDTO): ResolutionDraft => {
    if (drafts[match.id]) return drafts[match.id];
    const fallbackWinner =
      match.reportedWinnerId ?? match.player1Id ?? '';
    return {
      winnerId: fallbackWinner,
      scoreP1:
        match.scoreP1 ?? (fallbackWinner === match.player1Id ? 1 : 0),
      scoreP2:
        match.scoreP2 ?? (fallbackWinner === match.player2Id ? 1 : 0),
    };
  };

  const updateDraft = (
    match: MatchDTO,
    patch: Partial<ResolutionDraft>
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [match.id]: { ...getDraft(match), ...patch },
    }));
  };

  const handleNotifSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = notifMessage.trim();
    if (!trimmed) return;
    onSendNotification(notifLevel, trimmed, () => {
      setNotifMessage('');
      setNotifSent(true);
      window.setTimeout(() => setNotifSent(false), 2500);
    });
  };

  const renderMatchArbitrationCard = (match: MatchDTO, isDispute: boolean) => {
    const p1Name = match.player1Id
      ? (playerById.get(match.player1Id)?.nickname ?? 'Joueur 1')
      : '—';
    const p2Name = match.player2Id
      ? (playerById.get(match.player2Id)?.nickname ?? 'Joueur 2')
      : '—';
    const reporterName = match.reportedById
      ? (playerById.get(match.reportedById)?.nickname ?? 'Joueur')
      : null;
    const contestantName = match.disputedById
      ? (playerById.get(match.disputedById)?.nickname ?? 'Adversaire')
      : null;
    const draft = getDraft(match);

    return (
      <div
        key={match.id}
        className={`rounded-xl border p-4 ${
          isDispute
            ? 'border-rose-500/40 bg-rose-950/20'
            : 'border-slate-800 bg-slate-950/70'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-white">
            Tour {match.round} · Duel #{match.position + 1} : {p1Name} vs{' '}
            {p2Name}
          </p>
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
            {match.status}
          </span>
        </div>

        {reporterName && (
          <p className="mt-1.5 text-xs text-slate-300">
            Déclaré par <strong>{reporterName}</strong> :{' '}
            <span className="font-mono">
              {match.scoreP1 ?? 0} - {match.scoreP2 ?? 0}
            </span>
          </p>
        )}

        {isDispute && match.disputeReason && (
          <p className="mt-1 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-xs text-rose-200">
            <strong>{contestantName ?? 'Contestataire'} :</strong> «{' '}
            {match.disputeReason} »
          </p>
        )}

        <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-xs text-slate-300">
            <span>Vainqueur officiel</span>
            <select
              value={draft.winnerId}
              onChange={(e) => {
                const w = e.target.value;
                updateDraft(match, {
                  winnerId: w,
                  scoreP1:
                    w === match.player1Id
                      ? Math.max(draft.scoreP1, draft.scoreP2)
                      : draft.scoreP1,
                  scoreP2:
                    w === match.player2Id
                      ? Math.max(draft.scoreP1, draft.scoreP2)
                      : draft.scoreP2,
                });
              }}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
            >
              {match.player1Id && (
                <option value={match.player1Id}>{p1Name}</option>
              )}
              {match.player2Id && (
                <option value={match.player2Id}>{p2Name}</option>
              )}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs text-slate-300">
            <span>Score {p1Name}</span>
            <input
              type="number"
              min={0}
              max={999}
              value={draft.scoreP1}
              onChange={(e) =>
                updateDraft(match, {
                  scoreP1: Math.max(0, Number(e.target.value)),
                })
              }
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-white"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-slate-300">
            <span>Score {p2Name}</span>
            <input
              type="number"
              min={0}
              max={999}
              value={draft.scoreP2}
              onChange={(e) =>
                updateDraft(match, {
                  scoreP2: Math.max(0, Number(e.target.value)),
                })
              }
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-white"
            />
          </label>
        </div>

        <div className="mt-3 flex flex-wrap justify-end gap-2">
          {(isDispute || match.status === 'REPORTED') && (
            <button
              type="button"
              onClick={() =>
                onResolveDispute({ matchId: match.id, action: 'RESET' })
              }
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              Réinitialiser le duel
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onResolveDispute({
                matchId: match.id,
                action: 'RESOLVE',
                winnerId: draft.winnerId,
                scoreP1: draft.scoreP1,
                scoreP2: draft.scoreP2,
              })
            }
            className="cursor-pointer rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            {isDispute ? 'Trancher le litige' : 'Forcer le résultat'}
          </button>
        </div>
      </div>
    );
  };

  return (
    <section className="rounded-2xl border border-amber-500/30 bg-slate-900/80 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-amber-200">
          Panneau Administrateur
        </h2>

        <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('NOTIFY')}
            className={`cursor-pointer rounded-md px-3 py-1.5 transition ${
              activeTab === 'NOTIFY'
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Notification SSE
          </button>

          {tournamentStatus !== 'WAITING' && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('DISPUTES')}
                className={`cursor-pointer flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                  activeTab === 'DISPUTES'
                    ? 'bg-rose-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <span>Contestations</span>
                {disputedMatches.length > 0 && (
                  <span className="rounded-full bg-rose-400 px-1.5 py-0.2 text-[10px] font-bold text-slate-950">
                    {disputedMatches.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('FORCE')}
                className={`cursor-pointer rounded-md px-3 py-1.5 transition ${
                  activeTab === 'FORCE'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Forfaits ({openMatches.length})
              </button>
            </>
          )}
        </div>
      </div>

      {/* Onglet Diffusion SSE */}
      {activeTab === 'NOTIFY' && (
        <form onSubmit={handleNotifSubmit} className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {(['INFO', 'WARNING', 'URGENT'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setNotifLevel(lvl)}
                className={`cursor-pointer rounded-lg border px-3 py-1 text-xs font-semibold transition ${
                  notifLevel === lvl
                    ? lvl === 'URGENT'
                      ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                      : lvl === 'WARNING'
                        ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                        : 'border-sky-500 bg-sky-500/20 text-sky-200'
                    : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-white'
                }`}
              >
                {lvl}
              </button>
            ))}
            <span className="ml-auto text-[11px] text-slate-500">
              {notifMessage.length}/300
            </span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              maxLength={300}
              placeholder="Annonce diffusée à tous les participants via SSE…"
              value={notifMessage}
              onChange={(e) => setNotifMessage(e.target.value)}
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white outline-none focus:border-sky-500"
              required
            />
            <button
              type="submit"
              className="cursor-pointer rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-500"
            >
              Diffuser (SSE)
            </button>
          </div>

          {notifSent && (
            <p className="text-xs text-emerald-300">
              Notification diffusée en direct sur le flux SSE du salon.
            </p>
          )}
        </form>
      )}

      {/* Onglet Contestations */}
      {activeTab === 'DISPUTES' && (
        <div className="mt-4 space-y-3">
          {disputedMatches.length === 0 ? (
            <p className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-sm text-slate-400">
              Aucune contestation en attente.
            </p>
          ) : (
            disputedMatches.map((m) => renderMatchArbitrationCard(m, true))
          )}
        </div>
      )}

      {/* Onglet Forfaits / Arbitrage direct */}
      {activeTab === 'FORCE' && (
        <div className="mt-4 space-y-3">
          {openMatches.length === 0 ? (
            <p className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-sm text-slate-400">
              Aucun duel ouvert à arbitrer.
            </p>
          ) : (
            openMatches.map((m) => renderMatchArbitrationCard(m, false))
          )}
        </div>
      )}
    </section>
  );
}
