import { useEffect, useMemo, useState } from 'react';
import {
  MAX_PLAYERS,
  type PairingMode,
  type PlayerDTO,
  type SelfPlayerDTO,
  type TournamentDTO,
} from '@wtr-tourney/shared';

interface LobbyViewProps {
  tournament: TournamentDTO;
  self: SelfPlayerDTO;
  players: PlayerDTO[];
  starting: boolean;
  onKickPlayer: (playerId: string) => void;
  onStartTournament: (
    mode: PairingMode,
    pairings?: Array<[string | null, string | null]>
  ) => void;
}

function nextPowerOfTwo(n: number): number {
  let size = 2;
  while (size < n) size *= 2;
  return size;
}

export function LobbyView({
  tournament,
  self,
  players,
  starting,
  onKickPlayer,
  onStartTournament,
}: LobbyViewProps) {
  const isAdmin = self.role === 'ADMIN';
  const admin = players.find((p) => p.role === 'ADMIN');
  const competitors = useMemo(
    () => players.filter((p) => p.role === 'PLAYER'),
    [players]
  );

  const [mode, setMode] = useState<PairingMode>('RANDOM');
  const firstRoundMatchCount =
    competitors.length >= 2 ? nextPowerOfTwo(competitors.length) / 2 : 0;

  const [manualPairings, setManualPairings] = useState<
    Array<[string | null, string | null]>
  >([]);

  // Synchroniser le nombre de duels et retirer d'éventuels joueurs expulsés
  useEffect(() => {
    const validIds = new Set(competitors.map((c) => c.id));
    setManualPairings((prev) =>
      Array.from({ length: firstRoundMatchCount }, (_, idx) => {
        const existing = prev[idx];
        const p1 = existing?.[0] && validIds.has(existing[0]) ? existing[0] : null;
        const p2 = existing?.[1] && validIds.has(existing[1]) ? existing[1] : null;
        return [p1, p2];
      })
    );
  }, [competitors, firstRoundMatchCount]);

  const placedPlayerIds = useMemo(() => {
    const set = new Set<string>();
    for (const [p1, p2] of manualPairings) {
      if (p1) set.add(p1);
      if (p2) set.add(p2);
    }
    return set;
  }, [manualPairings]);

  const hasEmptyDuel = manualPairings.some(([p1, p2]) => !p1 && !p2);
  const allPlayersPlaced =
    competitors.length >= 2 && placedPlayerIds.size === competitors.length;
  const canStart =
    competitors.length >= 2 &&
    !starting &&
    (mode === 'RANDOM' || (allPlayersPlaced && !hasEmptyDuel));

  const updateSlot = (matchIdx: number, slot: 0 | 1, value: string) => {
    setManualPairings((prev) =>
      prev.map((pair, idx) => {
        if (idx !== matchIdx) return pair;
        const next: [string | null, string | null] = [pair[0], pair[1]];
        next[slot] = value || null;
        return next;
      })
    );
  };

  const handleAutoFillManual = () => {
    if (competitors.length < 2) return;
    const bracketSize = nextPowerOfTwo(competitors.length);
    const byes = bracketSize - competitors.length;
    const shuffled = [...competitors].sort(() => Math.random() - 0.5);
    const filled: Array<[string | null, string | null]> = [];
    let cursor = 0;
    for (let i = 0; i < firstRoundMatchCount; i++) {
      if (i < byes) {
        filled.push([shuffled[cursor++]?.id ?? null, null]);
      } else {
        filled.push([
          shuffled[cursor++]?.id ?? null,
          shuffled[cursor++]?.id ?? null,
        ]);
      }
    }
    setManualPairings(filled);
  };

  const handleResetManual = () => {
    setManualPairings(
      Array.from({ length: firstRoundMatchCount }, () => [null, null])
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Liste des inscrits */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Salle d&apos;attente
            </h2>
            <p className="text-sm text-slate-400">
              Organisateur :{' '}
              <span className="font-medium text-slate-200">
                {admin?.nickname ?? 'Admin'}
              </span>
              {admin && (
                <span
                  className={`ml-2 inline-block h-2 w-2 rounded-full ${
                    admin.isOnline ? 'bg-emerald-400' : 'bg-slate-600'
                  }`}
                />
              )}
            </p>
          </div>
          <span className="rounded-full border border-indigo-500/40 bg-indigo-500/10 px-3.5 py-1 text-sm font-semibold text-indigo-300">
            {competitors.length} / {tournament.maxPlayers || MAX_PLAYERS} joueurs
          </span>
        </div>

        {competitors.length === 0 ? (
          <div className="mt-5 rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">
            Aucun joueur inscrit pour le moment. Partagez le code{' '}
            <span className="font-mono font-semibold text-white">
              {tournament.code}
            </span>{' '}
            pour remplir la pool (2 à {MAX_PLAYERS} joueurs).
          </div>
        ) : (
          <ul className="mt-5 grid gap-2.5 sm:grid-cols-2">
            {competitors.map((player, index) => (
              <li
                key={player.id}
                className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 ${
                  player.id === self.id
                    ? 'border-indigo-500/60 bg-indigo-500/10'
                    : 'border-slate-800 bg-slate-950/70'
                }`}
              >
                <div className="flex items-center gap-2.5 overflow-hidden">
                  <span className="text-xs font-mono text-slate-500">
                    #{index + 1}
                  </span>
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                      player.isOnline ? 'bg-emerald-400' : 'bg-slate-600'
                    }`}
                    title={player.isOnline ? 'En ligne' : 'Hors ligne'}
                  />
                  <span className="truncate text-sm font-medium text-white">
                    {player.nickname}
                  </span>
                  {player.id === self.id && (
                    <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300">
                      Vous
                    </span>
                  )}
                </div>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => onKickPlayer(player.id)}
                    className="cursor-pointer rounded-md px-2 py-1 text-xs text-rose-400 transition hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    Retirer
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Configuration & lancement (Admin) ou attente (Joueur) */}
      {isAdmin ? (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">
                Configuration du bracket
              </h2>
              <p className="text-sm text-slate-400">
                Choisissez le mode d&apos;assignation du 1er tour avant de lancer.
              </p>
            </div>

            <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => setMode('RANDOM')}
                className={`cursor-pointer rounded-md px-3 py-1.5 transition ${
                  mode === 'RANDOM'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Tirage aléatoire
              </button>
              <button
                type="button"
                onClick={() => setMode('MANUAL')}
                className={`cursor-pointer rounded-md px-3 py-1.5 transition ${
                  mode === 'MANUAL'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Assignation manuelle
              </button>
            </div>
          </div>

          {competitors.length < 2 ? (
            <p className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-sm text-slate-400">
              Il faut au moins <strong className="text-white">2 joueurs</strong>{' '}
              inscrits pour générer l&apos;arbre d&apos;élimination directe.
            </p>
          ) : mode === 'RANDOM' ? (
            <p className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-sm text-slate-300">
              Un arbre de{' '}
              <strong className="text-white">
                {nextPowerOfTwo(competitors.length)} places
              </strong>{' '}
              sera généré aléatoirement
              {nextPowerOfTwo(competitors.length) - competitors.length > 0 && (
                <>
                  {' '}
                  avec{' '}
                  <strong className="text-emerald-300">
                    {nextPowerOfTwo(competitors.length) - competitors.length}{' '}
                    exemption(s) (BYE)
                  </strong>{' '}
                  réparties automatiquement au 1er tour
                </>
              )}
              .
            </p>
          ) : (
            <div className="mt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-300">
                  Joueurs placés :{' '}
                  <strong
                    className={
                      allPlayersPlaced ? 'text-emerald-400' : 'text-amber-300'
                    }
                  >
                    {placedPlayerIds.size} / {competitors.length}
                  </strong>
                  {hasEmptyDuel && (
                    <span className="ml-2 text-rose-400">
                      (chaque duel doit contenir au moins 1 joueur)
                    </span>
                  )}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleAutoFillManual}
                    className="cursor-pointer rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
                  >
                    Pré-remplir
                  </button>
                  <button
                    type="button"
                    onClick={handleResetManual}
                    className="cursor-pointer rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-400 hover:text-white"
                  >
                    Vider
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {manualPairings.map(([p1, p2], idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-800 bg-slate-950/70 p-3"
                  >
                    <div className="mb-2 flex items-center justify-between text-xs font-medium text-slate-400">
                      <span>Duel #{idx + 1}</span>
                      {((p1 && !p2) || (!p1 && p2)) && (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                          BYE auto
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col gap-2">
                      {([0, 1] as const).map((slot) => {
                        const currentVal = slot === 0 ? p1 : p2;
                        return (
                          <select
                            key={slot}
                            value={currentVal ?? ''}
                            onChange={(e) =>
                              updateSlot(idx, slot, e.target.value)
                            }
                            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-white outline-none focus:border-indigo-500"
                          >
                            <option value="">
                              {slot === 0
                                ? '— Joueur 1 —'
                                : '— Exemption (BYE) —'}
                            </option>
                            {competitors.map((c) => {
                              const usedElsewhere =
                                placedPlayerIds.has(c.id) &&
                                currentVal !== c.id;
                              return (
                                <option
                                  key={c.id}
                                  value={c.id}
                                  disabled={usedElsewhere}
                                >
                                  {c.nickname}
                                  {usedElsewhere ? ' (déjà placé)' : ''}
                                </option>
                              );
                            })}
                          </select>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6 flex justify-end">
            <button
              type="button"
              disabled={!canStart}
              onClick={() =>
                onStartTournament(
                  mode,
                  mode === 'MANUAL' ? manualPairings : undefined
                )
              }
              className="cursor-pointer rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {starting ? 'Génération du bracket…' : 'Lancer le tournoi'}
            </button>
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 text-sm text-slate-300">
          Vous êtes inscrit dans le salon. Le bracket s&apos;affichera
          automatiquement dès que l&apos;organisateur lancera le tournoi.
        </section>
      )}
    </div>
  );
}
