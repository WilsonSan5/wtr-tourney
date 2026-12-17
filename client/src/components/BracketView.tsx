import { useMemo, useState } from 'react';
import type {
  MatchDTO,
  MatchStatus,
  PlayerDTO,
  SelfPlayerDTO,
} from '@wtr-tourney/shared';

interface BracketViewProps {
  matches: MatchDTO[];
  players: PlayerDTO[];
  self: SelfPlayerDTO;
  onAssignMatch?: (
    matchId: string,
    player1Id: string | null,
    player2Id: string | null
  ) => void;
}

function getRoundLabel(round: number, totalRounds: number): string {
  const fromEnd = totalRounds - round;
  if (fromEnd === 0) return 'Finale';
  if (fromEnd === 1) return 'Demi-finales';
  if (fromEnd === 2) return 'Quarts de finale';
  if (fromEnd === 3) return 'Huitièmes de finale';
  return `Tour ${round}`;
}

function getStatusBadge(match: MatchDTO): { label: string; className: string } {
  const isBye =
    match.status === 'VALIDATED' && (!match.player1Id || !match.player2Id);
  if (isBye) {
    return {
      label: 'BYE',
      className: 'bg-slate-800 text-slate-300 border-slate-700',
    };
  }

  const map: Record<MatchStatus, { label: string; className: string }> = {
    WAITING_PLAYERS: {
      label: 'En attente',
      className: 'bg-slate-800/80 text-slate-400 border-slate-700',
    },
    PENDING: {
      label: 'À jouer',
      className: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40',
    },
    REPORTED: {
      label: 'À valider',
      className: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    },
    DISPUTED: {
      label: 'Contesté',
      className: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
    },
    VALIDATED: {
      label: 'Validé',
      className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    },
  };
  return map[match.status];
}

export function BracketView({
  matches,
  players,
  self,
  onAssignMatch,
}: BracketViewProps) {
  const isAdmin = self.role === 'ADMIN';
  const [editingMatchId, setEditingMatchId] = useState<string | null>(null);
  const [draftP1, setDraftP1] = useState<string>('');
  const [draftP2, setDraftP2] = useState<string>('');

  const competitors = useMemo(
    () => players.filter((p) => p.role === 'PLAYER'),
    [players]
  );

  const playerById = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players]
  );

  const rounds = useMemo(() => {
    const grouped = new Map<number, MatchDTO[]>();
    for (const match of matches) {
      const list = grouped.get(match.round) ?? [];
      list.push(match);
      grouped.set(match.round, list);
    }
    return [...grouped.entries()]
      .sort(([a], [b]) => a - b)
      .map(([round, list]) => ({
        round,
        matches: list.sort((a, b) => a.position - b.position),
      }));
  }, [matches]);

  const totalRounds = rounds.length;

  const openEditor = (match: MatchDTO) => {
    setEditingMatchId(match.id);
    setDraftP1(match.player1Id ?? '');
    setDraftP2(match.player2Id ?? '');
  };

  const submitEditor = () => {
    if (!editingMatchId || !onAssignMatch) return;
    onAssignMatch(editingMatchId, draftP1 || null, draftP2 || null);
    setEditingMatchId(null);
  };

  if (rounds.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
        Aucun match dans le bracket pour le moment.
      </div>
    );
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-white">
          Arbre du tournoi (Élimination directe)
        </h2>
        <span className="text-xs text-slate-400">
          {totalRounds} tour{totalRounds > 1 ? 's' : ''} · {matches.length}{' '}
          match{matches.length > 1 ? 's' : ''}
        </span>
      </div>

      <div className="overflow-x-auto pb-3">
        <div className="flex min-w-max gap-6">
          {rounds.map(({ round, matches: roundMatches }) => (
            <div key={round} className="flex w-64 shrink-0 flex-col">
              <h3 className="mb-3 rounded-lg bg-slate-950/80 px-3 py-1.5 text-center text-xs font-semibold tracking-wide text-slate-300 uppercase">
                {getRoundLabel(round, totalRounds)}
              </h3>

              <div className="flex flex-1 flex-col justify-around gap-4">
                {roundMatches.map((match) => {
                  const badge = getStatusBadge(match);
                  const isMyMatch =
                    match.player1Id === self.id || match.player2Id === self.id;
                  const canEdit =
                    isAdmin &&
                    Boolean(onAssignMatch) &&
                    (match.status === 'WAITING_PLAYERS' ||
                      match.status === 'PENDING');
                  const isEditing = editingMatchId === match.id;
                  const isByeMatch =
                    match.status === 'VALIDATED' &&
                    (!match.player1Id || !match.player2Id);

                  return (
                    <article
                      key={match.id}
                      className={`rounded-xl border p-3 transition ${
                        isMyMatch
                          ? 'border-indigo-500/70 bg-indigo-950/30 shadow-sm shadow-indigo-500/10'
                          : 'border-slate-800 bg-slate-950/80'
                      }`}
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-slate-500">
                          T{match.round} · #{match.position + 1}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          {canEdit && !isEditing && (
                            <button
                              type="button"
                              onClick={() => openEditor(match)}
                              className="cursor-pointer rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800 hover:text-white"
                            >
                              Assigner
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="space-y-2 pt-1">
                          <select
                            value={draftP1}
                            onChange={(e) => setDraftP1(e.target.value)}
                            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                          >
                            <option value="">— Vide —</option>
                            {competitors.map((c) => (
                              <option
                                key={c.id}
                                value={c.id}
                                disabled={c.id === draftP2}
                              >
                                {c.nickname}
                              </option>
                            ))}
                          </select>
                          <select
                            value={draftP2}
                            onChange={(e) => setDraftP2(e.target.value)}
                            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                          >
                            <option value="">— Vide —</option>
                            {competitors.map((c) => (
                              <option
                                key={c.id}
                                value={c.id}
                                disabled={c.id === draftP1}
                              >
                                {c.nickname}
                              </option>
                            ))}
                          </select>
                          <div className="flex justify-end gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => setEditingMatchId(null)}
                              className="cursor-pointer rounded px-2 py-1 text-[11px] text-slate-400 hover:text-white"
                            >
                              Annuler
                            </button>
                            <button
                              type="button"
                              onClick={submitEditor}
                              className="cursor-pointer rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-500"
                            >
                              Valider
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {(
                            [
                              {
                                id: match.player1Id,
                                score: match.scoreP1,
                              },
                              {
                                id: match.player2Id,
                                score: match.scoreP2,
                              },
                            ] as const
                          ).map((slot, idx) => {
                            const player = slot.id
                              ? playerById.get(slot.id)
                              : undefined;
                            const isWinner =
                              Boolean(slot.id) && match.winnerId === slot.id;
                            const isSelfSlot = slot.id === self.id;

                            return (
                              <div
                                key={idx}
                                className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs ${
                                  isWinner
                                    ? 'bg-emerald-500/15 font-semibold text-emerald-200'
                                    : isSelfSlot
                                      ? 'bg-indigo-500/15 font-medium text-indigo-200'
                                      : 'bg-slate-900/90 text-slate-200'
                                }`}
                              >
                                <div className="flex items-center gap-2 overflow-hidden">
                                  {player ? (
                                    <>
                                      <span
                                        className={`h-2 w-2 shrink-0 rounded-full ${
                                          player.isOnline
                                            ? 'bg-emerald-400'
                                            : 'bg-slate-600'
                                        }`}
                                      />
                                      <span className="truncate">
                                        {player.nickname}
                                      </span>
                                    </>
                                  ) : (
                                    <span className="italic text-slate-500">
                                      {isByeMatch ? 'BYE (Exempté)' : 'À déterminer'}
                                    </span>
                                  )}
                                </div>
                                {slot.score !== null && (
                                  <span className="ml-2 font-mono font-bold">
                                    {slot.score}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
