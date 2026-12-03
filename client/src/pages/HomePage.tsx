import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { MAX_PLAYERS } from '@wtr-tourney/shared';

export function HomePage() {
  const navigate = useNavigate();
  const [tournamentName, setTournamentName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [nickname, setNickname] = useState('');

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    if (!tournamentName.trim()) return;
    // TODO: émettre 'tournament:create' via WebSocket puis rediriger vers /t/:code
    navigate(`/t/DEMO`, { state: { createName: tournamentName.trim() } });
  };

  const handleJoin = (e: FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim() || !nickname.trim()) return;
    navigate(`/t/${joinCode.trim().toUpperCase()}`, {
      state: { nickname: nickname.trim() },
    });
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center gap-8 px-4 py-12">
      <header className="text-center">
        <span className="inline-block rounded-full border border-indigo-500/40 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
          Élimination directe · {MAX_PLAYERS} joueurs max
        </span>
        <h1 className="mt-4 text-4xl font-bold tracking-tight text-white">
          WTR-Tourney
        </h1>
        <p className="mt-2 text-slate-400">
          Tournois en temps réel avec WebSocket (Socket.IO) &amp; notifications SSE
        </p>
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <h2 className="text-lg font-semibold text-white">Rejoindre un salon</h2>
          <p className="mt-1 text-sm text-slate-400">
            Entrez le code du tournoi et votre pseudo.
          </p>
          <form onSubmit={handleJoin} className="mt-5 flex flex-col gap-4">
            <input
              type="text"
              placeholder="Code salon (ex. WTR482)"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white uppercase outline-none focus:border-indigo-500"
              required
            />
            <input
              type="text"
              placeholder="Votre pseudo"
              maxLength={24}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500"
              required
            />
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-500"
            >
              Rejoindre le tournoi
            </button>
          </form>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <h2 className="text-lg font-semibold text-white">
            Créer un tournoi (Admin)
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Ouvrez un salon pour jusqu&apos;à {MAX_PLAYERS} joueurs.
          </p>
          <form onSubmit={handleCreate} className="mt-5 flex flex-col gap-4">
            <input
              type="text"
              placeholder="Nom du tournoi"
              maxLength={80}
              value={tournamentName}
              onChange={(e) => setTournamentName(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
              required
            />
            <button
              type="submit"
              className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-500"
            >
              Créer le salon
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
