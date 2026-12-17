import { useEffect, useState, type FormEvent } from 'react';
import type { MatchDTO, PlayerDTO, SelfPlayerDTO } from '@wtr-tourney/shared';

interface MyMatchCardProps {
  match: MatchDTO;
  self: SelfPlayerDTO;
  playerById: Map<string, PlayerDTO>;
  onReport: (payload: {
    matchId: string;
    winnerId: string;
    scoreP1: number;
    scoreP2: number;
  }) => void;
  onValidate: (matchId: string) => void;
  onContest: (matchId: string, reason: string) => void;
}

export function MyMatchCard({
  match,
  self,
  playerById,
  onReport,
  onValidate,
  onContest,
}: MyMatchCardProps) {
  const p1 = match.player1Id ? playerById.get(match.player1Id) : undefined;
  const p2 = match.player2Id ? playerById.get(match.player2Id) : undefined;
  const p1Name = p1?.nickname ?? 'Joueur 1';
  const p2Name = p2?.nickname ?? 'Joueur 2';

  const [winnerId, setWinnerId] = useState<string>(self.id);
  const [scoreP1, setScoreP1] = useState<number>(
    self.id === match.player1Id ? 1 : 0
  );
  const [scoreP2, setScoreP2] = useState<number>(
    self.id === match.player2Id ? 1 : 0
  );
  const [showContestForm, setShowContestForm] = useState(false);
  const [contestReason, setContestReason] = useState('');

  // Réinitialiser le formulaire si le joueur passe à un nouveau match
  useEffect(() => {
    setWinnerId(self.id);
    setScoreP1(self.id === match.player1Id ? 1 : 0);
    setScoreP2(self.id === match.player2Id ? 1 : 0);
    setShowContestForm(false);
    setContestReason('');
  }, [match.id, match.player1Id, match.player2Id, self.id]);

  const handleSelectWinner = (selectedId: string) => {
    setWinnerId(selectedId);
    if (selectedId === match.player1Id && scoreP1 < scoreP2) {
      setScoreP1(scoreP2);
    } else if (selectedId === match.player2Id && scoreP2 < scoreP1) {
      setScoreP2(scoreP1);
    }
  };

  const handleReportSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!winnerId) return;
    onReport({
      matchId: match.id,
      winnerId,
      scoreP1,
      scoreP2,
    });
  };

  const handleContestSubmit = (e: FormEvent) => {
    e.preventDefault();
    onContest(match.id, contestReason.trim());
    setShowContestForm(false);
    setContestReason('');
  };

  const isReporter = match.reportedById === self.id;
  const reportedWinnerName = match.reportedWinnerId
    ? (playerById.get(match.reportedWinnerId)?.nickname ?? 'Joueur')
    : '—';
  const opponentName =
    match.player1Id === self.id ? p2Name : p1Name;

  return (
    <section
      className={`rounded-2xl border p-5 ${
        match.status === 'DISPUTED'
          ? 'border-rose-500/50 bg-rose-500/10'
          : match.status === 'REPORTED'
            ? 'border-amber-500/50 bg-amber-500/10'
            : 'border-indigo-500/50 bg-indigo-500/10'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold tracking-wide text-indigo-300 uppercase">
          Votre duel · Tour {match.round} (#{match.position + 1})
        </span>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            match.status === 'DISPUTED'
              ? 'bg-rose-500/20 text-rose-200'
              : match.status === 'REPORTED'
                ? 'bg-amber-500/20 text-amber-200'
                : 'bg-indigo-500/20 text-indigo-200'
          }`}
        >
          {match.status === 'PENDING'
            ? 'En cours — À déclarer'
            : match.status === 'REPORTED'
              ? 'Score soumis — Validation'
              : 'Litige en cours'}
        </span>
      </div>

      <p className="mt-2 text-lg font-bold text-white">
        {p1Name} <span className="text-slate-400">vs</span> {p2Name}
      </p>

      {/* État PENDING : Saisie du résultat */}
      {match.status === 'PENDING' && match.player1Id && match.player2Id && (
        <form onSubmit={handleReportSubmit} className="mt-4 space-y-4">
          <div>
            <p className="mb-2 text-xs font-medium text-slate-300">
              Qui a remporté le duel ?
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { id: match.player1Id, name: p1Name },
                { id: match.player2Id, name: p2Name },
              ].map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  onClick={() => handleSelectWinner(candidate.id)}
                  className={`cursor-pointer rounded-xl border px-3 py-2 text-sm font-medium transition ${
                    winnerId === candidate.id
                      ? 'border-emerald-500 bg-emerald-500/20 text-emerald-100'
                      : 'border-slate-700 bg-slate-950/70 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {candidate.name}
                  {candidate.id === self.id ? ' (Vous)' : ''}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs text-slate-300">
              <span>Score {p1Name}</span>
              <input
                type="number"
                min={0}
                max={999}
                value={scoreP1}
                onChange={(e) => setScoreP1(Math.max(0, Number(e.target.value)))}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-white outline-none focus:border-indigo-500"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-300">
              <span>Score {p2Name}</span>
              <input
                type="number"
                min={0}
                max={999}
                value={scoreP2}
                onChange={(e) => setScoreP2(Math.max(0, Number(e.target.value)))}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-white outline-none focus:border-indigo-500"
                required
              />
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="cursor-pointer rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500"
            >
              Soumettre le résultat
            </button>
          </div>
        </form>
      )}

      {/* État REPORTED : Attente ou Validation/Contestation par l'adversaire */}
      {match.status === 'REPORTED' && (
        <div className="mt-4 space-y-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-sm">
            <p className="text-slate-300">
              Résultat déclaré :{' '}
              <strong className="font-mono text-white">
                {p1Name} {match.scoreP1 ?? 0} - {match.scoreP2 ?? 0} {p2Name}
              </strong>
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Vainqueur annoncé :{' '}
              <strong className="text-emerald-300">{reportedWinnerName}</strong>
            </p>
          </div>

          {isReporter ? (
            <p className="text-xs text-amber-200">
              Votre déclaration a été envoyée. En attente de validation par{' '}
              <strong>{opponentName}</strong>…
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => onValidate(match.id)}
                  className="cursor-pointer rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500"
                >
                  Valider le résultat
                </button>
                <button
                  type="button"
                  onClick={() => setShowContestForm((prev) => !prev)}
                  className="cursor-pointer rounded-xl border border-rose-500/60 bg-rose-500/15 px-4 py-2 text-sm font-semibold text-rose-200 transition hover:bg-rose-500/25"
                >
                  {showContestForm ? 'Annuler' : 'Contester'}
                </button>
              </div>

              {showContestForm && (
                <form
                  onSubmit={handleContestSubmit}
                  className="space-y-2.5 rounded-xl border border-rose-500/30 bg-slate-950/70 p-3"
                >
                  <label className="block text-xs text-rose-200">
                    Motif de la contestation (envoyé à l&apos;admin)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={300}
                    placeholder="Ex. : Le score est inversé, j'ai gagné 2-1."
                    value={contestReason}
                    onChange={(e) => setContestReason(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-rose-500"
                    required
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="cursor-pointer rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
                    >
                      Envoyer la contestation à l&apos;admin
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {/* État DISPUTED : Litige en attente d'arbitrage */}
      {match.status === 'DISPUTED' && (
        <div className="mt-4 space-y-2 rounded-xl border border-rose-500/30 bg-slate-950/70 p-3.5 text-sm">
          <p className="text-slate-200">
            Score contesté :{' '}
            <strong className="font-mono">
              {p1Name} {match.scoreP1 ?? 0} - {match.scoreP2 ?? 0} {p2Name}
            </strong>
          </p>
          {match.disputeReason && (
            <p className="text-xs text-rose-200">
              Motif : « {match.disputeReason} »
            </p>
          )}
          <p className="text-xs text-slate-400">
            L&apos;administrateur a été alerté et va arbitrer ce match.
          </p>
        </div>
      )}
    </section>
  );
}
