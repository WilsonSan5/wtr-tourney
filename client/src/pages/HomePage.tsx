import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { MAX_PLAYERS, type UserDTO } from '@wtr-tourney/shared';
import { NewsFeed } from '../components/NewsFeed';
import { ensureSocketConnected, socket } from '../lib/socket';
import { saveSessionToken } from '../lib/storage';

export function HomePage({ user }: { user: UserDTO }) {
  const navigate = useNavigate();
  const [tournamentName, setTournamentName] = useState('');
  const [adminNickname, setAdminNickname] = useState(user.username);
  const [joinCode, setJoinCode] = useState('');
  const [nickname, setNickname] = useState(user.username);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = tournamentName.trim();
    if (!trimmedName || creating) return;

    setError(null);
    setCreating(true);

    try {
      await ensureSocketConnected();

      socket.emit(
        'tournament:create',
        {
          name: trimmedName,
          adminNickname: adminNickname.trim() || undefined,
        },
        (res) => {
          setCreating(false);
          if (!res.ok) {
            setError(res.error.message);
            return;
          }
          saveSessionToken(res.data.code, res.data.sessionToken);
          navigate(`/t/${res.data.code}`);
        }
      );
    } catch (err) {
      setCreating(false);
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de créer le tournoi.'
      );
    }
  };

  const handleJoin = (e: FormEvent) => {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    const nick = nickname.trim();
    if (!code || !nick) return;
    setError(null);
    navigate(`/t/${code}`, { state: { nickname: nick } });
  };

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-8 px-4 py-12">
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

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-center text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <h2 className="text-lg font-semibold text-white">Rejoindre un salon</h2>
          <p className="mt-1 text-sm text-slate-400">
            Entrez le code du tournoi et votre pseudo.
          </p>
          <form onSubmit={handleJoin} className="mt-5 flex flex-col gap-4">
            <input
              type="text"
              placeholder="Code salon (ex. K7P4M2)"
              maxLength={16}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm tracking-wider text-white uppercase outline-none focus:border-indigo-500"
              required
            />
            <input
              type="text"
              placeholder="Votre pseudo (2 à 24 car.)"
              minLength={2}
              maxLength={24}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500"
              required
            />
            <button
              type="submit"
              className="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-500"
            >
              Rejoindre le tournoi
            </button>
          </form>
        </section>

        {user.role === 'ADMIN' ? (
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
                minLength={2}
                maxLength={80}
                value={tournamentName}
                onChange={(e) => setTournamentName(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
                required
              />
              <input
                type="text"
                placeholder="Pseudo organisateur (optionnel, défaut : Admin)"
                maxLength={24}
                value={adminNickname}
                onChange={(e) => setAdminNickname(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={creating}
                className="cursor-pointer rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {creating ? 'Création en cours…' : 'Créer le salon'}
              </button>
            </form>
          </section>
        ) : (
          <NewsFeed />
        )}
      </div>

      {user.role === 'ADMIN' && <NewsFeed />}
    </main>
  );
}
